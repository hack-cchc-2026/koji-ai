import type { Metadata } from "next";
import { VistaComparar } from "@/components/archivos/vista-comparar";

export const metadata: Metadata = { title: "Comparar versiones" };

const numero = (v: string | string[] | undefined) => {
  const n = Number(Array.isArray(v) ? v[0] : v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

export default async function Page({
  params,
  searchParams,
}: PageProps<"/proyectos/[pid]/documentos/[did]/comparar">) {
  const [{ pid, did }, sp] = await Promise.all([params, searchParams]);
  return <VistaComparar pid={pid} did={did} a={numero(sp.a)} b={numero(sp.b)} />;
}
