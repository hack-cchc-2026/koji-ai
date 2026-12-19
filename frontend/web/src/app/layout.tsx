import type { Metadata } from "next";
import { Archivo, Red_Hat_Mono } from "next/font/google";
import "./globals.css";

import { BarraSuperior } from "@/components/barra-superior";

// Archivo en sus tres anchos (75–125): condensada para rótulos, normal para texto, ancha para la marca.
const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
  axes: ["wdth"],
});

const redHatMono = Red_Hat_Mono({
  variable: "--font-red-hat-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Koji · Archivos del proyecto",
  description: "Planos y normativa de cada proyecto, versionados y listos para el agente.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es-CL"
      className={`${archivo.variable} ${redHatMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        <BarraSuperior />
        {children}
      </body>
    </html>
  );
}
