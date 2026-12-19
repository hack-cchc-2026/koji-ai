import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// El panel (MCP App) se entrega como un único HTML con el JS y el CSS en línea: el host lo pide
// con resources/read y lo muestra en un iframe sin acceso a otros orígenes. Three.js va adentro,
// así que no hace falta CDN ni CSP. El Worker lo importa como texto (src/tools/ver_plano.ts).
export default defineConfig({
  root: "ui",
  plugins: [viteSingleFile()],
  build: {
    outDir: "../dist-ui",
    // Sin vaciar la carpeta: si el archivo desaparece un instante, `wrangler dev` falla al recargar.
    emptyOutDir: false,
    rollupOptions: { input: "ui/plano.html" },
  },
});
