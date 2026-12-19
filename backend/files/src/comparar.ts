// Diferencias entre dos versiones: de plano (por entidad) y de norma (por línea).
import { diffArrays } from "diff";
import { tituloDeLinea } from "./fragmentos";
import { unirCajas } from "./geometria";
import { cajaDeEntidades, dibujarSvg } from "./svg";
import type { Caja, ZonaCambio, ComparacionNorma, ComparacionPlano, EntidadPlano, LineaDiff } from "./tipos";

export interface DiffEntidades {
  metodo: "handle" | "huella";
  agregadas: EntidadPlano[];
  eliminadas: EntidadPlano[];
  modificadas: { antes: EntidadPlano; despues: EntidadPlano }[];
  sinCambio: EntidadPlano[];
}

/**
 * Compara por handle (estable entre guardados del mismo dibujo). Si menos del 20 % de los
 * handles coincide (p. ej. el dibujo se exportó de nuevo), compara por huella de geometría.
 */
export function diffEntidades(a: EntidadPlano[], b: EntidadPlano[]): DiffEntidades {
  const porHandleA = new Map(a.filter((e) => e.h).map((e) => [e.h, e]));
  const porHandleB = new Map(b.filter((e) => e.h).map((e) => [e.h, e]));
  let comunes = 0;
  for (const h of porHandleA.keys()) if (porHandleB.has(h)) comunes++;
  const menor = Math.min(a.length, b.length);

  if (menor > 0 && comunes / menor < 0.2) return diffPorHuella(a, b);

  const r: DiffEntidades = { metodo: "handle", agregadas: [], eliminadas: [], modificadas: [], sinCambio: [] };
  for (const ea of a) {
    const eb = ea.h ? porHandleB.get(ea.h) : undefined;
    if (!eb) r.eliminadas.push(ea);
    else if (eb.g === ea.g) r.sinCambio.push(eb);
    else r.modificadas.push({ antes: ea, despues: eb });
  }
  for (const eb of b) if (!eb.h || !porHandleA.has(eb.h)) r.agregadas.push(eb);
  return r;
}

function diffPorHuella(a: EntidadPlano[], b: EntidadPlano[]): DiffEntidades {
  const disponibles = new Map<string, EntidadPlano[]>();
  for (const ea of a) {
    const l = disponibles.get(ea.g) ?? [];
    l.push(ea);
    disponibles.set(ea.g, l);
  }
  const r: DiffEntidades = { metodo: "huella", agregadas: [], eliminadas: [], modificadas: [], sinCambio: [] };
  for (const eb of b) {
    const l = disponibles.get(eb.g);
    if (l?.length) {
      l.pop();
      r.sinCambio.push(eb);
    } else r.agregadas.push(eb);
  }
  for (const l of disponibles.values()) r.eliminadas.push(...l);
  return r;
}

const esTexto = (e: EntidadPlano) => e.geo?.k === "t";
const textoDe = (e: EntidadPlano) => (e.geo?.k === "t" ? e.geo.s : "");

