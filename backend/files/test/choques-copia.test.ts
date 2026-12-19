import { describe, expect, it } from "vitest";

// La web muestra los choques con la misma lógica que el MCP. Si alguien cambia una copia y no
// la otra, este test falla: copia el archivo del MCP y cambia solo el import de tipos.
// node:fs sin tipos de Node (el proyecto usa los de Workers). Vitest corre en backend/files.
const fs = (await import("node:fs" as string)) as { readFileSync(r: string, c: "utf8"): string };

describe("choques.ts", () => {
  it("es igual a la del MCP", () => {
    const limpiar = (s: string) =>
      s
        .split("\n")
        .filter((l) => !l.startsWith("// COPIA de") && !l.startsWith("// import de tipos.") && !l.startsWith("import type { Caja, EntidadPlano, Geo }"))
        .join("\n");
    const mcp = fs.readFileSync("../mcp/src/choques.ts", "utf8");
    const aqui = fs.readFileSync("src/choques.ts", "utf8");
    expect(limpiar(aqui)).toBe(limpiar(mcp));
  });
});
