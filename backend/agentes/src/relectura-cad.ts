import { comprobarPaso } from "./paso-muro";
import type { Observacion, PlanoExtraccion, Revision } from "./tipos";
import type { Pieza } from "../../../frontend/web/src/lib/solapes-3d";
import { aMetros } from "./expediente";
import { modelo3d } from "./modelo-3d";
import { analizarSolidos } from "./patrones-3d";
import { cruzarPlantas } from "./cruces-planta";
import { revisionGeometrica } from "./mesa-3d";
import { controlInterno, type Control } from "../../../frontend/web/src/lib/control-3d";

type Texto = PlanoExtraccion["textos"][number];
export type CotaCAD = { doc: string; handle: string; original: Texto; metros: number };
type Modelo = NonNullable<Revision["modelo3d"]>;
type Leer = (id: string) => Promise<PlanoExtraccion>;

// Solo normalizar la notación de los textos que se verificaron. Nunca escribir en el CAD.
export function lecturaModelo(leer: Leer, modelo: Modelo): Leer {
  return async (id) => {
    const x = await leer(id);
    const cotas = modelo.cotas?.filter((c) => c.doc === id);
    if (!cotas?.length) return x;
    const textos = [...x.textos];
    for (const c of cotas) {
      const i = textos.findIndex(
        (t) =>
          t.x === c.original.x && t.y === c.original.y && t.capa === c.original.capa && t.texto === c.original.texto,
      );
      if (i < 0) throw Error("El texto CAD de respaldo ya no coincide. Revisa la fuente.");
      textos[i] = { ...textos[i], texto: "Cota eje = " + c.metros + " m NPT" };
    }
    return { ...x, textos };
  };
}

export function cotasOmitidas(x: PlanoExtraccion, p: Pieza): CotaCAD[] {
  if (p.clase !== "IFCPIPESEGMENT" || !p.cotaEstimada || !p.h || !p.puertos || p.puertos.length !== 2) return [];
  const fuentes = x.entidades.filter((e) => e.h === p.h && e.c === p.capa);
  const g = fuentes[0]?.geo;
  if (fuentes.length !== 1 || !g || !(g.k === "l" || (g.k === "p" && !g.cerrada)) || g.p.length !== 4) return [];
  const salida: CotaCAD[] = [];
  for (const i of [0, 2]) {
    // Coincidencia exacta en el origen del rótulo, en coordenadas del dibujo.
    const notas = x.textos.filter((t) => t.x === g.p[i] && t.y === g.p[i + 1] && /cota|N\.?P\.?T/i.test(t.texto));
    if (notas.length !== 1) return [];
    const m = notas[0].texto
      .trim()
      .match(
        /^cota\s+(?:de\s+)?eje\s+(?:\(\s*N\.?P\.?T\.?\s*\)|N\.?P\.?T\.?)\s*[:=]\s*([+-]?\d+(?:[,.]\d+)?)\s*(mm|cm|m)$/i,
      );
    if (!m) return [];
    const metros = Number(m[1].replace(",", ".")) / { m: 1, mm: 1000, cm: 100 }[m[2].toLowerCase()]!;
    if (!Number.isFinite(metros)) return [];
    salida.push({ doc: p.doc.id, handle: p.h, original: notas[0], metros });
  }
  return salida;
}

const origen = (p: Pieza) => JSON.stringify([p.doc.id, p.h, p.clase, p.nivel, p.x, p.y, p.u, p.v, p.ancho, p.base]);
const clave = (o: Observacion) =>
  o.elementos
    ?.map((e) => e.guid)
    .sort()
    .join("/") ?? JSON.stringify([o.controlCAD, o.detalle]);

// Las distancias son evidencia del dibujo, nunca una orden de unir dos extremos.
function evidenciaLocal(x: PlanoExtraccion, p: Pieza) {
  const g = x.entidades.find((e) => e.h === p.h && e.c === p.capa)?.geo;
  const escala = aMetros(x.unidades);
  if (!escala || !g || (g.k !== "l" && g.k !== "p")) return "";
  const puntos = g.p;
  if (g.k === "p" && g.cerrada && p.clase === "IFCSANITARYTERMINAL") {
    const span = (i: number) => {
      const coords = puntos.filter((_, k) => k % 2 === i);
      return ((Math.max(...coords) - Math.min(...coords)) * escala).toFixed(3);
    };
    return (
      "Envolvente CAD " +
      span(0) +
      " × " +
      span(1) +
      " m. El contorno por sí solo no acredita el tipo ni la ubicación de las bocas."
    );
  }
  if (p.clase !== "IFCPIPESEGMENT" || puntos.length !== 4) return "";
  const ds = [Infinity, Infinity];
  for (const e of x.entidades) {
    const t = e.geo;
    if (e.h === p.h || e.c !== p.capa || !t || !(t.k === "l" || (t.k === "p" && !t.cerrada))) continue;
    for (let j = 0; j + 3 < t.p.length; j += 2) {
      const a = t.p[j],
        b = t.p[j + 1],
        u = t.p[j + 2] - a,
        v = t.p[j + 3] - b;
      if (!u && !v) continue;
      for (const k of [0, 1]) {
        const dx = puntos[2 * k] - a,
          dy = puntos[2 * k + 1] - b;
        const f = Math.max(0, Math.min(1, (dx * u + dy * v) / (u * u + v * v)));
        ds[k] = Math.min(ds[k], Math.hypot(dx - f * u, dy - f * v) * escala);
      }
    }
  }
  return ds.every(Number.isFinite)
    ? "Distancia en planta de cada extremo al trazo lineal más cercano de la misma capa: " +
        ds.map((d) => d.toFixed(3)).join(" y ") +
        " m."
    : "";
}

