"use client";

import { useRef, useState } from "react";

import { boton } from "@/components/ui";

/**
 * Muestra un SVG como imagen (nunca como HTML) con zoom y arrastre.
 * `src` puede ser una URL o un data URL armado con `svgComoDataUrl`.
 */
export function VistaSvg({ src, alt }: { src: string; alt: string }) {
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const arrastre = useRef<{ x: number; y: number } | null>(null);

  const acercar = (f: number) => setZoom((z) => Math.min(20, Math.max(0.5, z * f)));
  const reiniciar = () => {
    setZoom(1);
    setPos({ x: 0, y: 0 });
  };

  return (
    <div className="relative overflow-hidden rounded-md border border-neutro-200 bg-superficie">
      <div
        className="h-[420px] cursor-grab touch-none select-none active:cursor-grabbing sm:h-[520px]"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          arrastre.current = { x: e.clientX - pos.x, y: e.clientY - pos.y };
        }}
        onPointerMove={(e) => {
          if (arrastre.current) setPos({ x: e.clientX - arrastre.current.x, y: e.clientY - arrastre.current.y });
        }}
        onPointerUp={() => (arrastre.current = null)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- SVG generado por el backend, sin optimizar */}
        <img
          src={src}
          alt={alt}
          draggable={false}
          className="h-full w-full object-contain"
          style={{ transform: `translate(${pos.x}px, ${pos.y}px) scale(${zoom})` }}
        />
      </div>
      <div className="absolute right-2 top-2 flex gap-1 rounded-md bg-superficie/90 p-1 shadow-sm">
        <button className={boton.fantasma} onClick={() => acercar(1.4)} aria-label="Acercar">+</button>
        <button className={boton.fantasma} onClick={() => acercar(1 / 1.4)} aria-label="Alejar">−</button>
        <button className={boton.fantasma} onClick={reiniciar}>Ajustar</button>
      </div>
      <p className="pointer-events-none absolute bottom-2 left-2 font-mono text-[11px] text-neutro-400">
        {Math.round(zoom * 100)}% · arrastra para mover
      </p>
    </div>
  );
}

export const svgComoDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
