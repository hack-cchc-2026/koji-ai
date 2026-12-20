import type { Metadata } from "next";
import { VistaContextos } from "@/components/agentes/vista-contextos";

export const metadata: Metadata = { title: "Contextos de los agentes" };

export default async function Page({ params }: PageProps<"/proyectos/[pid]/agentes">) {
  const { pid } = await params;
  return <VistaContextos pid={pid} />;
}
