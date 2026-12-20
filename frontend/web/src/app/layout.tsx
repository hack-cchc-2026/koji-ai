import type { Metadata } from "next";
import { Archivo, Red_Hat_Mono } from "next/font/google";
import "./globals.css";

import { BarraSuperior } from "@/components/barra-superior";
import { MovimientoGlobal } from "@/components/movimiento-global";
import { ProveedorCajetin } from "@/components/cajetin";
import { TitulosRecortados } from "@/components/titulos-recortados";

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
  title: { default: "Muzubi", template: "%s · Muzubi" },
  description: "Planos y normativa de cada proyecto, versionados y listos para el agente.",
};

// Aplica el tema antes de pintar, para que no parpadee: lo guardado por el botón de la barra o,
// si no hay elección, el del sistema. Va inline porque tiene que correr antes que React.
const temaInicial = `try{var t=localStorage.getItem("koji-tema");if(t!=="claro"&&t!=="oscuro")t=matchMedia("(prefers-color-scheme: light)").matches?"claro":"oscuro";document.documentElement.dataset.tema=t}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es-CL"
      className={`${archivo.variable} ${redHatMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: temaInicial }} />
      </head>
      <body className="min-h-full flex flex-col">
        <MovimientoGlobal>
          <ProveedorCajetin>
          <TitulosRecortados />
          <BarraSuperior />
          {children}
        </ProveedorCajetin>
        </MovimientoGlobal>
      </body>
    </html>
  );
}
