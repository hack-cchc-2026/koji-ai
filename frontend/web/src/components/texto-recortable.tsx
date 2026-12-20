"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { cx } from "@/components/ui";

const CLAMP = { 2: "line-clamp-2", 3: "line-clamp-3" } as const;

/**
 * Un párrafo largo recortado a 2 o 3 líneas, con «Ver más» solo si de verdad se corta. Abre en su
 * lugar (no mueve el scroll) y cada párrafo se abre por separado.
 */
export function TextoRecortable({
  children,
  lineas = 3,
  className,
}: {
  children: ReactNode;
  lineas?: 2 | 3;
  className?: string;
}) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [abierto, setAbierto] = useState(false);
  const [corta, setCorta] = useState(false);

  useLayoutEffect(() => {
    const p = ref.current;
    if (!p || abierto) return;
    const medir = () => setCorta(p.scrollHeight > p.clientHeight + 1);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(p);
    return () => ro.disconnect();
  }, [abierto, children]);

  return (
    <div className={cx("max-w-prose", className)}>
      <p ref={ref} className={cx(!abierto && CLAMP[lineas])}>
        {children}
      </p>
      {(corta || abierto) && (
        <button type="button" className="enlace mt-1 text-meta" aria-expanded={abierto} onClick={() => setAbierto((a) => !a)}>
          {abierto ? "Ver menos" : "Ver más"}
        </button>
      )}
    </div>
  );
}

/** Ayuda secundaria: una línea «¿Qué es esto?» que se despliega en su lugar. */
export function QueEsEsto({ children, titulo = "¿Qué es esto?" }: { children: ReactNode; titulo?: string }) {
  return (
    <details className="group text-meta text-texto-3">
      <summary className="enlace w-fit cursor-pointer list-none">
        {titulo}
      </summary>
      <div className="mt-2 max-w-prose space-y-1 border-l border-borde pl-3 text-texto-2">{children}</div>
    </details>
  );
}
