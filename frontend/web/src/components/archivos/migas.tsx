import Link from "next/link";
import { Fragment } from "react";

/** Ruta de navegación: Proyectos / Proyecto / Documento. */
export function Migas({ items }: { items: { texto: string; href?: string }[] }) {
  return (
    <nav aria-label="Ruta" className="flex flex-wrap items-center gap-1.5 text-cuerpo text-texto-2">
      {items.map((it, i) => (
        <Fragment key={i}>
          {i > 0 && <span aria-hidden>/</span>}
          {it.href ? (
            <Link href={it.href} className="hover:text-texto hover:underline">
              {it.texto}
            </Link>
          ) : (
            <span className="text-texto">{it.texto}</span>
          )}
        </Fragment>
      ))}
    </nav>
  );
}
