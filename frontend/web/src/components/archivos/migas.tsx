"use client";

import { type Celda, useCajetin } from "@/components/cajetin";

/**
 * Ruta de la pantalla: Proyectos / Proyecto / Documento… No se dibuja aquí: va a las celdas del
 * cajetín de la barra superior (ver components/cajetin.tsx), que es donde se lee "dónde estoy".
 */
export function Migas({ items }: { items: Celda[] }) {
  useCajetin(items);
  return null;
}
