"use client";

import Link from "next/link";
import { useState } from "react";

import type { Version } from "@/api/archivos-tipos";
import { boton, campo } from "@/components/ui";

/** Elige dos versiones (A = antes, B = después) y lleva a la página de comparación. */
export function SelectorVersiones({
  pid,
  did,
  versiones,
  a: aInicial,
  b: bInicial,
}: {
  pid: string;
  did: string;
  versiones: Version[];
  a?: number | null;
  b?: number | null;
}) {
  const numeros = versiones.map((v) => v.numero).sort((x, y) => y - x);
  const [a, setA] = useState(aInicial ?? numeros[1] ?? numeros[0]);
  const [b, setB] = useState(bInicial ?? numeros[0]);
  const href = `/proyectos/${pid}/documentos/${did}/comparar?a=${a}&b=${b}`;

  const select = (valor: number, cambiar: (n: number) => void, etiqueta: string) => (
    <label className="flex items-center gap-1.5 text-cuerpo">
      <span className="text-texto-2">{etiqueta}</span>
      <select value={valor} onChange={(e) => cambiar(Number(e.target.value))} className={`${campo} w-auto py-1 font-mono`}>
        {numeros.map((n) => (
          <option key={n} value={n}>
            v{n}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="flex flex-wrap items-center gap-2">
      {select(a, setA, "Comparar")}
      <button
        type="button"
        className={boton.fantasma}
        onClick={() => {
          setA(b);
          setB(a);
        }}
        aria-label="Intercambiar versiones"
        title="Intercambiar"
      >
        ⇄
      </button>
      {select(b, setB, "con")}
      {a === b ? (
        <span className="text-meta text-texto-2">Elige dos versiones distintas</span>
      ) : (
        <Link href={href} className={boton.primario}>
          Comparar
        </Link>
      )}
    </div>
  );
}
