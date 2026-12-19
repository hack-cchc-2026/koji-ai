// Prueba de humo contra un servidor corriendo: `bun test/smoke.ts [url]`.
// Por defecto contra `bun run dev` (http://localhost:8788/mcp). Habla Streamable HTTP como un cliente real.
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const URL_MCP = new URL(process.argv[2] ?? "http://localhost:8788/mcp");

const cliente = new Client({ name: "smoke", version: "0" });
await cliente.connect(new StreamableHTTPClientTransport(URL_MCP));

const { tools } = await cliente.listTools();
console.log(`ok  ${tools.length} tools: ${tools.map((t) => t.name).sort().join(", ")}`);

const r = await cliente.callTool({ name: "read_normas", arguments: { consulta: "NCh 433" } });
const texto = JSON.stringify(r.content);
if (!r.isError || !texto.includes("no está implementada")) throw new Error(`read_normas inesperado: ${texto}`);
console.log("ok  read_normas responde que no está implementada");

await cliente.close();
console.log("Todo bien.");
