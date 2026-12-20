import { descomponer, type Ruta } from "./ruta-agua";
import { aguaCaliente } from "./capas-sanitarias";
import { conectarArtefactos } from "./terminales-3d";
import { cabecera, estructura, num, texto, ErrorPlanoIfc } from "./ifc";
import type { Documento3d, Tramo } from "./modelo-3d";

import { losasPorNivel, type resolverLosa, type Reserva } from "./losas-3d";
import { huella, type Planta, type Contorno, type Punto } from "./evidencia-3d";
import { conectar } from "./redes-3d";
export type Pieza = Tramo & {
  clase:
    | "IFCWALL"
    | "IFCBEAM"
    | "IFCPIPESEGMENT"
    | "IFCPIPEFITTING"
    | "IFCVALVE"
    | "IFCSANITARYTERMINAL"
    | "IFCSLAB"
    | "IFCDISTRIBUTIONCHAMBERELEMENT";
  tipo?: string;
  redes?: string[];
  perfil?: Punto[];
  reservas?: Reserva[];
  avisosLosa?: string[];
  documentado?: boolean;
  medido?: boolean;
  cotaEstimada?: boolean;
  zFin?: number;
  puertos?: [number, number, number][];
  ancho: number;
  alto: number;
  z: number;
  criterio: string;
  color: string;
};
const esViga = (t: Tramo) => /viga|beam/i.test(t.capa);
const largo = (t: Tramo) => Math.hypot(t.u - t.x, t.v - t.y);

