import type { Proyecto } from "@/api/archivos-tipos";

export type OrdenProyectos = "recientes" | "nombre";

/** Sin tildes ni mayúsculas, para comparar lo que se escribe con nombres y descripciones. */
const plano = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

/**
 * Filtra por nombre y descripción (sin distinguir mayúsculas ni tildes) y ordena:
 * "recientes" por actualizado_en, de más nuevo a más viejo; "nombre" alfabético en español.
 */
export function filtrarProyectos<P extends Pick<Proyecto, "nombre" | "descripcion" | "actualizado_en">>(
  lista: readonly P[], texto: string, orden: OrdenProyectos,
): P[] {
  const q = plano(texto);
  const quedan = q ? lista.filter((p) => plano(`${p.nombre} ${p.descripcion ?? ""}`).includes(q)) : [...lista];
  return orden === "nombre"
    ? quedan.sort((a, b) => a.nombre.localeCompare(b.nombre, "es", { sensitivity: "base", numeric: true }))
    : quedan.sort((a, b) => Date.parse(b.actualizado_en) - Date.parse(a.actualizado_en));
}
