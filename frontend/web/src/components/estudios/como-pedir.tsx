"use client";

import { useEffect, useId, useRef, useState } from "react";

// Los estudios no se crean desde la app: los pide un agente por el MCP de Muzubi (tool estudio_rutina).
export const PEDIDO_EJEMPLO =
  "Estudia la carpeta <ruta> con la rutina de estudio de Muzubi y concluye cómo revisa y decide la empresa";

export function EjemploPedido() {
  const [copiado, setCopiado] = useState(false);
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(PEDIDO_EJEMPLO);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      /* sin permiso de portapapeles: el texto sigue visible para copiarlo a mano */
    }
  };
  return (
    <div className="flex items-start gap-2 border border-borde bg-superficie-2 p-2 text-left">
      <code className="min-w-0 flex-1 break-words font-mono text-meta text-texto">«{PEDIDO_EJEMPLO}»</code>
      <button
        type="button"
        onClick={copiar}
        className="shrink-0 border border-borde-fuerte px-2 py-1 text-meta text-texto hover:bg-superficie focus-visible:outline focus-visible:outline-1 focus-visible:outline-acento"
      >
        {copiado ? "Copiado" : "Copiar"}
        <span className="sr-only" role="status">{copiado ? "Pedido copiado al portapapeles" : ""}</span>
      </button>
    </div>
  );
}

export function ComoPedirEstudio() {
  const [abierto, setAbierto] = useState(false);
  const id = useId();
  const caja = useRef<HTMLSpanElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => {
      if (!caja.current?.contains(e.target as Node)) setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAbierto(false);
        boton.current?.focus();
      }
    };
    panel.current?.focus();
    document.addEventListener("pointerdown", fuera);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("pointerdown", fuera);
      document.removeEventListener("keydown", tecla);
    };
  }, [abierto]);

  return (
    <span ref={caja} className="relative inline-block">
      <button
        ref={boton}
        type="button"
        aria-expanded={abierto}
        aria-controls={id}
        onClick={() => setAbierto((a) => !a)}
        className="text-acento underline underline-offset-2 hover:no-underline focus-visible:outline focus-visible:outline-1 focus-visible:outline-acento"
      >
        Cómo pedir un estudio
      </button>
      {abierto && (
        <div
          ref={panel}
          id={id}
          role="group"
          aria-label="Cómo pedir un estudio"
          tabIndex={-1}
          className="absolute left-0 top-full z-20 mt-2 w-[min(420px,calc(100vw-2rem))] space-y-3 border border-borde-fuerte bg-superficie p-4 text-cuerpo text-texto-2 outline-none"
        >
          <ol className="list-decimal space-y-1 pl-5">
            <li>Abre Claude o ChatGPT con el conector de Muzubi.</li>
            <li>Pide el estudio indicando la carpeta de proyectos de tu empresa.</li>
            <li>Vuelve aquí: revisa lo que aprendió y aprueba los criterios.</li>
          </ol>
          <EjemploPedido />
          <p className="text-meta text-texto-3">
            El agente usa la herramienta <code className="font-mono">estudio_rutina</code> de Muzubi.
          </p>
        </div>
      )}
    </span>
  );
}
