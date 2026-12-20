// Corre con `bun test`.
import { describe, expect, it } from "bun:test";
import { bloquesConclusion, partirItem } from "../src/components/agentes/informe";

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

describe("conclusión pegada en una línea", () => {
  const pegado = "## Prioridades\n1. **Cerrar los antecedentes base del proyecto.** Completar especificaciones técnicas, memorias e informes; resolver las notas de faltantes de agua potable. IDs: **arq-2, san-1, san-4, ele-2, gas-1, gas-5**. 2. **Incorporar la planta de arquitectura con recintos etiquetados.** Sin esta base no se pueden verificar destinos de recintos. IDs: **arq-1, arq-3**. 5. **Verificar la coordinación estructura-instalaciones:** superficies útil y común del Art. 6.1.5; plano comparativo de sombras. IDs: **arq-4, san-2**.\n## Interferencias entre especialidades\n- **Gas y arquitectura/ventilación:** un ducto no puede bloquear una ventana exigida. Ver **gas-3** y **arq-3/arq-5**.";

  it("separa los ítems numerados aunque vengan en un solo párrafo", () => {
    const b = bloquesConclusion(pegado);
    expect(b.map((x) => x.tipo)).toEqual(["titulo", "numerado", "numerado", "numerado", "titulo", "vineta"]);
    expect(b[1].texto.startsWith("**Cerrar los antecedentes")).toBe(true);
    expect(b[3].texto).toContain("Art. 6.1.5;");
  });

  it("parte cada ítem en título, cuerpo e IDs", () => {
    const b = bloquesConclusion(pegado);
    expect(partirItem(b[1].texto)).toEqual({
      titulo: "Cerrar los antecedentes base del proyecto",
      cuerpo: "Completar especificaciones técnicas, memorias e informes; resolver las notas de faltantes de agua potable.",
      ids: ["arq-2", "san-1", "san-4", "ele-2", "gas-1", "gas-5"],
    });
    expect(partirItem(b[3].texto).titulo).toBe("Verificar la coordinación estructura-instalaciones");
    expect(partirItem(b[5].texto)).toEqual({
      titulo: "Gas y arquitectura/ventilación",
      cuerpo: "un ducto no puede bloquear una ventana exigida. Ver gas-3 y arq-3/arq-5.",
      ids: ["gas-3", "arq-3", "arq-5"],
    });
  });
});
