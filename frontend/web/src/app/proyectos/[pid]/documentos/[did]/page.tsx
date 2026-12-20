import type { Metadata } from "next";
import { VistaDocumento } from "@/components/archivos/vista-documento";

export const metadata: Metadata = { title: "Documento" };

const VISTAS = ["lienzo", "datos", "revisiones"] as const;

export default async function Page({ params, searchParams }: PageProps<"/proyectos/[pid]/documentos/[did]">) {
  const [{ pid, did }, sp] = await Promise.all([params, searchParams]);
  const v = Array.isArray(sp.vista) ? sp.vista[0] : sp.vista;
  const vista = VISTAS.find((x) => x === v) ?? "lienzo";
  return <VistaDocumento pid={pid} did={did} vistaInicial={vista} />;
}
