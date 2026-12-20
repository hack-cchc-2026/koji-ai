// Corre con `bun test`.
import { describe, expect, it } from "bun:test";
import { describirId, especialidadDeId } from "../src/components/agentes/disciplinas";
import { partirItem, partirResumen, sinCodigo } from "../src/components/agentes/informe";

describe("IDs de observación legibles", () => {
  it("reconoce la especialidad por el prefijo", () => {
    expect(especialidadDeId("san-1")).toBe("sanitario");
    expect(especialidadDeId("ELE-4")).toBe("electrico");
    expect(especialidadDeId("arq-2")).toBe("arquitecto");
    expect(especialidadDeId("est-3")).toBe("estructura");
    expect(especialidadDeId("xyz-1")).toBeNull();
  });

  it("describe el ID en palabras", () => {
    expect(describirId("san-1", "Pasada sin sello")).toBe("Sanitario · observación 1 · Pasada sin sello");
    expect(describirId("xyz-7")).toBe("observación 7");
  });

  it("quita las comillas invertidas de la conclusión", () => {
    expect(sinCodigo("`san-1` y `san-2`: resolver")).toBe("san-1 y san-2: resolver");
    expect(partirItem("`san-3`, `san-7` y `san-8`: completar el trazado.").ids).toEqual(["san-3", "san-7", "san-8"]);
    expect(partirItem("**Cerrar.** Texto. IDs: `arq-1`, `san-4`.")).toEqual({ titulo: "Cerrar", cuerpo: "Texto.", ids: ["arq-1", "san-4"] });
  });

  it("separa la primera oración del resumen", () => {
    expect(partirResumen("5 observaciones, 3 graves. Lo más urgente es la logia (2,35 m).")).toEqual({
      primera: "5 observaciones, 3 graves.", resto: "Lo más urgente es la logia (2,35 m).",
    });
  });
});
