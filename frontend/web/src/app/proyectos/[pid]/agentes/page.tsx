import { VistaContextos } from "@/components/agentes/vista-contextos";

export default async function Page({ params }: PageProps<"/proyectos/[pid]/agentes">) {
  const { pid } = await params;
  return <VistaContextos pid={pid} />;
}
