import type { Confianza, Estudio, Fase } from "@/api/estudios-tipos";
import { cx } from "@/components/ui";

export const FASES: { fase: Fase; texto: string }[] = [
  { fase: "inventario", texto: "Inventario" },
  { fase: "calidad", texto: "Calidad de datos" },
  { fase: "evidencia", texto: "Evidencia" },
  { fase: "sintesis", texto: "Síntesis" },
  { fase: "resultado", texto: "Resultado" },
];

const NOMBRES: Record<string, string> = {
  estructura: "Estructura",
  sanitaria: "Sanitaria",
  electrica: "Eléctrica",
  clima: "Clima",
  gas: "Gas",
  arquitectura: "Arquitectura",
  coordinador: "Coordinador",
};
export const disciplina = (d: string) => NOMBRES[d] ?? d.charAt(0).toUpperCase() + d.slice(1);

const PILDORA = "inline-flex items-center gap-1.5 whitespace-nowrap px-2 py-0.5 text-meta font-medium ring-1 ring-inset";

export function PildoraEstudio({ estado }: { estado: Estudio["estado"] }) {
  return estado === "en_curso" ? (
    <span className={cx(PILDORA, "bg-acento-fondo text-acento ring-acento-borde")}>
      <span className="size-1.5 animate-pulse rounded-full bg-acento" aria-hidden />
      En curso
    </span>
  ) : (
    <span className={cx(PILDORA, "bg-ok-fondo text-ok ring-ok-borde")}>Terminado</span>
  );
}

const CONFIANZA: Record<Confianza, string> = {
  alta: "bg-ok-fondo text-ok ring-ok-borde",
  media: "bg-aviso-fondo text-aviso ring-aviso-borde",
  baja: "bg-superficie-2 text-texto-2 ring-borde",
};

export function PildoraConfianza({ confianza }: { confianza: Confianza }) {
  return <span className={cx("px-1.5 py-0.5 font-mono text-rotulo font-medium uppercase ring-1 ring-inset", CONFIANZA[confianza])}>{confianza}</span>;
}

/** Duración "12 min 4 s". */
export function duracion(s: number): string {
  const m = Math.floor(s / 60);
  return m ? `${m} min ${s % 60} s` : `${s} s`;
}