// Agrupar caras paralelas y formar una pieza solo en el intervalo común.
// Las caras coincidentes de estructura tienen prioridad sobre arquitectura.
export function piezas(tramos: Tramo[], altura: number) {
  const resultado: Pieza[] = [],
    vistos = new Set<string>();
  const caras = new Map<string, { t: Tramo; a: number; b: number; c: number }[]>();
  const agregar = (p: Pieza) => {
    const extremos = [
      [p.x, p.y],
      [p.u, p.v],
    ]
      .map((q) => q.map((n) => Math.round(n * 100)).join(","))
      .sort();
    const clave = [p.clase, p.color, ...extremos].join("/");
    if (!vistos.has(clave)) {
      resultado.push(p);
      vistos.add(clave);
    }
  };
  for (const t of tramos) {
    if (t.doc.rol === "agua" || t.doc.rol === "alcantarillado") {
      const desague = t.doc.rol === "alcantarillado",
        caliente = aguaCaliente.test(t.capa);
      agregar({
        ...t,
        clase: "IFCPIPESEGMENT",
        cotaEstimada: true,
        ancho: desague ? 0.11 : 0.025,
        alto: largo(t),
        z: desague ? -0.18 : caliente ? 0.55 : 0.4,
        criterio: "Recorrido XY del CAD. Diámetro y cota estimados, pendiente sin verificar.",
        color: desague ? "saneamiento" : caliente ? "caliente" : "fria",
      });
      continue;
    }
    if (t.anchoCAD) {
      agregar({
        ...t,
        clase: "IFCWALL",
        ancho: t.anchoCAD,
        alto: altura,
        z: 0,
        color: t.doc.rol,
        criterio: "Eje y ancho medidos en contorno rectangular cerrado. Altura estimada.",
      });
      continue;
    }
    const vertical = Math.abs(t.u - t.x) < 0.003,
      horizontal = Math.abs(t.v - t.y) < 0.003;
    if (!vertical && !horizontal) {
      agregar({
        ...t,
        clase: esViga(t) ? "IFCBEAM" : "IFCWALL",
        ancho: 0.12,
        alto: esViga(t) ? 0.35 : altura,
        z: esViga(t) ? altura - 0.35 : 0,
        criterio: "Eje oblicuo. Sección estimada.",
        color: t.doc.rol,
      });
      continue;
    }
    const k = [t.doc.id, vertical ? "V" : "H", esViga(t) ? "Viga" : "Muro"].join("/");
    const lista = caras.get(k) ?? [];
    const [i, j, c] = vertical ? [t.y, t.v, t.x] : [t.x, t.u, t.y];
    lista.push({ t, a: Math.min(i, j), b: Math.max(i, j), c });
    caras.set(k, lista);
  }
  let comparaciones = 0;
  for (const lista of caras.values()) {
    lista.sort((a, b) => a.c - b.c);
    const usadas = new Set<number>();
    for (let i = 0; i < lista.length; i++) {
      const { t, a, b, c } = lista[i],
        viga = esViga(t),
        vertical = Math.abs(t.u - t.x) < 0.003;
      const pieza = (min: number, max: number, centro: number, ancho: number, criterio: string) => {
        const [x, y, u, v] = vertical ? [centro, min, centro, max] : [min, centro, max, centro];
        agregar({
          ...t,
          x,
          y,
          u,
          v,
          ancho,
          clase: viga ? "IFCBEAM" : "IFCWALL",
          alto: viga ? 0.35 : altura,
          z: viga ? altura - 0.35 : 0,
          criterio,
          color: t.doc.rol,
        });
      };
      for (let j = i + 1; j < lista.length && lista[j].c - c <= (viga ? 0.45 : 0.26); j++) {
        if (++comparaciones > 250000)
          throw new ErrorPlanoIfc("Exceso de caras paralelas. Divide el modelo por sectores.");
        const otra = lista[j],
          ancho = otra.c - c;
        if (ancho < 0.055) continue;
        const min = Math.max(a, otra.a),
          max = Math.min(b, otra.b);
        if (max - min < 0.24 || max - min < 0.65 * Math.min(b - a, otra.b - otra.a)) continue;
        if (usadas.has(j) && usadas.has(i)) continue;
        pieza(min, max, c + ancho / 2, ancho, "Ancho entre caras paralelas. Altura estimada.");
        usadas.add(i);
        usadas.add(j);
      }
    }
    for (const [i, { t, a, b }] of lista.entries()) {
      if (usadas.has(i) || b - a < 0.36) continue;
      const ancho = anchoEstimado(t),
        viga = esViga(t);
      agregar({
        ...t,
        clase: viga ? "IFCBEAM" : "IFCWALL",
        ancho,
        alto: viga ? 0.35 : altura,
        z: viga ? altura - 0.35 : 0,
        criterio: "Trazo simple utilizado como eje. Sección estimada.",
        color: t.doc.rol,
      });
    }
  }
  // Descontar únicamente los intervalos ya modelados sobre el mismo eje.
  // Así se conservan los remates cuando el otro plano divide un muro en varios.
  const muros: Pieza[] = [];
  const otras = resultado.filter((p) => p.clase !== "IFCWALL");
  const vigas = otras.filter((p) => p.clase === "IFCBEAM");
  const orden = resultado
    .filter((p) => p.clase === "IFCWALL")
    .sort(
      (a, b) =>
        Number(a.color === "arquitectura") - Number(b.color === "arquitectura") ||
        b.ancho - a.ancho ||
        largo(b) - largo(a),
    );
  let intentos = 0;
  for (const p of orden) {
    const longitud = largo(p),
      dx = (p.u - p.x) / longitud,
      dy = (p.v - p.y) / longitud;
    let partes = [[0, longitud]];
    for (const s of p.color === "arquitectura" ? muros.concat(vigas) : muros) {
      if (++intentos > 3000000) throw new ErrorPlanoIfc("Demasiadas piezas para conciliar muros.");
      const distancia = (x: number, y: number) => Math.abs((x - p.x) * dy - (y - p.y) * dx);
      const desfase = Math.max(distancia(s.x, s.y), distancia(s.u, s.v));
      // Un muro de arquitectura contenido en el estructural puede tener otro eje.
      // Recortar solo el intervalo común, sin absorber tabiques contiguos ni transversales.
      const estructura = p.doc.rol === "arquitectura" && s.doc.rol === "estructura" && s.clase === "IFCWALL";
      const paralelo = Math.abs((s.u - s.x) * dy - (s.v - s.y) * dx) <= 0.001 * largo(s);
      // También manda estructura cuando arquitectura dibuja un espesor mayor.
      const contenido = desfase + Math.min(p.ancho, s.ancho) / 2 <= Math.max(p.ancho, s.ancho) / 2 + 0.001;
      if (estructura ? !paralelo || (!contenido && desfase > 0.045) : desfase > 0.045) continue;
      const inicio = (s.x - p.x) * dx + (s.y - p.y) * dy,
        fin = (s.u - p.x) * dx + (s.v - p.y) * dy;
      const min = Math.min(inicio, fin),
        max = Math.max(inicio, fin);
      if (max <= 0 || min >= longitud) continue;
      if (
        p.anchoCAD &&
        s.anchoCAD &&
        distancia(s.x, s.y) < 0.001 &&
        distancia(s.u, s.v) < 0.001 &&
        s.ancho - p.ancho > 0.001 &&
        min <= 0.001 &&
        max >= longitud - 0.001 &&
        !s.criterio.includes("contornos coincidentes")
      ) {
        s.criterio +=
          " Hay contornos coincidentes con distintos anchos. Se representa la envolvente mayor. Verificar espesor resistente.";
      }
      partes = partes.flatMap(([a, b]) =>
        max <= a || min >= b
          ? [[a, b]]
          : [
              [a, min],
              [max, b],
            ].filter(([u, v]) => v - u > 0.08),
      );
      if (!partes.length) break;
    }
    for (const [a, b] of partes)
      muros.push({ ...p, x: p.x + a * dx, y: p.y + a * dy, u: p.x + b * dx, v: p.y + b * dy });
  }
  return [...muros, ...otras];
}
function anchoEstimado(t: Tramo) {
  return esViga(t) ? 0.2 : /tabiq|partition/i.test(t.capa) ? 0.08 : 0.12;
}

