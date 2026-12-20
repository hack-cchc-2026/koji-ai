import type { Metadata } from "next";
import { VistaRevision } from "@/components/agentes/vista-revision";

export const metadata: Metadata = { title: "Revisión de coordinación" };

export default async function Page({ params }: PageProps<"/proyectos/[pid]/revisiones/[rid]">) {
  const { pid, rid } = await params;
  return <VistaRevision pid={pid} rid={rid} />;
}
