import { cx } from "@/components/ui";
import type { Especialidad } from "./disciplinas";

/**
 * Ícono de cada especialidad: 14 px, trazo 1,5, en el color de su agente (es una marca, no texto).
 * Le dice a quien no es de la industria de qué trata un "san-1" sin leer el prefijo.
 * Eléctrico rayo, sanitario gota, gas llama, arquitectura escuadra, estructura viga, orquestador nodo.
 */
const TRAZO: Record<Especialidad, React.ReactNode> = {
  electrico: <path d="M8.25 1.5 3.5 8h3.75L5.75 12.5 10.5 6H6.75z" />,
  sanitario: <path d="M7 1.75S3.25 5.9 3.25 8.6a3.75 3.75 0 0 0 7.5 0C10.75 5.9 7 1.75 7 1.75Z" />,
  gas: <path d="M7 12.5c-2.15 0-3.75-1.5-3.75-3.55 0-2.45 2.1-3.4 2.35-6.45 1.95 1.1 2.55 2.75 2.3 4.15.65-.35 1.05-.95 1.2-1.7 1.15 1 1.65 2.4 1.65 4 0 2.05-1.6 3.55-3.75 3.55Z" />,
  arquitecto: <><path d="M2 1.75v10.5h10.5z" /><path d="M4.5 7.25v2.5H7z" /></>,
  estructura: <path d="M2.5 2.25h9M2.5 11.75h9M7 2.25v9.5" />,
  orquestador: <><circle cx="7" cy="7" r="1.75" /><circle cx="2.5" cy="2.75" r="1.1" /><circle cx="11.5" cy="2.75" r="1.1" /><circle cx="7" cy="12" r="1.1" /><path d="m3.35 3.55 2.4 2.25M10.65 3.55 8.25 5.8M7 8.75v2.15" /></>,
};

const SIN_COLOR = new Set<Especialidad>(["estructura", "orquestador"]);

export function IconoEspecialidad({ esp, className }: { esp: Especialidad; className?: string }) {
  return (
    <svg viewBox="0 0 14 14" width={14} height={14} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"
      className={cx("size-3.5 shrink-0", SIN_COLOR.has(esp) && "text-texto-2", className)}
      style={SIN_COLOR.has(esp) ? undefined : { color: `var(--color-agente-${esp})` }} aria-hidden>
      {TRAZO[esp]}
    </svg>
  );
}
