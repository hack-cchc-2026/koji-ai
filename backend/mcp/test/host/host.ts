// Host mínimo de MCP Apps para probar el panel en local: hace lo que haría Claude (llama la tool,
// lee el recurso ui://, monta el iframe y conecta el puente). Uso, con `bun run dev` corriendo:
//   bun run host  →  http://localhost:5174/?documento=<id del plano>[&version=2][&tema=oscuro]
import { AppBridge, PostMessageTransport } from "@modelcontextprotocol/ext-apps/app-bridge";

const params = new URLSearchParams(location.search);
const URL_MCP = params.get("mcp") ?? "http://localhost:8788/mcp";
const argumentos: Record<string, unknown> = { documento: params.get("documento") ?? "" };
if (params.get("version")) argumentos.version = Number(params.get("version"));
let id = 0;

const registro = document.getElementById("registro")!;
const log = (texto: string) => {
  registro.textContent = `${new Date().toLocaleTimeString()} ${texto}\n${registro.textContent}`;
};

async function rpc(method: string, p?: unknown): Promise<any> {
  const res = await fetch(URL_MCP, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-11-25" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params: p }),
  });
  const texto = await res.text();
  const json = res.headers.get("content-type")?.includes("event-stream")
    ? JSON.parse(texto.split("\n").find((l) => l.startsWith("data:"))!.slice(5))
    : JSON.parse(texto);
  if (json.error) throw new Error(JSON.stringify(json.error));
  return json.result;
}

document.getElementById("pedido")!.textContent = `Usuario: muéstrame el plano → tools/call ver_plano ${JSON.stringify(argumentos)}`;
const resultado = await rpc("tools/call", { name: "ver_plano", arguments: argumentos });
log(`ver_plano → ${resultado.content?.[0]?.text?.slice(0, 300)}`);
const { tools } = await rpc("tools/list");
const uri = tools.find((t: any) => t.name === "ver_plano")._meta.ui.resourceUri;
const recurso = await rpc("resources/read", { uri });
log(`recurso ${uri}: ${recurso.contents[0].text.length} bytes`);

const iframe = document.getElementById("vista") as HTMLIFrameElement;
let tema: "light" | "dark" = params.get("tema") === "oscuro" ? "dark" : "light";
document.body.classList.toggle("oscuro", tema === "dark");
const bridge = new AppBridge(
  null,
  { name: "host-de-prueba", version: "0.0.0" },
  { serverTools: {}, openLinks: {} },
  { hostContext: { theme: tema, displayMode: "inline", availableDisplayModes: ["inline", "fullscreen"] } },
);
bridge.oncalltool = async (p) => {
  log(`panel → tools/call ${p.name} ${JSON.stringify(p.arguments)}`);
  const r = await rpc("tools/call", p);
  log(`  ← ${JSON.stringify(r).length} bytes`);
  return r;
};
bridge.onmessage = async (p) => {
  log(`panel → mensaje de usuario: ${JSON.stringify(p.content)}`);
  return {};
};
bridge.onrequestdisplaymode = async (p) => {
  log(`panel → modo ${p.mode}`);
  return { mode: p.mode };
};
bridge.onsizechange = (p) => {
  if (p.height) iframe.style.height = `${Math.ceil(p.height) + 2}px`;
};
bridge.oninitialized = () => {
  log("panel inicializado; enviando input y resultado");
  void bridge.sendToolInput({ arguments: argumentos });
  void bridge.sendToolResult(resultado);
};

// Conectar antes de cargar el HTML: si no, un panel rápido manda ui/initialize antes de que haya
// quien escuche. contentWindow es el mismo objeto antes y después de cargar srcdoc.
await bridge.connect(new PostMessageTransport(iframe.contentWindow!, iframe.contentWindow!));
iframe.srcdoc = recurso.contents[0].text;

document.getElementById("tema")!.addEventListener("click", (ev) => {
  tema = tema === "light" ? "dark" : "light";
  document.body.classList.toggle("oscuro", tema === "dark");
  (ev.target as HTMLButtonElement).textContent = tema === "light" ? "Tema oscuro" : "Tema claro";
  bridge.setHostContext({ theme: tema, displayMode: "inline" });
});
