// Corre con `bun test`.
import { describe, expect, it } from "bun:test";
import { clasificar, estructurarConclusion, oraciones } from "../src/components/agentes/conclusion-estructurada";
import { REVISION_EJEMPLO } from "../src/lib/revision-ejemplo";
import { bloquesConclusion } from "../src/components/agentes/informe";

describe("oraciones", () => {
  it("corta en punto seguido de mayúscula, no en decimales ni abreviaturas", () => {
    expect(oraciones("La altura es 2,35 m. Cumple el Art. 4.1.2 de la OGUC. Bien")).toEqual([
      "La altura es 2,35 m.", "Cumple el Art. 4.1.2 de la OGUC.", "Bien",
    ]);
    expect(oraciones("Ver Art. Primero del decreto.")).toEqual(["Ver Art. Primero del decreto."]);
    expect(oraciones("  ")).toEqual([]);
  });
});

describe("clasificar", () => {
  it("la primera con conteos es el titular, sin el punto final", () => {
    expect(clasificar("5 observaciones, 3 graves.", true)).toEqual({ tipo: "titular", texto: "5 observaciones, 3 graves" });
    expect(clasificar("5 observaciones, 3 graves.", false).tipo).toBe("simple");
  });

  it("'lo más urgente es X: …' → Urgente · X", () => {
    expect(clasificar("Lo más urgente es la logia: no tiene ventilación.", false)).toEqual({ tipo: "urgente", tema: "Logia", texto: "No tiene ventilación." });
    expect(clasificar("Lo mas urgente es el shaft.", false)).toEqual({ tipo: "urgente", tema: "Shaft", texto: "" });
  });

  it("propone/sugiere con una especialidad → Propuesta (Especialidad)", () => {
    expect(clasificar("Eléctrico propone bajarla por el hall.", false)).toEqual({ tipo: "propuesta", rol: "electrico", texto: "Bajarla por el hall." });
    expect(clasificar("Sanitario sugiere que el ducto vaya aparte.", false)).toEqual({ tipo: "propuesta", rol: "sanitario", texto: "El ducto vaya aparte." });
    // Si la especialidad no es el sujeto, la oración queda entera.
    expect(clasificar("Se propone mover el tablero según la norma eléctrica.", false)).toEqual({ tipo: "propuesta", rol: "electrico", texto: "Se propone mover el tablero según la norma eléctrica." });
    // Sin especialidad, no es propuesta.
    expect(clasificar("Se sugiere revisar todo.", false).tipo).toBe("simple");
  });

  it("'Además: …' y 'También …' → Además", () => {
    expect(clasificar("Además: la altura no cumple.", false)).toEqual({ tipo: "ademas", texto: "La altura no cumple." });
    expect(clasificar("También falta el plano de gas.", false)).toEqual({ tipo: "ademas", texto: "Falta el plano de gas." });
  });
});

describe("estructurarConclusion", () => {
  it("parte el resumen del ejemplo como lo pide la lámina", () => {
    const [b] = bloquesConclusion(REVISION_EJEMPLO.resumen!);
    expect(b.tipo).toBe("parrafo");
    expect(estructurarConclusion(b.texto)).toEqual([
      { tipo: "titular", texto: "5 observaciones, 3 graves" },
      { tipo: "urgente", tema: "Logia", texto: "No tiene ventilación para el calefón y la canalización eléctrica ocupa el recorrido del gas." },
      { tipo: "propuesta", rol: "electrico", texto: "Bajarla por el hall." },
      { tipo: "ademas", texto: "La altura de cielo del estar (2,35 m) no cumple el mínimo de la ordenanza v2 (2,40 m)." },
    ]);
  });

  it("si nada lleva rótulo, null (queda el párrafo de hoy)", () => {
    expect(estructurarConclusion("5 observaciones, 3 graves. Revisar el plano con calma.")).toBeNull();
    expect(estructurarConclusion("Todo en orden.")).toBeNull();
  });

  it("no toca el formato de Prioridades: el primer bloque es un título", () => {
    const b = bloquesConclusion("## Prioridades\n1. **Lo más urgente es X:** algo.\n2. Otro.");
    expect(b[0].tipo).toBe("titulo");
  });
});
