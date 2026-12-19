import { VistaRevision } from "@/components/agentes/vista-revision";

export default async function Page({ params }: PageProps<"/proyectos/[pid]/revisiones/[rid]">) {
  const { pid, rid } = await params;
  return <VistaRevision pid={pid} rid={rid} />;
}
