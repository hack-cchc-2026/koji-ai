// Lectura del plano con IA, al final del preprocesamiento: complementa lo que LibreDWG extrae.
// Clasifica cada capa por disciplina, interpreta el uso de los recintos, resume el plano y anota
// alertas. La usan los agentes revisores (koji-ai-agentes) para quedarse con lo de su disciplina.
//
// Es opcional: sin OPENCODE_API_KEY, o si el LLM falla o no responde a tiempo, el plano queda
// igual listo, con una advertencia. Nunca se inventa: lo que no valida se descarta.
import type { LecturaIA, PlanoExtraccion } from "./tipos";

export interface EnvIA {
  OPENCODE_API_KEY?: string;
  LLM_BASE_URL?: string;
  LLM_MODELO_LECTURA?: string;
}

const DISCIPLINAS = ["electrico", "sanitario", "gas", "arquitecto", "estructura", "otra"] as const;
/** La subida procesa dentro de waitUntil (~30 s): la lectura no puede pasar de esto. */
const TIMEOUT_MS = 20_000;
const MAX_CAPAS = 120;

/** Lo que se le muestra al modelo: capas con ejemplos de sus textos y bloques, y recintos. */
export function promptLectura(x: PlanoExtraccion): string {
  const textosPorCapa = new Map<string, string[]>();
  for (const t of x.textos) {
    const l = textosPorCapa.get(t.capa) ?? [];
    if (l.length < 4 && !l.includes(t.texto)) l.push(t.texto.replace(/\s+/g, " ").slice(0, 60));
    textosPorCapa.set(t.capa, l);
  }
  const bloquesPorCapa = new Map<string, string[]>();
  for (const b of x.bloques) {
    for (const e of b.ejemplos) {
      const l = bloquesPorCapa.get(e.capa) ?? [];
      if (l.length < 4 && !l.includes(b.nombre)) l.push(b.nombre);
      bloquesPorCapa.set(e.capa, l);
    }
  }
  const capas = [...x.capas].sort((a, b) => b.entidades - a.entidades).slice(0, MAX_CAPAS).map((c) => {
    const t = textosPorCapa.get(c.nombre);
    const b = bloquesPorCapa.get(c.nombre);
    return `- ${c.nombre} (${c.entidades})${t ? ` textos: ${t.map((s) => `"${s}"`).join(", ")}` : ""}${b ? ` bloques: ${b.join(", ")}` : ""}`;
  });
  const recintos = [...new Set(x.recintos.map((r) => r.etiqueta).filter((e): e is string => !!e))].slice(0, 60);
  const titulos = [...x.textos].sort((a, b) => (b.altura ?? 0) - (a.altura ?? 0)).slice(0, 15).map((t) => t.texto.replace(/\s+/g, " ").slice(0, 80));
  return [
    `Plano ${x.formato.toUpperCase()}, unidades ${x.unidades}, ${x.entidades.length} entidades.`,
    `Textos más grandes (títulos, viñeta): ${titulos.map((s) => `"${s}"`).join(", ")}`,
    `Capas (${x.capas.length}):`,
    ...capas,
    `Etiquetas de recintos: ${recintos.join(", ") || "ninguna"}`,
  ].join("\n");
}

const SISTEMA =
  `Eres un revisor de planos de construcción en Chile. Recibes lo que se extrajo de un DWG (capas con ` +
  `ejemplos de sus textos y bloques, y recintos). Responde SOLO un objeto JSON: ` +
  `{"resumen": "2 a 4 frases: qué plano es (planta de arquitectura, instalación sanitaria, eléctrica...), ` +
  `de qué edificación y qué contiene", ` +
  `"capas": [{"capa": "<nombre exacto>", "disciplina": "electrico|sanitario|gas|arquitecto|estructura|otra", "descripcion": "qué dibuja, breve"}], ` +
  `"recintos": [{"etiqueta": "<etiqueta exacta>", "uso": "baño, cocina, dormitorio, circulación..."}], ` +
  `"alertas": ["información que falta o se ve inconsistente para revisar el plano"]}. ` +
  `Clasifica todas las capas listadas. Usa los nombres exactos. Si no sabes, "otra". No inventes. En español.`;

