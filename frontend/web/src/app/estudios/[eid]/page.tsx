import type { Metadata } from "next";
import { VistaEstudio } from "@/components/estudios/vista-estudio";

export const metadata: Metadata = { title: "Estudio" };

export default async function Page({ params }: PageProps<"/estudios/[eid]">) {
  const { eid } = await params;
  return <VistaEstudio eid={eid} />;
}
