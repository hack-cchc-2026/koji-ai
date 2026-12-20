import type { PlanoExtraccion } from "./tipos";
import type { Planta } from "./evidencia-3d";

type Texto = PlanoExtraccion["textos"][number];
type Par = { superior: Map<number, string>; inferior: Map<number, string>; cara: "piso" | "cielo" };
const limpiar = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[−–]/g, "-")
    .replace(/\s+/g, " ")
    .trim();

// Una sección puede contener varias losas. Se requiere identificación conjunta
// de sección, cara y piso. NPT no equivale a cara superior estructural.
export function cortesLosa(planta: Planta, textos: Texto[], origen: string) {
  const pares = new Map<string, Par>();
  const directas: { cara: "piso" | "cielo"; texto: string; fuente: string }[] = [];
  for (const t of textos) {
    const capa = limpiar(t.capa).replaceAll("_", " ");
    if (/fundacion|cimiento|radier|cubierta/.test(capa)) continue;
    const nota = limpiar(t.texto);
    const cabecera = nota.match(/^(?:corte|seccion)\s+([a-z0-9]+(?:\s*-\s*[a-z0-9]+)?)\s*[:|]?\s+(losa .+)$/);
    const idCapa = capa.match(/^(?:corte|seccion) +([a-z0-9]+(?:\s*-\s*[a-z0-9]+)?)$/)?.[1];
    const id = cabecera?.[1] ?? idCapa;
    if (!id || (idCapa && idCapa.replace(/\s/g, "") !== id.replace(/\s/g, ""))) continue;
    const m = (cabecera?.[2] ?? nota).match(
      /^losa (?:de )?(piso|cielo) (?:de )?(?:piso |planta |nivel )?(tipo|\d+)[º°]?\s*[:|,]?\s+(.+)$/,
    );
    if (!m) continue;
    if (m[2] === "tipo" ? !planta.tipo : !planta.numeroUnico || Number(m[2]) !== planta.numero) continue;
    const cara = m[1] as "piso" | "cielo";
    const fuente = origen + t.texto.trim() + " [" + t.capa + " @ " + t.x.toFixed(3) + ", " + t.y.toFixed(3) + "]";
    if (/^(?:e\.?|esp\.?|espesor)\s*[:=]?\s*\d+(?:[.,]\d+)?\s*(?:mm|cm|m)?$/.test(m[3])) {
      directas.push({ cara, texto: m[3], fuente });
      continue;
    }
    // Mantener el signo y exigir unidad de longitud en las elevaciones absolutas.
    const valores = m[3].split(/\s*[;|]\s*/);
    const lecturas = valores.map((s) =>
      s.match(
        /^(n\.?s\.?l\.?|n\.?i\.?l\.?|cara superior|cara inferior)\s*[:=]?\s*([+-]?)\s*(\d+(?:[.,]\d+)?)\s*(mm|cm|m)$/,
      ),
    );
    if (lecturas.some((v) => !v)) continue;
    const clave = JSON.stringify([id.replace(/\s/g, ""), cara, m[2]]);
    const par = pares.get(clave) ?? { cara, superior: new Map<number, string>(), inferior: new Map<number, string>() };
    for (const v of lecturas) {
      if (!v) continue;
      const mm = Number(v[2] + v[3].replace(",", ".")) * (v[4] === "m" ? 1000 : v[4] === "cm" ? 10 : 1);
      const lado = /^(?:cara superior|n\.?s)/.test(v[1]) ? par.superior : par.inferior;
      lado.set(Math.round(mm * 1000) / 1000, fuente);
    }
    pares.set(clave, par);
  }
  for (const par of pares.values()) {
    const [sup] = par.superior.keys(),
      [inf] = par.inferior.keys();
    const valor = Math.round((sup - inf) * 1000) / 1000;
    const refs = [...new Set([...par.superior.values(), ...par.inferior.values()])].join(" · ");
    if (par.superior.size !== 1 || par.inferior.size !== 1 || valor < 40 || valor > 1000) {
      (planta.avisosLosa ??= []).push("Corte incompleto o contradictorio. Verificar ambas caras. " + refs);
      if (par.superior.size > 1 || par.inferior.size > 1 || par.superior.size * par.inferior.size > 0)
        directas.push({ cara: par.cara, texto: "", fuente: refs });
      continue;
    }
    directas.push({ cara: par.cara, texto: "e=" + valor + " mm", fuente: refs + " · Diferencia entre caras de losa" });
  }
  return directas;
}
