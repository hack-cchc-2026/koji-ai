// Corre con `bun test`.
import { describe, expect, it } from "bun:test";
import { bloquesConclusion } from "../src/components/agentes/informe";

describe("bloquesConclusion", () => {
  it("separa títulos, listas numeradas, viñetas y párrafos, y une las líneas cortadas", () => {
    const md = "## Prioridades\n\n1. **Confirmar el plano.** Mezcla dos edificios\n(san-3, arq-1).\n2. Incorporar arquitectura.\n\n## Puntos en discusión\n- Sin objeciones.\nTexto suelto final.";
    expect(bloquesConclusion(md)).toEqual([
      { tipo: "titulo", texto: "Prioridades" },
      { tipo: "numerado", texto: "**Confirmar el plano.** Mezcla dos edificios (san-3, arq-1)." },
      { tipo: "numerado", texto: "Incorporar arquitectura." },
      { tipo: "titulo", texto: "Puntos en discusión" },
      { tipo: "vineta", texto: "Sin objeciones. Texto suelto final." },
    ]);
  });

  it("un texto sin Markdown queda como párrafo", () => {
    expect(bloquesConclusion("Todo en orden.")).toEqual([{ tipo: "parrafo", texto: "Todo en orden." }]);
  });
});
