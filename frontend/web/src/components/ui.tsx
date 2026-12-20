import type { ReactNode } from "react";

import type { EstadoVersion, TipoDocumento } from "@/api/archivos-tipos";
import { ApiError } from "@/api/client";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export const boton = {
  primario:
    "inline-flex items-center justify-center gap-1.5 bg-texto px-3 py-1.5 text-cuerpo font-semibold text-sobre-claro hover:bg-texto-2 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 transition-[scale,background-color] duration-(--dur-micro) ease-estandar",
  secundario:
    "inline-flex items-center justify-center gap-1.5 border border-borde-fuerte bg-transparent px-3 py-1.5 text-cuerpo font-medium text-texto hover:border-texto-3 hover:bg-superficie-2 disabled:cursor-not-allowed disabled:opacity-50",
  fantasma:
    "inline-flex items-center justify-center gap-1.5 px-2 py-1 text-cuerpo text-texto-2 hover:bg-superficie-2 hover:text-texto",
  peligro:
    "inline-flex items-center justify-center gap-1.5 border border-peligro-borde bg-peligro-fondo px-3 py-1.5 text-cuerpo font-semibold text-peligro hover:border-peligro disabled:cursor-not-allowed disabled:opacity-50",
};

export const campo =
  "w-full border border-borde-fuerte bg-fondo px-2.5 py-1.5 text-cuerpo text-texto placeholder:text-texto-3 focus:border-acento focus:outline-none focus:ring-1 focus:ring-acento";

export function Tarjeta({
  titulo,
  accion,
  children,
  className,
  id,
}: {
  titulo?: ReactNode;
  accion?: ReactNode;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section id={id} className={cx("border border-borde bg-superficie", className)}>
      {titulo && (
        <header className="flex min-h-10 items-center justify-between gap-2 border-b border-borde px-4 py-2">
          <h2 className="rotulo">{titulo}</h2>
          {accion}
        </header>
      )}
      {children}
    </section>
  );
}

const ESTADOS: Record<EstadoVersion, { texto: string; clase: string; punto: string }> = {
  en_cola: { texto: "En cola", clase: "bg-superficie-2 text-texto ring-borde-fuerte", punto: "bg-texto-3" },
  procesando: {
    texto: "Procesando",
    clase: "bg-acento-fondo text-acento ring-acento-borde",
    punto: "bg-acento",
  },
  listo: { texto: "Listo", clase: "bg-ok-fondo text-ok ring-ok-borde", punto: "bg-ok" },
  error: { texto: "Error", clase: "bg-peligro-fondo text-peligro ring-peligro-borde", punto: "bg-peligro" },
};

export function PildoraEstado({
  estado,
  posicion,
  titulo,
}: {
  estado: EstadoVersion;
  posicion?: number | null;
  titulo?: string;
}) {
  const e = ESTADOS[estado];
  return (
    <span
      title={titulo}
      className={cx(
        "inline-flex items-center gap-1.5 whitespace-nowrap px-2 py-0.5 text-meta font-medium ring-1 ring-inset",
        e.clase,
      )}
    >
      <span className={cx("size-1.5", e.punto)} aria-hidden />
      {e.texto}
      {estado === "en_cola" && posicion != null && (
        <span className="font-mono text-texto-2">· pos. {posicion}</span>
      )}
    </span>
  );
}

export function Insignia({ children, tono = "gris" }: { children: ReactNode; tono?: "gris" | "ambar" | "azul" }) {
  const tonos = {
    gris: "bg-superficie-2 text-texto-2 ring-borde",
    ambar: "bg-aviso-fondo text-aviso ring-aviso-borde",
    azul: "bg-acento-fondo text-acento ring-acento-borde",
  };
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 whitespace-nowrap px-1.5 py-0.5 font-mono text-rotulo font-medium ring-1 ring-inset",
        tonos[tono],
      )}
    >
      {children}
    </span>
  );
}

/** Ícono simple por tipo: plano (cuadrícula) o norma (hoja con líneas). */
export function IconoTipo({ tipo, className }: { tipo: TipoDocumento; className?: string }) {
  return tipo === "plano" ? (
    <svg viewBox="0 0 16 16" className={cx("size-4 text-texto", className)} aria-hidden fill="none" stroke="currentColor" strokeWidth="1.3">
      <rect x="1.5" y="1.5" width="13" height="13" rx="1" />
      <path d="M1.5 6.5h8v8M9.5 1.5v5M5 10.5h1.5" />
    </svg>
  ) : (
    <svg viewBox="0 0 16 16" className={cx("size-4 text-texto-2", className)} aria-hidden fill="none" stroke="currentColor" strokeWidth="1.3">
      <path d="M3.5 1.5h6l3 3v10h-9z" />
      <path d="M9.5 1.5v3h3M5.5 8h5M5.5 10.5h5M5.5 13h3" />
    </svg>
  );
}

/**
 * Ícono de revisión de coordinación: dos círculos que se cruzan (dos especialidades que se
 * encuentran). Distingue una revisión (hallazgos) de un plano (dibujo) en títulos, migas y listas.
 */
export function IconoRevision({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={cx("size-4 text-texto", className)} aria-hidden fill="none" stroke="currentColor" strokeWidth="1.3">
      <circle cx="6" cy="8" r="4.5" />
      <circle cx="10" cy="8" r="4.5" />
    </svg>
  );
}

export function Esqueleto({ className }: { className?: string }) {
  return <div className={cx("esqueleto", className)} aria-hidden />;
}

export function FilasEsqueleto({ filas = 4 }: { filas?: number }) {
  return (
    <div className="space-y-2 p-4" aria-busy aria-label="Cargando">
      {Array.from({ length: filas }, (_, i) => (
        <Esqueleto key={i} className="h-7 w-full" />
      ))}
    </div>
  );
}

const SERVICIO = {
  archivos: "No pudimos conectar con el servidor de archivos.",
  agentes: "El servicio de agentes no responde ahora.",
} as const;

/**
 * Un error dice qué pasó y deja una salida: `children` lleva las acciones (volver, ver un ejemplo,
 * reintentar). `servicio` nombra a quién no se pudo alcanzar, para no culpar al que no es.
 */
export function MensajeError({ error, className, servicio = "archivos", children }: {
  error: unknown; className?: string; servicio?: keyof typeof SERVICIO; children?: ReactNode;
}) {
  // Un servicio caído (sin respuesta o 5xx) se explica con el nombre del servicio; si el backend
  // mandó un mensaje propio, se muestra ese.
  const caido = error instanceof ApiError && (error.status === 0 || error.status >= 500) && /^HTTP \d+$/.test(error.message);
  const propio = !caido && error instanceof Error && !!error.message && !/^HTTP \d+$/.test(error.message);
  const texto = propio ? (error as Error).message : `${SERVICIO[servicio]} Vuelve a intentar en un momento; si sigue, avisa al equipo.`;
  return (
    <div role="alert" className={cx("space-y-2 border border-peligro-borde bg-peligro-fondo px-4 py-3 text-cuerpo", className)}>
      <p className="text-peligro">{texto}</p>
      {children && <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-meta">{children}</div>}
    </div>
  );
}

export function EstadoVacio({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return (
    <div className="px-4 py-10 text-center">
      <p className="text-cuerpo font-medium text-texto">{titulo}</p>
      {children && <p className="mx-auto mt-1 max-w-sm text-cuerpo text-texto-2">{children}</p>}
    </div>
  );
}

export function Version({ n, className }: { n: number; className?: string }) {
  return (
    <span className={cx("delta", className)} title={`Versión ${n}`}>
      {n}
    </span>
  );
}
