import type { ReactNode } from "react";

import type { EstadoVersion, TipoDocumento } from "@/api/archivos-tipos";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

export const boton = {
  primario:
    "inline-flex items-center justify-center gap-1.5 bg-neutro-900 px-3 py-1.5 text-sm font-semibold text-sobre-acento hover:bg-neutro-700 disabled:cursor-not-allowed disabled:opacity-50",
  secundario:
    "inline-flex items-center justify-center gap-1.5 border border-neutro-300 bg-transparent px-3 py-1.5 text-sm font-medium text-neutro-900 hover:border-neutro-500 hover:bg-neutro-100 disabled:cursor-not-allowed disabled:opacity-50",
  fantasma:
    "inline-flex items-center justify-center gap-1.5 px-2 py-1 text-sm text-neutro-600 hover:bg-neutro-100 hover:text-neutro-900",
};

export const campo =
  "w-full border border-neutro-300 bg-fondo px-2.5 py-1.5 text-sm text-neutro-900 placeholder:text-neutro-400 focus:border-acento-500 focus:outline-none focus:ring-1 focus:ring-acento-500";

export function Tarjeta({
  titulo,
  accion,
  children,
  className,
}: {
  titulo?: ReactNode;
  accion?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cx("border border-neutro-200 bg-superficie", className)}>
      {titulo && (
        <header className="flex min-h-10 items-center justify-between gap-2 border-b border-neutro-200 px-4 py-2">
          <h2 className="rotulo">{titulo}</h2>
          {accion}
        </header>
      )}
      {children}
    </section>
  );
}

const ESTADOS: Record<EstadoVersion, { texto: string; clase: string; punto: string }> = {
  en_cola: { texto: "En cola", clase: "bg-neutro-100 text-neutro-700 ring-neutro-300", punto: "bg-neutro-400" },
  procesando: {
    texto: "Procesando",
    clase: "bg-acento-50 text-acento-700 ring-acento-200",
    punto: "bg-acento-500 animate-pulse",
  },
  listo: { texto: "Listo", clase: "bg-ok-50 text-ok-700 ring-ok-200", punto: "bg-ok-500" },
  error: { texto: "Error", clase: "bg-peligro-50 text-peligro-700 ring-peligro-200", punto: "bg-peligro-500" },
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
        "inline-flex items-center gap-1.5 whitespace-nowrap px-2 py-0.5 text-xs font-medium ring-1 ring-inset",
        e.clase,
      )}
    >
      <span className={cx("size-1.5 rounded-full", e.punto)} aria-hidden />
      {e.texto}
      {estado === "en_cola" && posicion != null && (
        <span className="font-mono text-neutro-500">· pos. {posicion}</span>
      )}
    </span>
  );
}

export function Insignia({ children, tono = "gris" }: { children: ReactNode; tono?: "gris" | "ambar" | "azul" }) {
  const tonos = {
    gris: "bg-neutro-100 text-neutro-600 ring-neutro-200",
    ambar: "bg-aviso-50 text-aviso-800 ring-aviso-300",
    azul: "bg-acento-50 text-acento-700 ring-acento-200",
  };
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 whitespace-nowrap px-1.5 py-0.5 font-mono text-[11px] font-medium ring-1 ring-inset",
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
    <svg viewBox="0 0 16 16" className={cx("size-4 text-neutro-700", className)} aria-hidden fill="none" stroke="currentColor" strokeWidth="1.3">
      <rect x="1.5" y="1.5" width="13" height="13" rx="1" />
      <path d="M1.5 6.5h8v8M9.5 1.5v5M5 10.5h1.5" />
    </svg>
  ) : (
    <svg viewBox="0 0 16 16" className={cx("size-4 text-neutro-500", className)} aria-hidden fill="none" stroke="currentColor" strokeWidth="1.3">
      <path d="M3.5 1.5h6l3 3v10h-9z" />
      <path d="M9.5 1.5v3h3M5.5 8h5M5.5 10.5h5M5.5 13h3" />
    </svg>
  );
}

export function Esqueleto({ className }: { className?: string }) {
  return <div className={cx("esqueleto rounded", className)} aria-hidden />;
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

export function MensajeError({ error, className }: { error: unknown; className?: string }) {
  const texto =
    error instanceof Error && error.message && !/^HTTP \d+$/.test(error.message)
      ? error.message
      : "No pudimos conectar con el servidor de archivos. Revisa que esté corriendo y vuelve a intentar.";
  return (
    <div role="alert" className={cx("rounded-md border border-peligro-200 bg-peligro-50 px-3 py-2 text-sm text-peligro-800", className)}>
      {texto}
    </div>
  );
}

export function EstadoVacio({ titulo, children }: { titulo: string; children?: ReactNode }) {
  return (
    <div className="px-4 py-10 text-center">
      <p className="text-sm font-medium text-neutro-700">{titulo}</p>
      {children && <p className="mx-auto mt-1 max-w-sm text-sm text-neutro-500">{children}</p>}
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
