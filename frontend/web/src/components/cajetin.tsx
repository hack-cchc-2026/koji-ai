"use client";

import { createContext, type ReactNode, useContext, useEffect, useState } from "react";

/**
 * Dónde estás, para el cajetín de la barra superior. Cada pantalla declara su ruta con <Migas>
 * (proyecto, documento, versión, revisión…) y la barra la dibuja como celdas de cajetín, cada una
 * enlazada a su nivel. Así la barra dice siempre dónde estás y subir de nivel es un clic.
 */
export interface Celda {
  /** Rótulo de la celda, en mayúsculas condensadas: "Proy.", "Doc.", "Ver.", "Rev.". */
  rotulo?: string;
  texto: string;
  href?: string;
  /** Ícono que dice qué es: un plano (dibujo), una norma o una revisión (hallazgos). */
  icono?: "plano" | "norma" | "revision";
}

const Ctx = createContext<{ celdas: Celda[]; poner: (c: Celda[]) => void } | null>(null);

export function ProveedorCajetin({ children }: { children: ReactNode }) {
  const [celdas, poner] = useState<Celda[]>([]);
  return <Ctx.Provider value={{ celdas, poner }}>{children}</Ctx.Provider>;
}

export const useCeldas = () => useContext(Ctx)?.celdas ?? [];

/** Declara la ruta de la pantalla. Al salir de ella, la barra se limpia. */
export function useCajetin(celdas: Celda[]) {
  const poner = useContext(Ctx)?.poner;
  const clave = JSON.stringify(celdas);
  useEffect(() => {
    poner?.(JSON.parse(clave) as Celda[]);
    return () => poner?.([]);
  }, [clave, poner]);
}
