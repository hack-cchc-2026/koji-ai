import type { EstadoAgente, EstadoRevision, Rol, Severidad } from "@/api/agentes-tipos";
import { cx } from "@/components/ui";

const REVISION: Record<EstadoRevision, { texto: string; clase: string; vivo?: boolean }> = {
  preparando: { texto: "Preparando", clase: "bg-acento-fondo text-acento ring-acento-borde", vivo: true },
  en_curso: { texto: "En curso", clase: "bg-acento-fondo text-acento ring-acento-borde", vivo: true },
  consolidando: { texto: "Consolidando", clase: "bg-acento-fondo text-acento ring-acento-borde", vivo: true },
  terminada: { texto: "Terminada", clase: "bg-ok-fondo text-ok ring-ok-borde" },
  vencida: { texto: "Vencida", clase: "bg-aviso-fondo text-aviso ring-aviso-borde" },
  detenida: { texto: "Detenida", clase: "bg-superficie-2 text-texto ring-borde-fuerte" },
  error: { texto: "Error", clase: "bg-peligro-fondo text-peligro ring-peligro-borde" },
};

export function PildoraRevision({ estado }: { estado: EstadoRevision }) {
  const e = REVISION[estado];
  return (
    <span className={cx("inline-flex items-center gap-1.5 whitespace-nowrap px-2 py-0.5 text-meta font-medium ring-1 ring-inset", e.clase)}>
      {e.vivo && <span className="size-1.5 animate-pulse rounded-full bg-acento" aria-hidden />}
      {e.texto}
    </span>
  );
}

export const ESTADO_AGENTE: Record<EstadoAgente, string> = {
  esperando: "Esperando",
  trabajando: "Trabajando…",
  entregó: "Entregó",
  sin_presupuesto: "Sin presupuesto",
  error: "Error",
};

/** Color de cada agente: el mismo en su tarjeta, sus mensajes y sus observaciones. */
export const COLOR: Record<Rol | "orquestador", string> = {
  orquestador: "bg-texto-2",
  electrico: "bg-agente-electrico",
  sanitario: "bg-agente-sanitario",
  gas: "bg-agente-gas",
  arquitecto: "bg-agente-arquitecto",
};

export const SEVERIDAD: Record<Severidad, string> = {
  alta: "bg-peligro-fondo text-peligro ring-peligro-borde",
  media: "bg-aviso-fondo text-aviso ring-aviso-borde",
  baja: "bg-superficie-2 text-texto-2 ring-borde",
};
