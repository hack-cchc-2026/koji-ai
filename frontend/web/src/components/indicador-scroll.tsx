"use client";

import { useEffect, useRef, useState } from "react";

import { cx } from "@/components/ui";

/**
 * Aviso de que hay más contenido abajo en un panel con scroll propio: un degradado sutil del color
 * de fondo y una flecha ↓ pequeña. Va como ÚLTIMO hijo del contenedor que hace scroll (queda pegado
 * a su borde inferior con `sticky` y no ocupa alto) y se apaga al llegar al final.
 * `fondo` es la clase `from-*` del color de fondo del panel (p. ej. "from-superficie").
 */
export function IndicadorScroll({ fondo = "from-superficie", className }: { fondo?: string; className?: string }) {
  const yo = useRef<HTMLDivElement>(null);
  const [mas, setMas] = useState(false);
  useEffect(() => {
    const caja = yo.current?.parentElement;
    if (!caja) return;
    const medir = () => setMas(caja.scrollTop + caja.clientHeight < caja.scrollHeight - 4);
    medir();
    caja.addEventListener("scroll", medir, { passive: true });
    const ro = new ResizeObserver(medir);
    ro.observe(caja);
    for (const h of Array.from(caja.children)) ro.observe(h);
    // El contenido cambia (detalles que se abren, líneas que entran): se vuelve a medir.
    const mo = new MutationObserver(medir);
    mo.observe(caja, { childList: true, subtree: true, attributes: true, attributeFilter: ["open", "class", "style"] });
    return () => {
      caja.removeEventListener("scroll", medir);
      ro.disconnect();
      mo.disconnect();
    };
  }, []);
  return (
    <div ref={yo} aria-hidden className={cx("pointer-events-none sticky bottom-0 z-10 h-0", className)}>
      <div className={cx("absolute inset-x-0 bottom-0 flex h-10 items-end justify-center bg-linear-to-t to-transparent pb-1 transition-opacity duration-(--dur-corto) motion-reduce:transition-none", fondo, mas ? "opacity-100" : "opacity-0")}>
        <svg viewBox="0 0 10 10" className="size-2.5 text-texto-3" fill="none" stroke="currentColor" strokeWidth="1.4"><path d="M5 1.5v7M2 5.5l3 3 3-3" /></svg>
      </div>
    </div>
  );
}
