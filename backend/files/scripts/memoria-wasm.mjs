// Lee y cambia la memoria que declara un módulo WebAssembly (sección 5, "memory").
//
// LibreDWG viene compilado con 1 GB de memoria inicial y 4 GB de máximo. Un Worker tiene 128 MB,
// así que ni siquiera puede crear la instancia ("Cannot allocate Wasm memory for new instance").
// Como el módulo crece solo cuando lo necesita (emscripten con ALLOW_MEMORY_GROWTH), basta con
// declarar menos memoria inicial y un máximo que quepa en el Worker.

const PAGINA = 64 * 1024;

function leerLeb(b, i) {
  let valor = 0;
  let desplazamiento = 0;
  let byte;
  do {
    byte = b[i++];
    valor += (byte & 0x7f) * 2 ** desplazamiento;
    desplazamiento += 7;
  } while (byte & 0x80);
  return [valor, i];
}

function escribirLeb(valor) {
  const bytes = [];
  do {
    let byte = valor & 0x7f;
    valor = Math.floor(valor / 128);
    if (valor) byte |= 0x80;
    bytes.push(byte);
  } while (valor);
  return bytes;
}

/** Recorre las secciones: [{ id, cabeza (byte del id), desde (contenido), hasta }]. */
function secciones(b) {
  const lista = [];
  let i = 8; // "\0asm" + versión
  while (i < b.length) {
    const cabeza = i;
    const id = b[i++];
    let tam;
    [tam, i] = leerLeb(b, i);
    lista.push({ id, cabeza, desde: i, hasta: i + tam });
    i += tam;
  }
  return lista;
}

/** Memoria declarada por el módulo, en bytes: { inicial, maxima } (maxima null si no tiene). */
export function leerMemoria(b) {
  const s = secciones(b).find((x) => x.id === 5);
  if (!s) throw new Error("El .wasm no declara memoria propia (sección 5)");
  let i = s.desde;
  let n, flags, inicial, maxima = null;
  [n, i] = leerLeb(b, i);
  if (n !== 1) throw new Error(`Se esperaba una memoria y hay ${n}`);
  [flags, i] = leerLeb(b, i);
  [inicial, i] = leerLeb(b, i);
  if (flags & 1) [maxima, i] = leerLeb(b, i);
  if (flags & ~1) throw new Error(`Memoria con flags no soportados (${flags}: compartida o de 64 bits)`);
  return { inicial: inicial * PAGINA, maxima: maxima === null ? null : maxima * PAGINA };
}

/** Copia del .wasm con otra memoria inicial y máxima (en bytes, múltiplos de 64 KB). */
export function limitarMemoria(b, inicialBytes, maximaBytes) {
  if (inicialBytes % PAGINA || maximaBytes % PAGINA) throw new Error("La memoria va en páginas de 64 KB");
  leerMemoria(b); // valida que haya exactamente una memoria simple
  const s = secciones(b).find((x) => x.id === 5);
  const contenido = [1, 1, ...escribirLeb(inicialBytes / PAGINA), ...escribirLeb(maximaBytes / PAGINA)];
  const nueva = Uint8Array.from([5, ...escribirLeb(contenido.length), ...contenido]);
  const antes = b.subarray(0, s.cabeza);
  const despues = b.subarray(s.hasta);
  const r = new Uint8Array(antes.length + nueva.length + despues.length);
  r.set(antes, 0);
  r.set(nueva, antes.length);
  r.set(despues, antes.length + nueva.length);
  return r;
}
