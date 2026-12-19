// Lectura de DWG y DXF con LibreDWG compilado a WebAssembly (@mlightcad/libredwg-web, GPL-3.0).
// El pegamento de emscripten va parchado en src/vendor (ver scripts/preparar-libredwg.mjs).
import { Dwg_File_Type, LibreDwg } from "@mlightcad/libredwg-web";
import crearModulo from "./vendor/libredwg-glue.js";
import moduloWasm from "./vendor/libredwg-web.wasm";
import { ErrorDeContenido } from "./errores";
import type { BaseDwg } from "./plano";

let listo: Promise<LibreDwg> | undefined;

/** Inicializa LibreDWG una vez por isolate. */
function iniciar(): Promise<LibreDwg> {
  listo ??= crearModulo({
    instantiateWasm(imports: WebAssembly.Imports, hecho: (i: WebAssembly.Instance, m: WebAssembly.Module) => void) {
      const instancia = new WebAssembly.Instance(moduloWasm, imports);
      hecho(instancia, moduloWasm);
      return instancia.exports;
    },
  }).then((m) => LibreDwg.createByWasmInstance(m));
  return listo;
}

export async function leerDwg(bytes: Uint8Array, formato: "dwg" | "dxf"): Promise<BaseDwg> {
  const lib = await iniciar();
  try {
    const tipo = formato === "dxf" ? Dwg_File_Type.DXF : Dwg_File_Type.DWG;
    // dwg_read_data pide un ArrayBuffer; se evita copiar si el arreglo ya lo ocupa entero.
    const buffer = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer;
    const datos = lib.dwg_read_data(formato === "dxf" ? new TextDecoder().decode(bytes) : (buffer as ArrayBuffer), tipo);
    if (!datos) throw new ErrorDeContenido(`LibreDWG no pudo leer el ${formato.toUpperCase()} (archivo dañado o versión no soportada).`);
    let base: BaseDwg;
    try {
      base = lib.convert(datos) as unknown as BaseDwg;
    } finally {
      lib.dwg_free(datos);
    }
    // Todo dibujo válido tiene al menos la capa "0". Sin capas, LibreDWG no pudo leer nada útil.
    if (!base.tables?.LAYER?.entries?.length) {
      throw new ErrorDeContenido(`El ${formato.toUpperCase()} no tiene capas legibles: el archivo está dañado o su versión no es compatible.`);
    }
    return base;
  } catch (e) {
    if (e instanceof ErrorDeContenido) throw e;
    // Si WebAssembly abortó, la instancia queda inservible: la próxima lectura crea otra.
    listo = undefined;
    const mensaje = String((e as Error).message ?? e);
    // LibreDWG tiene 96 MB (scripts/preparar-libredwg.mjs): un plano que no cabe falla así.
    if (/out of bounds|out of (?:wasm )?memory|cannot enlarge memory|allocat/i.test(mensaje)) {
      throw new ErrorDeContenido(
        `El ${formato.toUpperCase()} es demasiado grande para procesarlo (no cabe en la memoria disponible). ` +
          "Límpialo en AutoCAD (PURGE y AUDIT), divídelo por sectores o niveles, o guárdalo como DWG si es DXF, y vuelve a subirlo.",
      );
    }
    throw new ErrorDeContenido(`No se pudo leer el ${formato.toUpperCase()}: ${mensaje}`);
  }
}
