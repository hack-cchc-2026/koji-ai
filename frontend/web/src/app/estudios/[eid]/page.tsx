import { VistaEstudio } from "@/components/estudios/vista-estudio";

export default async function Page({ params }: PageProps<"/estudios/[eid]">) {
  const { eid } = await params;
  return <VistaEstudio eid={eid} />;
}
