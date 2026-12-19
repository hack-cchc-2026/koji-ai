import { HealthStatus } from "@/components/health-status";
import { ListaProyectos } from "@/components/archivos/lista-proyectos";

export default function Home() {
  return (
    <>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6">
        <ListaProyectos />
      </main>
      <footer className="mx-auto w-full max-w-5xl px-4 pb-6 text-xs text-neutro-400 sm:px-6">
        <HealthStatus />
      </footer>
    </>
  );
}