export function compararPlanos(a: EntidadPlano[], b: EntidadPlano[]): Omit<ComparacionPlano, "tipo" | "a" | "b"> {
  const d = diffEntidades(a, b);

  const capas = new Map<string, { capa: string; agregadas: number; eliminadas: number; modificadas: number }>();
  const sumar = (capa: string, campo: "agregadas" | "eliminadas" | "modificadas") => {
    const c = capas.get(capa) ?? { capa, agregadas: 0, eliminadas: 0, modificadas: 0 };
    c[campo]++;
    capas.set(capa, c);
  };
  d.agregadas.forEach((e) => sumar(e.c, "agregadas"));
  d.eliminadas.forEach((e) => sumar(e.c, "eliminadas"));
  d.modificadas.forEach((m) => sumar(m.despues.c, "modificadas"));

  const textos: ComparacionPlano["textos"] = [];
  for (const m of d.modificadas) {
    if (esTexto(m.antes) && esTexto(m.despues) && textoDe(m.antes) !== textoDe(m.despues)) {
      textos.push({ cambio: "modificado", antes: textoDe(m.antes), despues: textoDe(m.despues), capa: m.despues.c });
    }
  }
  for (const e of d.eliminadas.filter(esTexto)) textos.push({ cambio: "eliminado", antes: textoDe(e), despues: null, capa: e.c });
  for (const e of d.agregadas.filter(esTexto)) textos.push({ cambio: "agregado", antes: null, despues: textoDe(e), capa: e.c });

  const { svg } = dibujarSvg(
    [
      { color: "#5c636c", entidades: d.sinCambio, clase: "sin-cambio" },
      { color: "#e69f00", clase: "eliminado", entidades: d.eliminadas, ancho: 2, prioridad: 1, guion: true },
      { color: "#cc79a7", clase: "modificado", entidades: d.modificadas.map((m) => m.despues), ancho: 2, prioridad: 1 },
      { color: "#56b4e9", clase: "agregado", entidades: d.agregadas, ancho: 2, prioridad: 1 },
    ],
    cajaDeEntidades(a, b),
    2_000_000,
  );

  return {
    resumen: { agregadas: d.agregadas.length, eliminadas: d.eliminadas.length, modificadas: d.modificadas.length, sin_cambio: d.sinCambio.length },
    por_capa: [...capas.values()].sort((x, y) => y.agregadas + y.eliminadas + y.modificadas - (x.agregadas + x.eliminadas + x.modificadas)),
    textos,
    svg,
    metodo: d.metodo,
    zonas: zonasDeCambio(d, cajaDeEntidades(a, b)),
    cambios: {
      agregadas: d.agregadas.map((e) => e.h),
      eliminadas: d.eliminadas.map((e) => e.h),
      modificadas: d.modificadas.map((m) => m.despues.h),
    },
  };
}

const MAX_ZONAS = 80;

/**
 * Agrupa los cambios por cercanía para que la web pueda marcarlos y recorrerlos uno a uno.
 * Grilla de 40 celdas sobre el lado mayor del dibujo; las celdas vecinas con cambios forman
 * una zona. Los cambios fuera de la caja de la vista (entidades perdidas) no se agrupan.
 */
export function zonasDeCambio(d: DiffEntidades, vista: Caja | null): ZonaCambio[] {
  if (!vista) return [];
  const ext = Math.max(vista[2] - vista[0], vista[3] - vista[1], 1e-9);
  const celda = ext / 40;
  type Item = { b: Caja; k: "agregadas" | "eliminadas" | "modificadas"; c: string };
  const items: Item[] = [];
  for (const e of d.agregadas) if (e.b) items.push({ b: e.b, k: "agregadas", c: e.c });
  for (const e of d.eliminadas) if (e.b) items.push({ b: e.b, k: "eliminadas", c: e.c });
  for (const m of d.modificadas) {
    const b = unirCajas(m.antes.b, m.despues.b);
    if (b) items.push({ b, k: "modificadas", c: m.despues.c });
  }
  const porCelda = new Map<string, Item[]>();
  for (const it of items) {
    const cx = (it.b[0] + it.b[2]) / 2;
    const cy = (it.b[1] + it.b[3]) / 2;
    if (cx < vista[0] || cx > vista[2] || cy < vista[1] || cy > vista[3]) continue;
    const k = `${Math.floor((cx - vista[0]) / celda)},${Math.floor((cy - vista[1]) / celda)}`;
    (porCelda.get(k) ?? porCelda.set(k, []).get(k)!).push(it);
  }
  const vistas = new Set<string>();
  const zonas: ZonaCambio[] = [];
  for (const inicio of porCelda.keys()) {
    if (vistas.has(inicio)) continue;
    const pila = [inicio];
    vistas.add(inicio);
    const z = { caja: null as Caja | null, agregadas: 0, eliminadas: 0, modificadas: 0, capas: new Map<string, number>() };
    while (pila.length) {
      const k = pila.pop()!;
      for (const it of porCelda.get(k)!) {
        z.caja = unirCajas(z.caja, it.b);
        z[it.k]++;
        z.capas.set(it.c, (z.capas.get(it.c) ?? 0) + 1);
      }
      const [i, j] = k.split(",").map(Number);
      for (let di = -1; di <= 1; di++)
        for (let dj = -1; dj <= 1; dj++) {
          const v = `${i + di},${j + dj}`;
          if (!vistas.has(v) && porCelda.has(v)) {
            vistas.add(v);
            pila.push(v);
          }
        }
    }
    zonas.push({
      caja: z.caja!,
      agregadas: z.agregadas,
      eliminadas: z.eliminadas,
      modificadas: z.modificadas,
      capas: [...z.capas.entries()].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([c]) => c),
    });
  }
  const total = (z: ZonaCambio) => z.agregadas + z.eliminadas + z.modificadas;
  const banda = ext / 8;
  return zonas
    .sort((x, y) => total(y) - total(x))
    .slice(0, MAX_ZONAS)
    .sort((x, y) => Math.floor(y.caja[3] / banda) - Math.floor(x.caja[3] / banda) || x.caja[0] - y.caja[0]);
}

