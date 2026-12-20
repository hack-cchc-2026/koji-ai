import type { Metadata } from "next";
import { VistaProyecto } from "@/components/archivos/vista-proyecto";

export const metadata: Metadata = { title: "Proyecto" };

export default async function Page({ params }: PageProps<"/proyectos/[pid]">) {
  const { pid } = await params;
  return <VistaProyecto pid={pid} />;
}