export async function revisarCAD(
  s: Revision,
  id: string,
  leer: Leer,
  controles: () => Promise<Control[]>,
): Promise<Revision> {
  const m = s.modelo3d,
    o = s.observaciones.find((a) => a.id === id);
  if (!m || !o || o.decision || o.categoria3d === "Descartados") throw Error("Selecciona un hallazgo abierto.");
  const planos = new Map<string, Promise<PlanoExtraccion>>();
  const fuente: Leer = (k) => {
    if (!planos.has(k)) planos.set(k, leer(k));
    return planos.get(k)!;
  };
  const trazos: import("./modelo-3d").Tramo[][] = [];
  const calcular = (modelo: Modelo) =>
    analizarSolidos(
      modelo3d(
        s.proyecto_id,
        s.plano,
        modelo.docs,
        lecturaModelo(fuente, modelo),
        s.unidad_ifc,
        modelo.altura,
        new Map(Object.entries(modelo.anclas)),
        true,
        modelo.contornosEstructurales === true,
        undefined, undefined, trazos,
      ),
    );
  const anterior = await calcular(m);
  const par = anterior.piezas.filter((p) => o.elementos?.some((e) => e.guid === p.guid));
  const notas: string[] = [];
  const registrar = (
    informe: string,
    r = s,
    cambios?: NonNullable<Revision["auditoriaCAD"]>[number]["cambios"],
    retirados?: Observacion[],
  ) => {
    const fecha = new Date().toISOString();
    const texto = [...notas, informe].join(" ");
    return {
      ...r,
      auditoriaCAD: [...(s.auditoriaCAD ?? []), { fecha, hallazgo: id, informe: texto, cambios, retirados }],
      mensajes: [
        ...r.mensajes,
        {
          n: (r.mensajes.at(-1)?.n ?? 0) + 1,
          t: fecha,
          de: "orquestador" as const,
          para: "todos" as const,
          tipo: "nota" as const,
          texto,
          ref: r.observaciones.some((o) => o.id === id) ? id : null,
        },
      ],
    };
  };
  if (o.controlCAD) {
    const x = await fuente(o.controlCAD.doc);
    const entidades = x.entidades.filter((e) => o.controlCAD!.handles.includes(e.h));
    return registrar(
      "Control CAD. " +
        entidades.length +
        " referencias localizadas. Sin correspondencia 3D inequívoca. Se conserva el modelo.",
    );
  }
  if (par.length !== 2) return registrar("No se reprodujo el par IFC. Revisar la alineación antes de corregir.");
  const medida = comprobarPaso(par[0],par[1]);
  if (medida) notas.push(medida);
  const propuestas: CotaCAD[] = [];
  for (const p of par) {
    const x = await fuente(p.doc.id);
    const entidades = x.entidades.filter((e) => e.h === p.h);
    const e = entidades[0];
    notas.push(
      p.doc.rol +
        " · " +
        p.h +
        " · " +
        (entidades.length === 1 ? e.t + " en " + e.c : "referencia ambigua o ausente") +
        ".",
    );
    if (entidades.length === 1) notas.push(evidenciaLocal(x, p));
    if (p.clase === "IFCPIPESEGMENT") {
      const libres = p.puertos?.filter(
        (q) =>
          !anterior.piezas.some(
            (t) =>
              t !== p &&
              t.puertos?.some(
                (v, j) =>
                  (t.redes?.[j] ?? t.color) === p.color &&
                  Math.hypot(v[0] - q[0], v[1] - q[1], v[2] + t.base - q[2] - p.base) < 0.002,
              ),
          ),
      ).length;
      notas.push(
        (libres ?? 0) +
          " extremos sin conexión acreditada. " +
          (p.cotaEstimada ? "Cota estimada." : "Cota respaldada."),
      );
      if (libres === 2 && !m.cotas?.some((c) => c.doc === p.doc.id && c.handle === p.h))
        propuestas.push(...cotasOmitidas(x, p));
    }
  }
  const sinCambio = "Sin corrección inequívoca. Se conserva el modelo y el hallazgo sigue abierto.";
  if (propuestas.length !== 2) return registrar(sinCambio);
  const objetivo = par.find((p) => p.doc.id === propuestas[0].doc && p.h === propuestas[0].handle);
  if (!objetivo || !objetivo.cotaEstimada || /incompatibles|pendiente [0-9]/i.test(objetivo.criterio))
    return registrar(sinCambio);
  // Un mismo handle puede haberse partido en varios tramos o repetirse entre plantas.
  if (anterior.piezas.filter((p) => p.doc.id === objetivo.doc.id && p.h === objetivo.h).length !== 1)
    return registrar(sinCambio);
  const modelo = { ...m, cotas: [...(m.cotas ?? []), ...propuestas] };
  trazos.length = 0;
  const nuevo = await calcular(modelo);
  const cambios: NonNullable<Revision["auditoriaCAD"]>[number]["cambios"] = [];
  if (anterior.piezas.length !== nuevo.piezas.length) return registrar(sinCambio);
  const destino = new Map(nuevo.piezas.map((p) => [p.guid, p]));
  for (const a of anterior.piezas) {
    if (a.doc.id !== propuestas[0].doc || a.h !== propuestas[0].handle) {
      if (JSON.stringify(destino.get(a.guid)) !== JSON.stringify(a)) return registrar(sinCambio);
      continue;
    }
    const candidatos = nuevo.piezas.filter((b) => origen(a) === origen(b));
    const b = candidatos[0];
    if (
      candidatos.length !== 1 ||
      !a.cotaEstimada ||
      b.cotaEstimada !== false ||
      b.zFin === undefined ||
      a.zFin === undefined ||
      ![b.z, b.zFin].every((z, i) => Math.abs(z - propuestas[i].metros) < 1e-6)
    )
      return registrar(sinCambio);
    cambios.push({ guid: a.guid, nuevo: b.guid, antes: [a.z, a.zFin], despues: [b.z, b.zFin] });
  }
  if (!cambios.length) return registrar(sinCambio);
  const fuentesControl = await controles();
  if (modelo.docs.some((d) => !fuentesControl.some((f) => f.id === d.id && Array.isArray(f.datos?.grupos))))
    return registrar("Control CAD incompleto. " + sinCambio);
  const control = controlInterno(nuevo.piezas, nuevo.resultados, fuentesControl);
  if (control.avisos.length) return registrar("Control CAD incompleto. " + sinCambio);
  const recalculo = revisionGeometrica(
    s.proyecto_id,
    s.creado_por,
    modelo,
    s.unidad_ifc,
    nuevo.resultados,
    control,
    true,
    cruzarPlantas(trazos, nuevo.piezas, nuevo.resultados),
  );
  const previos = new Map(s.observaciones.map((x) => [clave(x), x]));
  const retenidos = new Set<string>();
  const altas: Observacion[] = [];
  const observaciones = recalculo.observaciones.map((x) => {
    const previa = previos.get(clave(x));
    if (previa && !previa.elementos?.some((e) => cambios.some((c) => c.guid === e.guid)) && !retenidos.has(previa.id)) {
      retenidos.add(previa.id);
      return previa;
    }
    const alta = { ...x, id: "cad-" + ((s.auditoriaCAD?.length ?? 0) + 1) + "-" + x.id };
    altas.push(alta);
    return alta;
  });
  const retirados = s.observaciones.filter((x) => !retenidos.has(x.id));
  if (retirados.some((x) => x.decision || !x.elementos?.some((e) => cambios.some((c) => c.guid === e.guid))))
    return registrar("Hay decisiones o diferencias ajenas al tramo. " + sinCambio);
  // El historial conserva las observaciones retiradas, no participan en la mesa activa.
  const mensajes = s.mensajes.filter((m) => m.tipo !== "resumen" && (!m.ref || retenidos.has(m.ref)));
  mensajes.push({
    n: (s.mensajes.at(-1)?.n ?? 0) + 1,
    t: new Date().toISOString(),
    de: "orquestador",
    para: "todos",
    tipo: "resumen",
    texto: recalculo.resumen!,
    ref: null,
  });
  for (const x of altas)
    mensajes.push({
      n: (mensajes.at(-1)?.n ?? 0) + 1,
      t: new Date().toISOString(),
      de: "orquestador",
      para: "todos",
      tipo: "observacion",
      texto: x.titulo,
      ref: x.id,
    });
  return registrar(
    "Cotas de eje recuperadas del CAD en " +
      propuestas[0].handle +
      " (" +
      propuestas.map((c) => c.original.texto).join(", ") +
      "). Se recalcularon los cruces. " +
      retirados.length +
      " registros archivados y " +
      altas.length +
      " nuevos. Quedan " +
      observaciones.length +
      " hallazgos.",
    { ...s, modelo3d: modelo, controlPlanta: recalculo.controlPlanta, observaciones, mensajes, resumen: recalculo.resumen },
    cambios,
    retirados,
  );
}
