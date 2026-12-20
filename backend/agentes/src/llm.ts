// Cliente del LLM: OpenCode Zen por su endpoint OpenAI-compatible (POST {base}/chat/completions).
// La salida JSON se pide por prompt y se valida con zod; si no es válida se reintenta una vez
// (o las veces que permita `max_llamadas`). Nunca se inventa una respuesta: si falla, error.
import { z } from "zod";

export interface ConfigLLM {
  base_url: string;
  modelo: string;
  api_key: string | undefined;
  max_tokens: number;
  timeout_ms: number;
  fetch?: typeof fetch;
}

export interface MensajeChat {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface Uso {
  tokens: number;
  llamadas: number;
}

/** Una llamada. Lanza si el proveedor falla o no responde texto. */
export async function chat(cfg: ConfigLLM, mensajes: MensajeChat[]): Promise<{ texto: string; tokens: number }> {
  if (!cfg.api_key) throw new Error("Falta el secreto OPENCODE_API_KEY");
  const r = await (cfg.fetch ?? fetch)(`${cfg.base_url.replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${cfg.api_key}` },
    body: JSON.stringify({ model: cfg.modelo, messages: mensajes, max_tokens: cfg.max_tokens, temperature: 0.2 }),
    signal: AbortSignal.timeout(cfg.timeout_ms),
  });
  if (!r.ok) throw new Error(`El LLM respondió ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const d = (await r.json()) as {
    choices?: { message?: { content?: string | null } }[];
    usage?: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number };
  };
  const texto = d.choices?.[0]?.message?.content ?? "";
  const tokens = d.usage?.total_tokens ?? (d.usage?.prompt_tokens ?? 0) + (d.usage?.completion_tokens ?? 0);
  if (!texto.trim()) throw new Error("El LLM no devolvió texto (¿se le acabaron los tokens razonando?)");
  return { texto, tokens };
}

/**
 * Pide un JSON que cumpla `esquema`. Suma a `uso` lo gastado (también si falla).
 * `max_llamadas` acota los reintentos por JSON inválido.
 */
export async function pedirJson<T>(
  cfg: ConfigLLM,
  op: { sistema: string; usuario: string; esquema: z.ZodType<T>; max_llamadas: number },
  uso: Uso,
): Promise<T> {
  const mensajes: MensajeChat[] = [
    { role: "system", content: `${op.sistema}\n\n${instruccionJson(op.esquema)}` },
    { role: "user", content: op.usuario },
  ];
  let error = "Sin respuesta";
  for (let i = 0; i < op.max_llamadas; i++) {
    const r = await chat(cfg, mensajes);
    uso.tokens += r.tokens;
    uso.llamadas += 1;
    const v = validarJson(r.texto, op.esquema);
    if (v.ok) return v.valor;
    error = v.error;
    mensajes.push(
      { role: "assistant", content: r.texto },
      { role: "user", content: `Tu respuesta no es válida: ${v.error}. Responde solo el JSON corregido.` },
    );
  }
  throw new Error(`El LLM no entregó un JSON válido: ${error}`);
}

/** Saca el primer objeto JSON de un texto (quita ```json y texto alrededor). */
export function extraerJson(texto: string): unknown {
  const limpio = texto.replace(/```(?:json)?/gi, "").trim();
  try {
    return JSON.parse(limpio);
  } catch {
    const ini = limpio.indexOf("{");
    const fin = limpio.lastIndexOf("}");
    if (ini < 0 || fin <= ini) throw new Error("No hay JSON en la respuesta");
    return JSON.parse(limpio.slice(ini, fin + 1));
  }
}

export function validarJson<T>(texto: string, esquema: z.ZodType<T>): { ok: true; valor: T } | { ok: false; error: string } {
  let crudo: unknown;
  try {
    crudo = extraerJson(texto);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "JSON no válido" };
  }
  const r = esquema.safeParse(crudo);
  if (r.success) return { ok: true, valor: r.data };
  return { ok: false, error: r.error.issues.slice(0, 5).map((i) => `${i.path.join(".") || "(raíz)"}: ${i.message}`).join("; ") };
}

export function instruccionJson(esquema: z.ZodType): string {
  return (
    `Responde SOLO con un objeto JSON válido, sin texto antes ni después, que cumpla este JSON Schema: ` +
    `${JSON.stringify(z.toJSONSchema(esquema, { unrepresentable: "any" }))}. Si un dato no aparece, usa null. No inventes.`
  );
}
