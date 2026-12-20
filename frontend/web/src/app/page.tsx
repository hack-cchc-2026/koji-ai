import type { Metadata } from "next";
import { HealthStatus } from "@/components/health-status";
import { ListaProyectos } from "@/components/archivos/lista-proyectos";

export const metadata: Metadata = { title: "Proyectos" };

export default function Home() {
  return (
    <>
      <main className="mx-auto w-full max-w-pagina flex-1 px-4 py-6 sm:px-6">
        <ListaProyectos />
      </main>
      <footer className="mx-auto w-full max-w-pagina px-4 pb-6 text-meta text-texto-3 sm:px-6">
        <HealthStatus />
      </footer>
    </>
  );
}
