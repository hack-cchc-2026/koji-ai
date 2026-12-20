import { cortesLosa } from "./cortes-3d";
import type { Planta } from "./evidencia-3d";
import type { Documento3d } from "./modelo-3d";
import type { PlanoExtraccion } from "./tipos";

type Nota = PlanoExtraccion["textos"][number];
type Cara = "piso" | "cielo";
type XY = { x: number; y: number };
export type Reserva = XY & { radio?: number; ancho?: number; fondo?: number; fuente: string };
export type DatosLosa = { espesores: { valor?: number; supuesta?: boolean; fuente: string }[]; reservas: Reserva[] };
const normal = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[_\s-]+/g, " ")
    .trim();
const metros = (n: string, u: string) => Number(n.replace(",", ".")) * (u === "mm" ? 0.001 : u === "cm" ? 0.01 : 1);
const cita = (t: Nota) => t.texto.trim() + " [" + t.capa + " @ " + t.x.toFixed(3) + ", " + t.y.toFixed(3) + "]";

export function pisos(textos: Nota[]) {
  const niveles = new Map<number, Map<number, string>>();
  for (const t of textos) {
    const m = t.texto
      .trim()
      .toLowerCase()
      .match(
        /^(?:(\d+)\s*[º°]?\s*piso|(?:piso|nivel)\s*(\d+)[º°]?)\s*[:·-]?\s*n\.?\s*p\.?\s*t\.?\s*[:=]?\s*([+±-]?)\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m)?$/,
      );
    if (!m || (!m[5] && !/[.,]/.test(m[4])) || (m[3] === "±" && Number(m[4].replace(",", ".")) !== 0)) continue;
    const i = Number(m[1] ?? m[2]);
    if (i < 1) continue;
    const cotas = niveles.get(i) ?? new Map<number, string>();
    const z = Math.round(metros(m[4], m[5]) * 1000) * (m[3] === "-" ? -1 : 1);
    if (!cotas.has(z)) cotas.set(z, cita(t));
    niveles.set(i, cotas);
  }
  return niveles;
}

export function alturaNpt(textos: Nota[]) {
  const niveles = pisos(textos);
  const origen = niveles.get(1)?.keys().next().value ?? 0;
  const alturas = new Set<number>(),
    fuentes: string[] = [];
  let conflicto = false;
  for (const [i, cotas] of niveles) {
    if (cotas.size !== 1) conflicto = true;
    for (const [z, fuente] of cotas) {
      if (i > 1) alturas.add(Math.round((z - origen) / (i - 1)));
      fuentes.push(fuente);
    }
  }
  const [mm] = alturas;
  const detalle = fuentes.length ? ". " + fuentes.join(" · ") : "";
  if (!conflicto && alturas.size === 1 && mm >= 2000 && mm <= 6000)
    return {
      altura: mm / 1000,
      criterio:
        (niveles.has(1) ? "Diferencia de NPT respecto del primer piso" : "Inferida de NPT con primer piso en cero") +
        detalle,
    };
  return { altura: 2.6, criterio: "Altura estimada por falta de NPT inequívoco" + detalle };
}

