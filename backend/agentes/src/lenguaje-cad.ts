// Los identificadores y textos originales se conservan en el expediente, fuera del diálogo.
type Documento = { nombre: string; id: string; rol: string };

const historico =
  /\b(?:versiones?|versi[oó]n|v\s*\d+(?:\.\d+)*|antes (?:era|había|se|del cambio)|anterior(?:es|mente)?|previos?|previas?|hist[oó]ric[oa]s?|originalmente|ahora|cambi[oó] respecto|se (?:corrigi[oó]|agreg[oó]|elimin[oó]|modific[oó])|a diferencia de|respecto (?:del|al) plano|ya no|sigue siendo|persiste|se mantuvo|respecto (?:a|de) (?:la|el) (?:otra|otro)|en comparaci[oó]n|archivo[s]?)\b|\.(?:dwg|dxf|ifc)\b/i;

export function sinHistorial(texto: string, docs: Documento[]) {
  for (const d of docs) {
    for (const token of [d.nombre, d.id.length > 8 ? d.id : ""]) {
      if (token.length < 4 || token.toLowerCase() === "plano") continue;
      texto = texto.replace(new RegExp(token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), () => d.rol);
    }
  }
  return texto
    .split(/(?<=[.!?])\s+|\n/)
    .filter((frase) => !historico.test(frase))
    .join("\n")
    .trim();
}
