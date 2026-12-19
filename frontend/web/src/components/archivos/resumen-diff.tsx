import { cx } from "@/components/ui";

export type TonoDiff = "agregado" | "eliminado" | "modificado" | "sin-cambio";

const TONOS: Record<TonoDiff, string> = {
  agregado: "bg-ok-50 text-ok-800 ring-ok-200",
  eliminado: "bg-peligro-50 text-peligro-800 ring-peligro-200",
  modificado: "bg-aviso-50 text-aviso-900 ring-aviso-300",
  "sin-cambio": "bg-neutro-100 text-neutro-700 ring-neutro-200",
};

/** Fichas de conteo: +agregadas, −eliminadas, ~modificadas, sin cambio. */
export function ResumenDiff({ items }: { items: { tono: TonoDiff; signo: string; n: number; texto: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {items.map((it) => (
        <li key={it.texto} className={cx("inline-flex items-baseline gap-1.5 rounded-md px-2.5 py-1 text-sm ring-1 ring-inset", TONOS[it.tono])}>
          <span className="font-mono font-semibold">
            {it.signo}
            {it.n.toLocaleString("es-CL")}
          </span>
          {it.texto}
        </li>
      ))}
    </ul>
  );
}

const MUESTRA: Record<TonoDiff, string> = {
  agregado: "bg-diff-agregado",
  eliminado: "bg-diff-eliminado",
  modificado: "bg-diff-modificado",
  "sin-cambio": "bg-diff-sin-cambio",
};

export function LeyendaDiff() {
  const items: [TonoDiff, string][] = [
    ["agregado", "Agregado"],
    ["eliminado", "Eliminado"],
    ["modificado", "Modificado"],
    ["sin-cambio", "Sin cambio"],
  ];
  return (
    <ul className="flex flex-wrap gap-4 text-xs text-neutro-600" aria-label="Leyenda">
      {items.map(([t, texto]) => (
        <li key={t} className="flex items-center gap-1.5">
          <span className={cx("h-1 w-4 rounded-full", MUESTRA[t])} aria-hidden />
          {texto}
        </li>
      ))}
    </ul>
  );
}