const CONTEXTO = 3;

/** Título vigente en cada línea (el último título de artículo o sección que la precede). */
function titulosPorLinea(lineas: string[]): (string | null)[] {
  let actual: string | null = null;
  return lineas.map((l) => (actual = tituloDeLinea(l) ?? actual));
}

/** Diferencias de línea entre dos Markdown, agrupadas por artículo con 3 líneas de contexto. */
export function compararNormas(mdA: string, mdB: string): Omit<ComparacionNorma, "tipo" | "a" | "b"> {
  const la = mdA.split("\n");
  const lb = mdB.split("\n");
  const ta = titulosPorLinea(la);
  const tb = titulosPorLinea(lb);

  const lineas: (LineaDiff & { titulo: string | null })[] = [];
  let na = 0;
  let nb = 0;
  for (const parte of diffArrays(la, lb)) {
    for (const texto of parte.value) {
      if (parte.removed) lineas.push({ tipo: "-", texto, na: ++na, nb: null, titulo: ta[na - 1] });
      else if (parte.added) lineas.push({ tipo: "+", texto, na: null, nb: ++nb, titulo: tb[nb - 1] });
      else {
        ++na;
        lineas.push({ tipo: " ", texto, na, nb: ++nb, titulo: tb[nb - 1] });
      }
    }
  }

  const bloques: ComparacionNorma["bloques"] = [];
  // Secciones contiguas con el mismo título; en cada una, tramos de cambios con su contexto.
  let i = 0;
  while (i < lineas.length) {
    let fin = i;
    while (fin < lineas.length && lineas[fin].titulo === lineas[i].titulo) fin++;
    let tramo: [number, number] | null = null;
    const emitir = () => {
      if (tramo) bloques.push({ titulo: lineas[i].titulo, lineas: lineas.slice(tramo[0], tramo[1]).map(({ titulo: _, ...l }) => l) });
    };
    for (let k = i; k < fin; k++) {
      if (lineas[k].tipo === " ") continue;
      const desde = Math.max(i, k - CONTEXTO);
      const hasta = Math.min(fin, k + CONTEXTO + 1);
      if (tramo && desde <= tramo[1]) tramo[1] = hasta;
      else {
        emitir();
        tramo = [desde, hasta];
      }
    }
    emitir();
    i = fin;
  }

  return {
    resumen: {
      lineas_agregadas: lineas.filter((l) => l.tipo === "+").length,
      lineas_eliminadas: lineas.filter((l) => l.tipo === "-").length,
      fragmentos_cambiados: new Set(bloques.map((b) => b.titulo)).size,
    },
    bloques,
  };
}
