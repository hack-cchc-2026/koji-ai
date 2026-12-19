import { VistaDocumento } from "@/components/archivos/vista-documento";

export default async function Page({ params }: PageProps<"/proyectos/[pid]/documentos/[did]">) {
  const { pid, did } = await params;
  return <VistaDocumento pid={pid} did={did} />;
}