export function recogerLosas(
  p: Planta,
  x: PlanoExtraccion,
  doc: Documento3d,
  mapa: (x: number, y: number) => XY,
  escala: number,
) {
  const dentro = (q: XY) => q.x >= 0 && q.y >= 0 && q.x <= p.ancho && q.y <= p.fondo;
  const datos = (cara: Cara) => ((p.losas ??= {})[cara] ??= { espesores: [], reservas: [] } as DatosLosa);
  const origen = doc.nombre + " (" + doc.id + ") ";
  const registrar = (cara: Cara, numero: string, unidad: string | undefined, fuente: string) => {
    const n = Number(numero.replace(",", "."));
    const supuesta = !unidad && n >= 10 && n <= 50;
    const valor = metros(numero, unidad || (supuesta ? "cm" : ""));
    datos(cara).espesores.push({
      valor: (unidad || supuesta) && valor >= 0.04 && valor <= 1 ? Math.round(valor * 1e6) / 1e6 : undefined,
      supuesta,
      fuente: fuente + (supuesta ? " → " + numero + " cm. Unidad supuesta, confirmar en plano." : ""),
    });
  };
  for (const nota of cortesLosa(p, x.textos, origen)) {
    const m = nota.texto.match(/(\d+(?:[.,]\d+)?)\s*(mm|cm|m)?$/);
    if (!m) datos(nota.cara).espesores.push({ fuente: nota.fuente });
    else registrar(nota.cara, m[1], m[2], nota.fuente);
  }
  const titulos = new Set(
    x.textos
      .filter((t) => dentro(mapa(t.x, t.y)))
      .map((t) => normal(t.texto).match(/^losa (?:de )?(piso|cielo)(?: (?:piso |planta )?tipo)?$/)?.[1])
      .filter(Boolean),
  );
  for (const t of x.textos) {
    if (/[-−]\s*\d/.test(t.texto)) continue;
    const s = normal(t.texto).replace(/^fundacion\b/, "losa de fundacion");
    const general = s.match(/^(?:detalle )?general (?:de )?(losa .+)$/)?.[1];
    // No interpretar números de piso, armaduras o etiquetas de tubería como espesor.
    const m = (general ?? s).match(
      /^losa(?: (?:de )?(piso|cielo|fundacion)(?: (?:de )?(?:piso |planta )?(tipo|\d+)[º°]?)?)?\s*[,;]?\s*(?:(?:e\.?|esp\.?|espesor)\s*[:=]?|[:=])\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m)?$/,
    );
    if (!m) continue;
    const n = Number(m[3].replace(",", "."));
    const fundacion = m[1] === "fundacion" || /\bfundaci(?:on|ones)\b/.test(normal(t.capa));
    const supuesta = !m[4] && (fundacion ? n >= 20 && n <= 100 : n >= 10 && n <= 50);
    const unidad = m[4] || (supuesta ? "cm" : "");
    const fuente = origen + cita(t) + (supuesta ? " → " + m[3] + " cm. Unidad supuesta, confirmar en plano." : "");
    const local = dentro(mapa(t.x, t.y)) && !/detalle|corte|secci[oó]n/i.test(t.capa);
    const capa = normal(t.capa).match(/^(?:est )?losa (piso|cielo)$/)?.[1];
    const titulo = titulos.size === 1 ? [...titulos][0] : undefined;
    const cara = m[1] ?? (capa && titulo && capa !== titulo ? undefined : (capa ?? titulo));
    if (!cara || fundacion) {
      if (supuesta || (fundacion && unidad))
        (p.avisosLosa ??= []).push(
          fundacion
            ? "Fundación · " + fuente + " No se aplica a los entrepisos."
            : fuente + " Sin asignar a una losa del modelo.",
        );
      continue;
    }
    if (general) {
      if (!p.numeroUnico || !m[2] || m[2] === "tipo" || Number(m[2]) !== p.numero) continue;
    } else if (!local) continue;
    if (m[2] && (m[2] === "tipo" ? !p.tipo : p.numero !== Number(m[2]))) continue;
    registrar(cara as Cara, m[3], m[4], origen + cita(t));
  }
  for (const e of x.entidades) {
    const c = normal(e.c);
    if (/\b(?:p|n)\s*\d+\b|\b(?:cubierta|fundacion|base|techo)\b/.test(c)) continue;
    // Pasos también puede designar peldaños. Solo reservas expresas en una cara identificada.
    if (
      !/\b(reservas?|huecos?|aberturas?|openings?|pasadas?)\b/.test(c) ||
      !/\b(losa|slab)\b/.test(c) ||
      /\b(texto|cota|simbolo|detalle|anulad[ao])\b/.test(c)
    )
      continue;
    const cara = c.match(/\b(piso|cielo)\b/g);
    if (cara?.length !== 1) continue;
    const nivel = c.match(/\b(?:piso|cielo|nivel) *(\d+)\b/);
    if ((/\d/.test(c) && !nivel) || (nivel && Number(nivel[1]) !== p.numero) || (/\btipo\b/.test(c) && !p.tipo))
      continue;
    const fuente = origen + e.c + " #" + e.h;
    const g = e.geo;
    if (g?.k === "c") {
      const centro = mapa(...g.c),
        radio = g.r * escala;
      if (
        radio > 0 &&
        dentro({ x: centro.x - radio, y: centro.y - radio }) &&
        dentro({ x: centro.x + radio, y: centro.y + radio })
      )
        datos(cara[0] as Cara).reservas.push({ ...centro, radio, fuente });
    } else if (g?.k === "p" && g.cerrada) {
      const pts: XY[] = [];
      for (let j = 0; j < g.p.length; j += 2) pts.push(mapa(g.p[j], g.p[j + 1]));
      if (pts.length === 5 && Math.hypot(pts[0].x - pts[4].x, pts[0].y - pts[4].y) < 1e-6) pts.pop();
      if (pts.length !== 4 || !pts.every(dentro)) continue;
      if (Math.abs(pts[0].x - pts[1].x) < 1e-6) pts.push(pts.shift()!);
      const xs = pts.map((q) => q.x),
        ys = pts.map((q) => q.y);
      const ancho = Math.max(...xs) - Math.min(...xs),
        fondo = Math.max(...ys) - Math.min(...ys);
      if (
        ancho < 0.001 ||
        fondo < 0.001 ||
        !pts.every((q, j) => {
          const v = pts[(j + 1) % 4];
          return j % 2 === 0
            ? Math.abs(Math.abs(q.x - v.x) - ancho) < 1e-6 && Math.abs(q.y - v.y) < 1e-6
            : Math.abs(Math.abs(q.y - v.y) - fondo) < 1e-6 && Math.abs(q.x - v.x) < 1e-6;
        })
      )
        continue;
      datos(cara[0] as Cara).reservas.push({
        x: Math.min(...xs) + ancho / 2,
        y: Math.min(...ys) + fondo / 2,
        ancho,
        fondo,
        fuente,
      });
    }
  }
}

