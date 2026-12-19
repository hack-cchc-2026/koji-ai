import { VistaProyecto } from "@/components/archivos/vista-proyecto";

export default async function Page({ params }: PageProps<"/proyectos/[pid]">) {
  const { pid } = await params;
  return <VistaProyecto pid={pid} />;
}
