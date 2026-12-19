import { readFile } from "node:fs/promises";
import { Dwg_File_Type, LibreDwg } from "@mlightcad/libredwg-web";
import { extraerPlano, firmaVersion, nombreVersionCad, type BaseDwg } from "../src/plano";

import crearModulo from "../node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.js";
import { limitarMemoria } from "../scripts/memoria-wasm.mjs";

async function iniciar() {
  const wasm = await readFile("node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm");
  // Reserva espacio para las entidades JS y el JSON además del heap de LibreDWG.
  const wasmBinary = limitarMemoria(wasm, 16 * 1024 ** 2, 320 * 1024 ** 2);
  const lector = LibreDwg.createByWasmInstance(await crearModulo({ wasmBinary }));
  // Evita expandir adjuntos OLE binarios a enormes cadenas hexadecimales.
  // El extractor de planos no consume ese contenido. El DWG en R2 queda intacto.
  lector.dwg_entity_ole2frame_get_data = () => null;
  return lector;
}

let lib: LibreDwg | undefined;
let ocupado = false;

export async function procesar(req: Request): Promise<Response> {
  const ruta = new URL(req.url).pathname;
  if (ruta === "/health") return new Response(null, { status: 204 });
  if (req.method !== "POST" || !["/dwg", "/dxf"].includes(ruta)) return new Response(null, { status: 404 });
  // LibreDWG usa un archivo temporal compartido. La cola reintenta los errores transitorios.
  if (ocupado) return new Response(null, { status: 503 });
  ocupado = true;
  try {
    const formato = ruta === "/dwg" ? "dwg" : "dxf";
    const buffer = await req.arrayBuffer();
    if (buffer.byteLength > 15 * 1024 * 1024) return new Response(null, { status: 413 });
    const bytes = new Uint8Array(buffer);
    lib ??= await iniciar();
    const datos =
      formato === "dwg"
        ? lib.dwg_read_data(buffer, Dwg_File_Type.DWG)
        : lib.dwg_read_data(new TextDecoder().decode(bytes), Dwg_File_Type.DXF);
    if (!datos) return new Response(null, { status: 422 });
    let base: BaseDwg;
    try {
      base = lib.convert(datos) as unknown as BaseDwg;
    } finally {
      lib.dwg_free(datos);
    }
    if (!base.tables?.LAYER?.entries.length) return new Response(null, { status: 422 });
    const x = extraerPlano(base, formato, nombreVersionCad(firmaVersion(bytes, formato)));
    return Response.json(x);
  } catch (e) {
    lib = undefined;
    console.error("Error de lectura CAD", e instanceof Error ? e.name : "desconocido");
    return new Response(null, { status: 500 });
  } finally {
    ocupado = false;
  }
}
