// Tipos de módulos sin declaraciones propias.

declare module "*.wasm" {
  const modulo: WebAssembly.Module;
  export default modulo;
}

// Build de navegador de mammoth (sin módulos de Node). Solo lo que se usa.
declare module "mammoth/mammoth.browser.js" {
  interface Resultado { value: string; messages: { type: string; message: string }[] }
  const mammoth: { convertToMarkdown(entrada: { arrayBuffer: ArrayBuffer }): Promise<Resultado> };
  export default mammoth;
}
