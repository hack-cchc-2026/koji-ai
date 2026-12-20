import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Página no encontrada" };

export default function NotFound() {
  return (
    <main className="mx-auto w-full max-w-pagina flex-1 px-4 py-12 sm:px-6">
      <div className="max-w-prose border border-borde bg-superficie p-6">
        <p className="rotulo text-texto-3">404</p>
        <h1 className="mt-2 text-titulo font-medium text-texto">No encontramos esta página</h1>
        <p className="mt-2 text-cuerpo text-texto-2">Puede que el enlace esté incompleto o que la página ya no exista.</p>
        <Link href="/" className="enlace mt-6 inline-block text-meta font-medium">Ir a Proyectos</Link>
      </div>
    </main>
  );
}