/** Valida y limpia la respuesta: solo capas y recintos que existen en el plano. */
export function normalizarLectura(crudo: unknown, x: PlanoExtraccion, modelo: string): LecturaIA | null {
  if (!crudo || typeof crudo !== "object") return null;
  const o = crudo as Record<string, unknown>;
  if (typeof o.resumen !== "string" || !o.resumen.trim()) return null;
  const nombresCapas = new Set(x.capas.map((c) => c.nombre));
  const etiquetas = new Set(x.recintos.map((r) => r.etiqueta).filter(Boolean));
  const lista = (v: unknown) => (Array.isArray(v) ? v.filter((e): e is Record<string, unknown> => !!e && typeof e === "object") : []);
  const str = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");

  const capas: LecturaIA["capas"] = [];
  for (const c of lista(o.capas)) {
    const capa = str(c.capa, 255);
    if (!nombresCapas.has(capa) || capas.some((k) => k.capa === capa)) continue;
    const d = str(c.disciplina, 20) as LecturaIA["capas"][number]["disciplina"];
    capas.push({ capa, disciplina: DISCIPLINAS.includes(d) ? d : "otra", descripcion: str(c.descripcion, 200) });
  }
  const recintos = lista(o.recintos)
    .map((r) => ({ etiqueta: str(r.etiqueta, 120), uso: str(r.uso, 80) }))
    .filter((r) => etiquetas.has(r.etiqueta) && r.uso);
  const alertas = (Array.isArray(o.alertas) ? o.alertas : []).filter((a): a is string => typeof a === "string" && !!a.trim()).slice(0, 10).map((a) => a.slice(0, 300));
  return { modelo, resumen: o.resumen.trim().slice(0, 1200), capas, recintos, alertas };
}

/** Saca el objeto JSON de la respuesta (quita ```json y texto alrededor). */
export function extraerJson(texto: string): unknown {
  const limpio = texto.replace(/```(?:json)?/gi, "").trim();
  const ini = limpio.indexOf("{");
  const fin = limpio.lastIndexOf("}");
  if (ini < 0 || fin <= ini) return null;
  try {
    return JSON.parse(limpio.slice(ini, fin + 1));
  } catch {
    return null;
  }
}

/** Lee el plano con el LLM. Lanza si no se pudo; quien llama lo deja como advertencia. */
export async function leerConIA(env: EnvIA, x: PlanoExtraccion, hacerFetch: typeof fetch = fetch): Promise<LecturaIA> {
  if (!env.OPENCODE_API_KEY) throw new Error("sin OPENCODE_API_KEY");
  const modelo = env.LLM_MODELO_LECTURA ?? "glm-5.3-flash";
  const r = await hacerFetch(`${(env.LLM_BASE_URL ?? "https://opencode.ai/inference/openai/v1").replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${env.OPENCODE_API_KEY}` },
    body: JSON.stringify({
      model: modelo,
      messages: [
        { role: "system", content: SISTEMA },
        { role: "user", content: promptLectura(x) },
      ],
      max_tokens: 6000,
      temperature: 0.1,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!r.ok) throw new Error(`el LLM respondió ${r.status}`);
  const d = (await r.json()) as { choices?: { message?: { content?: string | null } }[] };
  const lectura = normalizarLectura(extraerJson(d.choices?.[0]?.message?.content ?? ""), x, modelo);
  if (!lectura) throw new Error("la respuesta del LLM no trae una lectura válida");
  return lectura;
}

/** Aviso legible cuando la clasificación con IA no está: el detalle técnico va al log, no a la pantalla. */
export function avisoSinIA(e: unknown): string {
  const { name = "", message = "" } = (e ?? {}) as { name?: string; message?: string };
  const tiempo = name === "TimeoutError" || name === "AbortError" || /timed? ?out|aborted/i.test(String(message));
  return tiempo
    ? "La clasificación con IA no respondió a tiempo; se usaron los nombres de capa. Puedes reprocesar el plano."
    : "La clasificación con IA falló; se usaron los nombres de capa. Puedes reprocesar el plano.";
}