export function resolverLosa(...datos: (DatosLosa | undefined)[]) {
  const notas = datos.flatMap((d) => d?.espesores ?? []);
  const valores = new Set(notas.map((n) => n.valor));
  const espesor = valores.size === 1 ? notas[0].valor : undefined;
  const reservas = datos.flatMap((d) => d?.reservas ?? []);
  const motivo = espesor
    ? notas.some((n) => n.supuesta)
      ? "Espesor con unidad supuesta"
      : "Espesor rotulado"
    : notas.length
      ? "Espesor estimado por notas incompatibles o sin unidad"
      : "Espesor estimado por falta de cota local";
  return {
    espesor: espesor ?? 0.15,
    documentado: !!espesor && notas.every((n) => !n.supuesta),
    reservas,
    criterio:
      "Huella inferida. " +
      motivo +
      " (" +
      Math.round((espesor ?? 0.15) * 1000) +
      " mm). " +
      notas.map((n) => n.fuente).join(" · ") +
      " Sin descontar huecos ni pasos.",
  };
}

export function losasPorNivel(plantas: Planta[]) {
  return Array.from({ length: plantas.length + 1 }, (_, i) => {
    const inferior = plantas[i - 1],
      superior = plantas[i];
    const dato = resolverLosa(inferior?.losas?.cielo, superior?.losas?.piso);
    // El último cielo solo es otro entrepiso si la vista representa pisos consecutivos.
    const repetida = inferior?.tipo && inferior.nivelesTipo?.some((n) => inferior.nivelesTipo!.includes(n + 1));
    if (!inferior || (!superior && !repetida)) return dato;
    const mediciones = [superior?.medicion, inferior.medicion].filter((m) => m?.valor !== undefined);
    const medida = mediciones[0];
    if (!medida?.valor) return dato;
    if (mediciones.some((m) => m?.valor !== medida.valor)) {
      (inferior.avisosLosa ??= []).push("Las mediciones de cortes no concuerdan. Revisar el entrepiso.");
      return dato;
    }
    const notas = [...(inferior.losas?.cielo?.espesores ?? []), ...(superior?.losas?.piso?.espesores ?? [])];
    if (notas.some((n) => n.valor !== undefined && !n.supuesta)) {
      if (!dato.documentado || Math.abs(dato.espesor - medida.valor) > 0.002)
        (inferior.avisosLosa ??= []).push("La sección repetida difiere del dato local. " + medida.fuente);
      return dato;
    }
    if (notas.length)
      (inferior.avisosLosa ??= []).push(
        "Se usó la medición estructural en lugar de la nota sin unidad confirmada. " +
          notas.map((n) => n.fuente).join(" · "),
      );
    return {
      ...dato,
      espesor: medida.valor,
      medido: true,
      criterio:
        "Huella inferida. Espesor medido en corte estructural (" +
        Math.round(medida.valor * 1000) +
        " mm). " +
        medida.fuente +
        " Sin descontar huecos ni pasos.",
    };
  });
}
