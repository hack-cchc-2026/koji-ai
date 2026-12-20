import type { Observacion } from "@/api/agentes-tipos";
import { interferenciaDe } from "@/lib/correccion-propuesta";
import { pinesDe } from "./proyeccion-v2";

/**
 * Lo que dibuja el comparador v1/v2 (comparador-v2.tsx) sobre cada pin: si la observación queda
 * corregida en la v2 (decidida), con corrección propuesta (sugerida por el orquestador) o abierta, y
 * qué marca dejaría Muzubi. Todo sale de las observaciones y de interferenciaDe; nada se inventa.
 */

export type EstadoV2 = "decidida" | "sugerida" | "abierta";

export interface MarcaV2 {
  id: string; x: number; y: number;
  severidad: Observacion["severidad"];
  estado: EstadoV2;
  /** "pasada": manguito en el cruce tubería × muro; "marca": nube de revisión en el punto. */
  tipo: "pasada" | "marca";
  /** Rótulo corto de la corrección ("pasada Ø160 mm"), o null si es una marca genérica o sigue abierta. */
  rotulo: string | null;
}

const PASADA = /pasada|manguito/i;

export function marcasV2(obs: Observacion[]): MarcaV2[] {
  return pinesDe(obs).map(({ id, x, y, o }) => {
    const estado: EstadoV2 = o.decision ? "decidida" : o.sugerencia ? "sugerida" : "abierta";
    const cruce = interferenciaDe(o);
    const tipo = cruce || PASADA.test(`${o.titulo} ${o.sugerencia?.decision ?? ""}`) ? "pasada" : "marca";
    const rotulo = estado === "abierta" || tipo === "marca" ? null : cruce?.diametro ? `pasada Ø${cruce.diametro + 50} mm` : "pasada";
    return { id, x, y, severidad: o.severidad, estado, tipo, rotulo };
  });
}

/** Cuántas quedan corregidas, propuestas y abiertas (y de éstas, cuántas graves) en la v2. */
export function resumenV2(marcas: MarcaV2[]) {
  const n = (e: EstadoV2) => marcas.filter((m) => m.estado === e).length;
  return { decididas: n("decidida"), sugeridas: n("sugerida"), abiertas: n("abierta"), graves: marcas.filter((m) => m.estado === "abierta" && m.severidad === "alta").length };
}

/** Mueve el deslizador (0–100) con el teclado; null si la tecla no le corresponde. */
export function moverDeslizador(pos: number, tecla: string, grande = false): number | null {
  const paso = grande ? 20 : 5;
  const nuevo = tecla === "ArrowLeft" || tecla === "ArrowDown" ? pos - paso
    : tecla === "ArrowRight" || tecla === "ArrowUp" ? pos + paso
    : tecla === "Home" ? 0 : tecla === "End" ? 100 : null;
  return nuevo == null ? null : Math.min(100, Math.max(0, nuevo));
}
