import { it, expect } from "vitest";
import { sinHistorial } from "../src/lenguaje-cad";

it("omite comparaciones y conserva las medidas de la planta", () => {
  const docs = [{ nombre: "Planta.[E]+.DXF", id: "privado-1234", rol: "estructura" }];
  const texto = sinHistorial(
    "En la versión anterior no existía. Revisar Planta.[E]+.dxf a 2,30 m. En V2 se corrigió. Verificar la reserva antes de hormigonar.",
    docs,
  );
  expect(texto).toBe("Revisar estructura a 2,30 m.\nVerificar la reserva antes de hormigonar.");
  expect(sinHistorial("Antes era otra cosa. La tubería de otro.dwg persiste.", docs)).toBe("");
});
