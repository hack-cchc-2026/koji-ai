// Un cliente MCP real contra el servidor, en memoria (sin red ni Worker). `bun test`.
import { describe, expect, test } from "bun:test";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { crearServidor } from "../src/server";

const TOOLS = ["cubicacion", "detect_choques", "read_files", "read_normas"];

async function conectar() {
  const [lado_cliente, lado_servidor] = InMemoryTransport.createLinkedPair();
  await crearServidor({}).connect(lado_servidor);
  const cliente = new Client({ name: "test", version: "0" });
  await cliente.connect(lado_cliente);
  return cliente;
}

describe("servidor MCP", () => {
  test("expone las tools con nombres ASCII", async () => {
    const { tools } = await (await conectar()).listTools();
    const nombres = tools.map((t) => t.name).sort();
    expect(nombres).toEqual(TOOLS);
    for (const n of nombres) expect(n).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
  });

  test("todas son de solo lectura y tienen descripción", async () => {
    const { tools } = await (await conectar()).listTools();
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint).toBe(true);
      expect(t.description?.length).toBeGreaterThan(0);
    }
  });

  // Mientras una tool no esté construida, responde un error claro en vez de inventar.
  test("las tools sin construir avisan que no están implementadas", async () => {
    const cliente = await conectar();
    const args: Record<string, Record<string, string>> = {
      detect_choques: { archivo: "modelo.ifc" },
      cubicacion: { archivo: "modelo.ifc" },
      read_files: {},
      read_normas: { consulta: "NCh 433" },
    };
    for (const [name, a] of Object.entries(args)) {
      const r = await cliente.callTool({ name, arguments: a });
      expect(r.isError).toBe(true);
      expect(JSON.stringify(r.content)).toContain("no está implementada");
    }
  });
});
