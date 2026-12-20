import type { Metadata } from "next";
import { ListaEstudios } from "@/components/estudios/lista-estudios";

export const metadata: Metadata = { title: "Estudios" };

export default function Page() {
  return <ListaEstudios />;
}
