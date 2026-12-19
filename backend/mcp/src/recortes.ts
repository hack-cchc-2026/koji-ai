// Lo que ve el modelo. La extracción completa de un plano puede pesar megas (cada entidad con su
// geometría): aquí se recorta a lo que sirve para razonar, con topes y avisando qué quedó fuera.
import type {
  Caja,
  Comparacion,
  Documento,
  EntidadPlano,
  NormaExtraccion,
  PlanoExtraccion,
  ProyectoDetalle,
  ResultadoBusqueda,
  Version,
} from "./archivos";

/** Los primeros `max` de una lista y, si se cortó, cuántos había. */
function tope<T>(lista: T[], max: number): { items: T[]; total: number; truncado: boolean } {
  return { items: lista.slice(0, max), total: lista.length, truncado: lista.length > max };
}

const redondear = (n: number) => Math.round(n * 100) / 100;

export function versionCorta(v: Version) {
  return {
    numero: v.numero,
    estado: v.estado,
    ...(v.error ? { error: v.error } : {}),
    subido_por: v.subido_por.nombre,
    subido_en: v.subido_en,
    mensaje: v.mensaje,
    ...(v.conflicto ? { conflicto: true } : {}),
  };
}

export function documentoCorto(d: Documento) {
  return {
    id: d.id,
    nombre: d.nombre,
    tipo: d.tipo,
    ...(d.alcance ? { alcance: d.alcance } : {}),
    versiones: d.n_versiones,
    ultima_version: versionCorta(d.ultima_version),
  };
}

export function proyectoConDocumentos(p: ProyectoDetalle) {
  return {
    id: p.id,
    nombre: p.nombre,
    descripcion: p.descripcion,
    planos: p.documentos.filter((d) => d.tipo === "plano").map(documentoCorto),
    normas: p.documentos.filter((d) => d.tipo === "norma").map(documentoCorto),
  };
}

/** Un plano sin la geometría: resumen, capas, recintos, textos y cotas, con topes. */
export function resumenPlano(e: PlanoExtraccion) {
  const capas = tope([...e.capas].sort((a, b) => b.entidades - a.entidades), 60);
  const recintos = tope([...e.recintos].sort((a, b) => b.area - a.area), 40);
  const textos = tope(e.textos, 80);
  const cotas = tope(e.cotas, 40);
  const bloques = tope([...e.bloques].sort((a, b) => b.cantidad - a.cantidad), 40);
  return {
    resumen_md: e.resumen_md,
    formato: e.formato,
    version_cad: e.version_cad,
    unidades: e.unidades,
    limites: e.limites,
    total_entidades: e.entidades.length,
    conteo_por_tipo: e.conteo_por_tipo,
    capas: { ...capas, items: capas.items.map((c) => ({ nombre: c.nombre, entidades: c.entidades, ...(c.apagada ? { apagada: true } : {}) })) },
    recintos: {
      ...recintos,
      items: recintos.items.map((r) => ({
        etiqueta: r.etiqueta,
        capa: r.capa,
        area: redondear(r.area),
        perimetro: redondear(r.perimetro),
        centro: r.centro.map(redondear),
      })),
    },
    textos: { ...textos, items: textos.items.map((t) => ({ texto: t.texto, capa: t.capa, x: redondear(t.x), y: redondear(t.y) })) },
    cotas: { ...cotas, items: cotas.items.map((c) => ({ valor: c.valor, texto: c.texto, capa: c.capa })) },
    bloques: { ...bloques, items: bloques.items.map((b) => ({ nombre: b.nombre, cantidad: b.cantidad })) },
    advertencias: e.advertencias,
    detalle: "Para la geometría de elementos concretos usa read_entidades (filtra por capa, tipo o zona).",
  };
}

/** Una norma como índice de artículos (sin el texto). El texto se pide con read_articulo. */
export function indiceNorma(e: NormaExtraccion) {
  const fragmentos = tope(e.fragmentos, 300);
  return {
    alcance: e.alcance,
    total_caracteres: e.markdown.length,
    articulos: {
      ...fragmentos,
      items: fragmentos.items.map((f) => ({ orden: f.orden, titulo: f.titulo, pagina: f.pagina, caracteres: f.texto.length })),
    },
    advertencias: e.advertencias,
    detalle: "Para leer un artículo usa read_articulo con su `orden`; para buscar por tema, read_normas.",
  };
}

export interface FiltroEntidades {
  capa?: string;
  tipo?: string;
  zona?: Caja;
  desde?: number;
  limite?: number;
}

const seCruzan = (a: Caja, b: Caja) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
const igual = (a: string, b: string) => a.localeCompare(b, "es", { sensitivity: "base" }) === 0;

/** Entidades del plano filtradas y paginadas. */
export function entidadesFiltradas(e: PlanoExtraccion, f: FiltroEntidades) {
  const desde = f.desde ?? 0;
  const limite = f.limite ?? 50;
  const todas = e.entidades.filter(
    (x: EntidadPlano) =>
      (!f.capa || igual(x.c, f.capa)) && (!f.tipo || igual(x.t, f.tipo)) && (!f.zona || (x.b !== null && seCruzan(x.b, f.zona))),
  );
  const pagina = todas.slice(desde, desde + limite);
  return {
    total: todas.length,
    desde,
    entidades: pagina.map((x) => ({ handle: x.h, tipo: x.t, capa: x.c, caja: x.b?.map(redondear) ?? null, ...(x.geo ? { geo: x.geo } : {}) })),
    ...(desde + pagina.length < todas.length ? { siguiente_desde: desde + pagina.length } : {}),
  };
}

/** Resultados de búsqueda sin el texto completo de cada artículo: el extracto y cómo pedirlo. */
export function resultadosNormas(r: ResultadoBusqueda[], limite: number) {
  const top = tope(r, limite);
  return {
    ...top,
    items: top.items.map((x) => ({
      documento: x.documento,
      version: x.version,
      articulo: { orden: x.fragmento.orden, titulo: x.fragmento.titulo, pagina: x.fragmento.pagina },
      // El Worker marca las coincidencias con <mark> para la web; para el modelo, en negrita.
      extracto: x.extracto.replace(/<\/?mark>/g, "**").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&"),
    })),
  };
}

/** Comparación sin el SVG (es para la web) y con topes. */
export function comparacionCorta(c: Comparacion) {
  const base = { tipo: c.tipo, a: versionCorta(c.a), b: versionCorta(c.b) };
  if (c.tipo === "plano") {
    const textos = tope(c.textos, 60);
    return { ...base, resumen: c.resumen, por_capa: c.por_capa, textos, metodo: c.metodo };
  }
  // Solo las líneas que cambian; las de contexto no aportan al modelo.
  const bloques = c.bloques
    .map((b) => ({ titulo: b.titulo, cambios: b.lineas.filter((l) => l.tipo !== " ").map((l) => `${l.tipo} ${l.texto}`) }))
    .filter((b) => b.cambios.length);
  return { ...base, resumen: c.resumen, bloques: tope(bloques, 40) };
}