export function* escribirSolidos(
  id: string,
  nombre: string,
  docs: Documento3d[],
  plantas: Planta[],
  alto: { altura: number; criterio: string },
  unidad: { unidad: string; motivo: string },
  perfiles: Contorno[] = [],
  geometria = false,
  rutas?: Ruta | Ruta[],
  cambios: import("./actualizar-ifc").Cambio[] = [],
) {
  const losas = losasPorNivel(plantas);
  const avisosLosa = [...new Set(plantas.flatMap((p) => p.avisosLosa ?? []))];
  const listas = plantas.map((p, i) => {
    const h = huella(p, perfiles);
    const techo = i === plantas.length - 1 ? h : huella(plantas[i + 1], perfiles);
    const lista = piezas(p.tramos, alto.altura - (techo ? losas[i + 1].espesor : 0));
    if (h) {
      const losa = (superior: number, tipo: string, dato: ReturnType<typeof resolverLosa>) =>
        lista.push({
          doc: h.doc,
          capa: h.capa,
          h: h.h,
          x: 0,
          y: 0,
          u: 1,
          v: 0,
          z: superior - dato.espesor,
          ancho: dato.espesor,
          alto: dato.espesor,
          reservas: dato.reservas,
          avisosLosa,
          medido: "medido" in dato && dato.medido === true,
          documentado: dato.documentado,
          perfil: h.p,
          clase: "IFCSLAB",
          tipo,
          color: "losa",
          criterio: dato.criterio + " " + alto.criterio,
        });
      losa(0, i ? "FLOOR" : "BASESLAB", losas[i]);
      if (i === plantas.length - 1) losa(alto.altura, "FLOOR", losas[i + 1]);
    }
    return lista;
  });
  conectar(plantas, listas, alto.altura);
  conectarArtefactos(plantas, listas, alto.altura);
  const modelos = plantas.map((p, i) => ({
    nombre: p.tipo ? "Planta tipo" + (p.numero !== undefined ? " · Piso " + p.numero : "") : "Planta base",
    piezas: listas[i],
  }));
  const todos = modelos.flatMap((m) => m.piezas);
  if (todos.length > 5000) throw new ErrorPlanoIfc("El modelo supera 5000 sólidos. Divide por sectores.");
  for (const d of docs)
    if (!todos.some((p) => p.doc.id === d.id))
      throw new ErrorPlanoIfc("Sin geometría 3D reconocida en " + d.nombre + ". Revisa capas y alineación.");
  const { w, g, cuerpo, proy, niveles, colocar, pset, textoLargo, ejeZ } = estructura(
    { id: id + "-3d", plano: modelos[0].nombre },
    nombre,
    modelos.slice(1).map((m, i) => ({ nombre: m.nombre, z: (i + 1) * alto.altura })),
  );
  const identidad = (p: Pieza, i: number) =>
    ["pieza", i, p.doc.id, p.h, p.clase, p.color, ...[p.x, p.y, p.u, p.v, p.z].map((x) => Math.round(x * 1e5))].join(
      "/",
    );
  for (const ruta of Array.isArray(rutas) ? rutas : rutas ? [rutas] : []) {
    let n = 0;
    for (const [i, m] of modelos.entries()) {
      m.piezas = m.piezas.flatMap((p) => {
        if (g(identidad(p, i)).slice(1, -1) !== ruta.guid) return [p];
        n++;
        return descomponer(p, ruta.puntos);
      });
    }
    if (n !== 1 || modelos.reduce((k, m) => k + m.piezas.length, 0) > 5000)
      throw new ErrorPlanoIfc("Desvío sin tramo único o modelo demasiado grande.");
  }
  if (geometria) {
    yield "[";
    let primero = true;
    for (const [i, m] of modelos.entries())
      for (const p of m.piezas) {
        yield (primero ? "" : ",") +
          JSON.stringify({ ...p, guid: g(identidad(p, i)).slice(1, -1), nivel: i, base: i * alto.altura });
        primero = false;
      }
    yield "]";
    return;
  }
  const add = (s: string) => w.agregar(s);
  const vaciar = () => w.lineas.splice(0).join("\n") + "\n";
  const estilos = new Map<string, string>();
  for (const [k, rgb] of Object.entries({
    losa: [0.65, 0.68, 0.73],
    terminal: [0.72, 0.82, 0.88],
    arquitectura: [0.84, 0.83, 0.77],
    estructura: [0.42, 0.52, 0.61],
    fria: [0.06, 0.46, 0.88],
    caliente: [0.91, 0.24, 0.12],
    saneamiento: [0.08, 0.62, 0.38],
  })) {
    const color = add("IFCCOLOURRGB($," + rgb.map(num).join(",") + ")");
    const estilo = add("IFCSURFACESTYLESHADING(" + color + ",0.)");
    estilos.set(k, add("IFCSURFACESTYLE(" + texto(k) + ",.BOTH.,(" + estilo + "))"));
  }
  pset(
    "modelo",
    "Muzubi_ModeloPreliminar",
    [proy],
    [
      [
        "Alcance",
        textoLargo("Reconstrucción preliminar desde CAD 2D. Verificar dimensiones y cotas antes de uso constructivo."),
      ],
      ["UnidadBase", textoLargo(unidad.unidad + " / " + unidad.motivo)],
      ["AlturaEntrePisos", "IFCLENGTHMEASURE(" + num(alto.altura) + ")"],
      ["CriterioAltura", textoLargo(alto.criterio)],
      ...(avisosLosa.length ? [["AvisosLosa", textoLargo(avisosLosa.join(" · "))] as [string, string]] : []),
    ],
  );
  // Algunos visores requieren la posición 2D explícita aun en perfiles centrados.
  const ejePerfil = add("IFCAXIS2PLACEMENT2D(" + add("IFCCARTESIANPOINT((0.,0.))") + ",$)");
  const punto = add("IFCCARTESIANPOINT((0.,0.,0.))");
  for (const c of cambios) {
    pset(
      "decision-" + c.observacion,
      "Muzubi_Decision",
      [proy],
      [
        ["Observacion", textoLargo(c.observacion)],
        ["Id", textoLargo(c.id)],
        ["Decision", textoLargo(c.decision)],
        ["Motivo", textoLargo(c.motivo)],
        ["Resultado", textoLargo(c.resultado)],
        ...(c.ruta ? [["RutaMetros", textoLargo(JSON.stringify(c.ruta))] as [string, string]] : []),
      ],
    );
  }
  yield cabecera({ id }).join("\n") + "\n" + vaciar();
  const grupos = new Map(docs.map((d) => [d.id, [] as string[]]));
  let serie = 0;
  const puertos = new Map<string, string[]>();
  for (const [i, m] of modelos.entries()) {
    const contenedor: string[] = [];
    for (const p of m.piezas) {
      serie++;
      const clave = identidad(p, i);
      const tubo = p.clase === "IFCPIPESEGMENT",
        red = !!p.puertos;
      const dx = p.u - p.x,
        dy = p.v - p.y;
      const direccion = (v: number[]) => add("IFCDIRECTION((" + v.map(num).join(",") + "))");
      const dir = tubo ? direccion([dx / p.alto, dy / p.alto, (p.zFin! - p.z) / p.alto]) : ejeZ;
      const ref =
        tubo && largo(p) > 0.00001
          ? direccion([-dy / largo(p), dx / largo(p), 0])
          : red || p.perfil
            ? direccion([1, 0, 0])
            : direccion([dx / largo(p), dy / largo(p), 0]);
      let perfil: string;
      if (p.perfil) {
        const pts = p.perfil.map((q) => add("IFCCARTESIANPOINT((" + q.map(num).join(",") + "))"));
        const curva = add("IFCPOLYLINE((" + [...pts, pts[0]].join(",") + "))");
        perfil = add("IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$," + curva + ")");
      } else
        perfil = red
          ? add("IFCCIRCLEPROFILEDEF(.AREA.,$," + ejePerfil + "," + num(p.ancho / 2) + ")")
          : add("IFCRECTANGLEPROFILEDEF(.AREA.,$," + ejePerfil + "," + num(largo(p)) + "," + num(p.ancho) + ")");
      const lugar = colocar(
        niveles[i].lPiso,
        red || p.perfil ? p.x : (p.x + p.u) / 2,
        red || p.perfil ? p.y : (p.y + p.v) / 2,
        p.z,
      );
      const orientacion = add("IFCAXIS2PLACEMENT3D(" + punto + "," + dir + "," + ref + ")");
      const solido = add("IFCEXTRUDEDAREASOLID(" + perfil + "," + orientacion + "," + ejeZ + "," + num(p.alto) + ")");
      add("IFCSTYLEDITEM(" + solido + ",(" + estilos.get(p.color) + "),$)");
      const forma = add("IFCSHAPEREPRESENTATION(" + cuerpo + ",'Body','SweptSolid',(" + solido + "))");
      const rep = add("IFCPRODUCTDEFINITIONSHAPE($,$,(" + forma + "))");
      const objeto = add(
        p.clase +
          "(" +
          g(clave) +
          ",$," +
          texto(p.capa + " / " + p.h) +
          ",$,$," +
          lugar +
          "," +
          rep +
          "," +
          texto(p.h) +
          "," +
          (p.tipo ? "." + p.tipo + "." : tubo ? ".RIGIDSEGMENT." : ".NOTDEFINED.") +
          ")",
      );
      contenedor.push(objeto);
      if (p.puertos) {
        const hijos = p.puertos.map(([x, y, z], j) => {
          const redPuerto = p.redes?.[j] ?? p.color;
          const sistema =
            redPuerto === "fria" ? "DOMESTICCOLDWATER" : redPuerto === "caliente" ? "DOMESTICHOTWATER" : "SEWAGE";
          const pos = colocar(lugar, x - p.x, y - p.y, z - p.z);
          const puerto = add(
            "IFCDISTRIBUTIONPORT(" +
              g(clave + "/puerto/" + j) +
              ",$,$,$,$," +
              pos +
              ",$,.NOTDEFINED.,.PIPE.,." +
              sistema +
              ".)",
          );
          const k = [sistema, ...[x, y, z + i * alto.altura].map((v) => Math.round(v * 1e5))].join("/");
          const grupo = puertos.get(k) ?? [];
          grupo.push(puerto);
          puertos.set(k, grupo);
          return puerto;
        });
        add("IFCRELNESTS(" + g(clave + "/red") + ",$,$,$," + objeto + ",(" + hijos.join(",") + "))");
      }
      grupos.get(p.doc.id)!.push(objeto);
      pset(
        clave,
        "Muzubi_OrigenCAD",
        [objeto],
        [
          ["Archivo", textoLargo(p.doc.nombre)],
          ["Version", textoLargo(p.doc.id)],
          ["Capa", textoLargo(p.capa)],
          ["Handle", textoLargo(p.h)],
          ["Criterio", textoLargo(p.criterio)],
          ...(p.reservas?.length ? [["ReservasCAD", textoLargo(JSON.stringify(p.reservas))] as [string, string]] : []),
          [
            p.clase === "IFCSANITARYTERMINAL"
              ? "Ancho"
              : p.perfil
                ? p.medido
                  ? "EspesorMedidoEnCorte"
                  : p.documentado
                    ? "EspesorRotulado"
                    : "EspesorEstimado"
                : red
                  ? "DiametroEstimado"
                  : "Ancho",
            "IFCLENGTHMEASURE(" + num(p.ancho) + ")",
          ],
          ...(tubo
            ? ([
                ["CotaFinalLocal", "IFCLENGTHMEASURE(" + num(p.zFin!) + ")"],
                ["Desnivel", "IFCLENGTHMEASURE(" + num(p.zFin! - p.z) + ")"],
              ] as [string, string][])
            : []),
          ["CotaLocal", "IFCLENGTHMEASURE(" + num(p.z) + ")"],
        ],
      );
      if (serie % 64 === 0) yield vaciar();
    }
    add(
      "IFCRELCONTAINEDINSPATIALSTRUCTURE(" +
        g("nivel-piezas-" + i) +
        ",$,$,$,(" +
        contenedor.join(",") +
        ")," +
        niveles[i].piso +
        ")",
    );
  }
  for (const [k, par] of puertos)
    if (par.length === 2) add("IFCRELCONNECTSPORTS(" + g("conexion/" + k) + ",$,$,$," + par.join(",") + ",$)");
  for (const d of docs) {
    const grupo = add("IFCGROUP(" + g("grupo-" + d.id) + ",$," + texto(d.nombre) + ",$,$)");
    add(
      "IFCRELASSIGNSTOGROUP(" + g("miembros-" + d.id) + ",$,$,$,(" + grupos.get(d.id)!.join(",") + "),$," + grupo + ")",
    );
  }
  yield vaciar() + "ENDSEC;\nEND-ISO-10303-21;\n";
}
