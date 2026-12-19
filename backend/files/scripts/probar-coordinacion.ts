// Desde backend/files: bun build scripts/probar-coordinacion.ts --target=node --outfile=.wrangler/prueba.mjs
// node --max-old-space-size=480 .wrangler/prueba.mjs ARQUITECTURA.dwg ALCANTARILLADO.dwg
// Solo local. No guarda ni envía los planos o su contenido.
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { procesar } from "../container/servidor";
import { compararPlanos } from "../../agentes/src/coordinacion";
import { planoParaRol } from "../../agentes/src/expediente";
import type { PlanoExtraccion } from "../../agentes/src/tipos";

async function leer(ruta: string) {
  const respuesta = await procesar(new Request("http://cad/dwg", { method: "POST", body: await readFile(ruta) }));
  assert.equal(respuesta.status, 200);
  const x = (await respuesta.json()) as PlanoExtraccion;
  console.log(
    "RSS MiB",
    Math.round(process.memoryUsage().rss / 1024 ** 2),
    x.entidades.length,
    "entidades,",
    x.textos.length,
    "textos",
  );
  return x;
}
const a = await leer(process.argv[2]);
const b = await leer(process.argv[3]);
const evidencia = compararPlanos({ nombre: "Arquitectura", x: a }, { nombre: "Alcantarillado", x: b });
for (const valor of ["10 mm", "20 mm", "30 mm", "40 mm", "0.369 m", "11948 × 5057AB2"]) {
  assert.ok(evidencia.includes(valor), "Falta " + valor);
}
const md = planoParaRol(b, "sanitario", 5750);
for (const valor of ["2.45", "7.35", "12.30"]) assert.ok(md.includes(valor), "Falta " + valor);
console.log("Verificados niveles, desnivel y cruce en planta. RSS máximo en KiB:", process.resourceUsage().maxRSS);
