"use client";

import { useEffect } from "react";

/**
 * Muestra el texto completo de cualquier elemento recortado con puntos suspensivos (`truncate`,
 * `line-clamp`) al pasar el mouse o al enfocarlo: si el texto no cabe y el elemento no trae su
 * propio `title`, se lo pone. Un solo listener para toda la app.
 */
export function TitulosRecortados() {
  useEffect(() => {
    const alPasar = (e: Event) => {
      let el = e.target instanceof Element ? (e.target as HTMLElement) : null;
      for (let i = 0; el && i < 4; i++, el = el.parentElement) {
        if (el.hasAttribute("title") || el.dataset.tituloAuto === "no") return;
        const recortado = el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;
        const estilo = recortado ? getComputedStyle(el) : null;
        if (estilo && (estilo.textOverflow === "ellipsis" || estilo.webkitLineClamp !== "none")) {
          const texto = el.innerText.trim().replace(/\s+/g, " ");
          if (texto) el.setAttribute("title", texto);
          return;
        }
      }
    };
    document.addEventListener("pointerover", alPasar, { passive: true });
    document.addEventListener("focusin", alPasar);
    return () => {
      document.removeEventListener("pointerover", alPasar);
      document.removeEventListener("focusin", alPasar);
    };
  }, []);
  return null;
}
