import type { DecisionDeObservacion } from "./decisiones";
import { proponer } from "./desvio";
import { ErrorPlanoIfc } from "./ifc";
import type { Ruta } from "./ruta-agua";
import type { Revision, PlanoExtraccion } from "./tipos";

export type Cambio = Pick<DecisionDeObservacion, "observacion" | "id" | "decision" | "motivo"> & {
  resultado: string;
  ruta?: Ruta;
};

// Lista cerrada: una negación, una condición o una dirección concreta no autorizan elegir libremente.
function permiteDesvio(d: DecisionDeObservacion) {
  const orden = d.decision.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase().replace(/\s+/g, " ");
  return (
    !d.restriccion &&
    (!d.cede || d.cede === "sanitaria") &&
    /^(?:se aprueba |aprobar )?(?:desviar|rerutear|desvio de) (?:la |el )?(?:tuberia|caneria|tubo|tramo)(?: de agua(?: potable)?)?\.?$/.test(
      orden,
    )
  );
}

export async function actualizarIfc(
  rev: Revision,
  decisiones: DecisionDeObservacion[],
  leer: (id: string) => Promise<PlanoExtraccion>,
) {
  const rutas: Ruta[] = [];
  const cambios: Cambio[] = [];
  const a = rev.desvio;
  if (a && !rev.observaciones.some((o) => o.id === a.observacion && o.decision)) {
    const p = await proponer(rev, a.observacion, leer, !!a.reubicado);
    if (p.id !== a.id) throw new ErrorPlanoIfc("El desvío aprobado ya no corresponde al modelo vigente.");
    rutas.push(p.ruta);
    cambios.push({
      id: a.id,
      observacion: a.observacion,
      decision: "Desvío aprobado",
      motivo: p.aviso,
      resultado: "Aplicado",
      ruta: p.ruta,
    });
  }
  for (const d of [...decisiones].sort(
    (a, b) => a.decidido_en.localeCompare(b.decidido_en) || a.id.localeCompare(b.id),
  )) {
    const cambio: Cambio = { ...d, resultado: "Sin cambio geométrico automático." };
    cambios.push(cambio);
    if (!permiteDesvio(d)) continue;
    // Abrir solo el hallazgo autorizado en una copia. Las demás decisiones protegen sus tramos.
    const copia = {
      ...rev,
      observaciones: rev.observaciones.map((o) => (o.id === d.observacion ? { ...o, decision: null } : o)),
    };
    try {
      const p = await proponer(copia, d.observacion, leer, false, rutas);
      rutas.push(p.ruta);
      cambio.ruta = p.ruta;
      cambio.resultado = "Aplicado conservando ambos extremos. " + p.aviso;
    } catch (e) {
      if (!(e instanceof ErrorPlanoIfc)) throw e;
      cambio.resultado = "Pendiente de geometría. " + e.message;
    }
  }
  return { rutas, cambios };
}
