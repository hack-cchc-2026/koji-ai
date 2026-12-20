// Reproduce en local lo que recibe el LLM especialista en una revisión de dos planos (ronda 1 y,
// si hay modelo, ronda 2). Usa las mismas funciones del producto: extracción CAD del contenedor,
// lectura con IA, compararPlanos, planoDeRevision, promptRonda1/2 e instruccionJson.
//
// Desde backend/files (LibreDWG lee su wasm con ruta relativa):
//   bun build ../agentes/scripts/revisar-demo.ts --target=node --outfile=.wrangler/revisar-demo.mjs
//   node --max-old-space-size=480 .wrangler/revisar-demo.mjs ARQUITECTURA.dxf ALCANTARILLADO.dxf
// Sin rutas usa un par sintético (no necesita LibreDWG).
//
// Variables (todas opcionales):
//   PROMPTS_DIR       carpeta de salida de los prompts (por defecto <tmp>/koji-prompts)
//   ROLES             roles separados por coma (por defecto sanitario,arquitecto)
//   OPENCODE_API_KEY  si está, llama al modelo real (lectura IA del plano + rondas)
//   LLM_BASE_URL      endpoint OpenAI-compatible (por defecto el de wrangler.jsonc)
//   LLM_MODELO        modelo del especialista (por defecto el de wrangler.jsonc)
//   LLM_MODELO_LECTURA modelo de la lectura IA del plano (por defecto el de koji-ai-files)
//   RONDA2=0          no correr la ronda 2
// Solo local. No guarda los planos ni su contenido fuera de PROMPTS_DIR. Nunca imprime la clave.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { DEF_ROL, LIMITES } from "../src/config";
import { consultar } from "../src/consultas";
import { compararPlanos } from "../src/coordinacion";
import { capasDeRol, planoDeRevision } from "../src/expediente";
import { instruccionJson, pedirJson, type ConfigLLM, type Uso } from "../src/llm";
import { entregaRonda1, entregaRonda2, esquemaRonda1, esquemaRonda2, INSTRUCCION_CONSULTA, primeraLectura, promptRonda1, promptRonda2 } from "../src/agentes/prompts";
import type { Encargo, Observacion, PlanoExtraccion, Rol } from "../src/tipos";

type Plano = { nombre: string; x: PlanoExtraccion };

const SALIDA = process.env.PROMPTS_DIR ?? join(tmpdir(), "koji-prompts");
const ROLES_DEMO = (process.env.ROLES ?? "sanitario,arquitecto").split(",").map((r) => r.trim()) as Rol[];
const CLAVE = process.env.OPENCODE_API_KEY;
const tokens = (s: string) => Math.ceil(s.length / 4);
const WASM = "node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm";

/** Valores de producción (wrangler.jsonc). Si no se encuentran, los conocidos al escribir esto. */
async function varsProduccion() {
  const texto = await readFile(new URL("../wrangler.jsonc", import.meta.url), "utf8").catch(() => "");
  const v = (k: string, d: string) => texto.match(new RegExp(`"${k}"\\s*:\\s*"([^"]+)"`))?.[1] ?? d;
  return {
    base: v("LLM_BASE_URL", "https://opencode.ai/inference/openai/v1"),
    especialista: v("LLM_MODELO_ESPECIALISTA", "deepseek-v4.1-flash"),
  };
}

async function leerCad(ruta: string): Promise<PlanoExtraccion> {
  if (!existsSync(WASM)) throw new Error(`Corre el script desde backend/files (falta ${WASM}).`);
  const { procesar } = await import("../../files/container/servidor");
  const formato = ruta.toLowerCase().endsWith(".dwg") ? "dwg" : "dxf";
  const r = await procesar(new Request("http://cad/" + formato, { method: "POST", body: await readFile(ruta) }));
  if (r.status !== 200) throw new Error(`El lector CAD respondió ${r.status} con ${ruta}`);
  return (await r.json()) as PlanoExtraccion;
}

/** Lectura IA del preprocesamiento (koji-ai-files). Sin clave queda null, como en producción si falla. */
async function conLecturaIA(x: PlanoExtraccion): Promise<PlanoExtraccion> {
  if (!CLAVE) return { ...x, ia: null };
  const { leerConIA } = await import("../../files/src/lectura-ia");
  try {
    const ia = await leerConIA({ OPENCODE_API_KEY: CLAVE, LLM_BASE_URL: process.env.LLM_BASE_URL, LLM_MODELO_LECTURA: process.env.LLM_MODELO_LECTURA }, x as never);
    return { ...x, ia: ia as PlanoExtraccion["ia"] };
  } catch (e) {
    console.log("  lectura IA falló:", e instanceof Error ? e.message : e);
    return { ...x, ia: null };
  }
}

// ─── Par sintético: muro HA cruzado por PVC Ø110 sin pasada, Ø50 en pasada prevista, Ø75 por puerta ───
function sintetico(): [Plano, Plano] {
  const ejes = [
    ...[0, 4000, 8000, 12000].map((x, i) => [x, -1000, x, 7000 + i * 100]),
    ...[0, 3000, 6000].map((y, j) => [-1000, y, 13000 + j * 100, y]),
  ].map((p, i) => ({ h: "E" + i, t: "LINE", c: "G-EJES", geo: { k: "l" as const, p: p as [number, number, number, number] } }));
  const rect = (x0: number, y0: number, x1: number, y1: number) => ({ k: "p" as const, p: [x0, y0, x1, y0, x1, y1, x0, y1], cerrada: true });
  const arq: PlanoExtraccion = {
    tipo: "plano", unidades: "mm", limites: [-1000, -1000, 13300, 7300],
    capas: [{ nombre: "G-EJES", entidades: 7 }, { nombre: "MUROS-HA", entidades: 2 }, { nombre: "PUERTAS", entidades: 1 }, { nombre: "A-TEXTOS", entidades: 5 }],
    textos: [
      { texto: "BAÑO", capa: "A-TEXTOS", x: 2000, y: 1500 },
      { texto: "COCINA", capa: "A-TEXTOS", x: 6000, y: 1500 },
      { texto: "PASILLO", capa: "A-TEXTOS", x: 6000, y: 4500 },
      { texto: "MURO HA e=20", capa: "A-TEXTOS", x: 3000, y: 3200 },
      { texto: "PASADA Ø160 PREVISTA", capa: "A-TEXTOS", x: 6050, y: 3200 },
      { texto: "P1 0.90x2.10", capa: "PUERTAS", x: 8450, y: 3200 },
    ],
    bloques: [{ nombre: "PUERTA_90", cantidad: 1, ejemplos: [{ x: 8450, y: 3000, capa: "PUERTAS" }] }],
    recintos: [
      { capa: "MUROS-HA", area: 12_000_000, perimetro: 14_000, centro: [2000, 1500], etiqueta: "BAÑO" },
      { capa: "MUROS-HA", area: 12_000_000, perimetro: 14_000, centro: [6000, 1500], etiqueta: "COCINA" },
    ],
    entidades: [...ejes, { h: "W1", t: "LWPOLYLINE", c: "MUROS-HA", geo: rect(0, 2900, 8000, 3100) }, { h: "W2", t: "LWPOLYLINE", c: "MUROS-HA", geo: rect(8900, 2900, 12000, 3100) }],
    resumen_md: "# Arquitectura (sintético)\n- Unidades: mm\n- Capas: G-EJES, MUROS-HA, PUERTAS, A-TEXTOS",
  };
  const tubo = (h: string, x: number, y0: number, y1: number) => ({ h, t: "LINE", c: "ALCANTARILLADO", geo: { k: "l" as const, p: [x, y0, x, y1] as [number, number, number, number] } });
  const san: PlanoExtraccion = {
    ...arq,
    capas: [{ nombre: "G-EJES", entidades: 7 }, { nombre: "ALCANTARILLADO", entidades: 3 }, { nombre: "SAN-TEXTOS", entidades: 3 }],
    textos: [
      { texto: "PVC Ø110 i=2% L=4.00m", capa: "SAN-TEXTOS", x: 2100, y: 4500 },
      { texto: "PVC Ø50", capa: "SAN-TEXTOS", x: 6100, y: 4000 },
      { texto: "PVC Ø75", capa: "SAN-TEXTOS", x: 8550, y: 4000 },
    ],
    bloques: [], recintos: [],
    entidades: [...ejes, tubo("T1", 2000, 1000, 5000), tubo("T2", 6000, 1500, 4500), tubo("T3", 8450, 1500, 4500)],
    resumen_md: "# Alcantarillado (sintético)\n- Unidades: mm\n- Capas: G-EJES, ALCANTARILLADO, SAN-TEXTOS",
  };
  return [{ nombre: "ARQUITECTURA-sintetico", x: arq }, { nombre: "ALCANTARILLADO-sintetico", x: san }];
}

async function main() {
  const [rutaA, rutaB] = process.argv.slice(2);
  const prod = await varsProduccion();
  const cfg: ConfigLLM = {
    base_url: process.env.LLM_BASE_URL ?? prod.base,
    modelo: process.env.LLM_MODELO ?? prod.especialista,
    api_key: CLAVE,
    max_tokens: LIMITES.max_tokens_salida,
    timeout_ms: LIMITES.timeout_llm_ms,
  };

  let planos: Plano[];
  if (rutaA && rutaB) {
    planos = [];
    for (const r of [rutaA, rutaB]) {
      const x = await leerCad(resolve(r));
      console.log(`${basename(r)}: ${x.entidades.length} entidades, ${x.textos.length} textos, ${x.capas.length} capas. RSS ${Math.round(process.memoryUsage().rss / 1024 ** 2)} MiB`);
      planos.push({ nombre: basename(r), x: await conLecturaIA(x) });
    }
  } else {
    console.log("Sin rutas: par sintético.");
    planos = await Promise.all(sintetico().map(async (p) => ({ ...p, x: await conLecturaIA(p.x) })));
  }

  await mkdir(SALIDA, { recursive: true });
  const evidencia = compararPlanos(planos[0], planos[1]);
  await writeFile(join(SALIDA, "evidencia.txt"), evidencia);
  console.log(`\nEvidencia compararPlanos: ${evidencia.length} car (tope 4000)\n${evidencia}\n`);

  const encargos = ROLES_DEMO.map((rol): Encargo => ({
    revision_id: "demo-local",
    version_ids: ["principal", "segundo"],
    rol,
    ronda: 1,
    // Sin contexto guardado ni normas: lo mismo que usa producción en ese caso.
    contexto_md: `# ${DEF_ROL[rol].nombre}\nRevisas ${DEF_ROL[rol].foco}.`,
    plano_md: planoDeRevision(planos, evidencia, rol),
    normas_md: "(El proyecto no tiene normas cargadas que traten tu disciplina.)",
    decisiones_md: "",
    otras: [],
    con_capas: planos.some((pl) => capasDeRol(pl.x, rol).size > 0),
  }));

  console.log(`Límites: plano_md ${LIMITES.max_plano_md} car, ${LIMITES.max_tokens_agente} tokens por agente, salida ${LIMITES.max_tokens_salida}.`);
  for (const e of encargos) {
    const p = promptRonda1(e);
    const sistema = `${p.sistema}${INSTRUCCION_CONSULTA}\n\n${instruccionJson(primeraLectura)}`;
    await escribir(`${e.rol}-ronda1`, sistema, p.usuario);
    console.log(
      `- ${e.rol}: sistema ${sistema.length} car (~${tokens(sistema)} tok), usuario ${p.usuario.length} car (~${tokens(p.usuario)} tok), ` +
        `plano_md ${e.plano_md.length}/${LIMITES.max_plano_md}. ${e.con_capas ? "Abre la ronda 1." : "SIN capas propias: en producción no abre la ronda 1."}`,
    );
  }

  if (!CLAVE) {
    console.log(`\nsin OPENCODE_API_KEY: solo prompts (en ${SALIDA})`);
    return;
  }

  console.log(`\nModelo ${cfg.modelo} en ${new URL(cfg.base_url).host}`);
  const observaciones: Observacion[] = [];
  await Promise.all(
    encargos.map(async (e) => {
      const uso: Uso = { tokens: 0, llamadas: 0 };
      const prompt = promptRonda1(e);
      try {
        const r = await pedirJson(cfg, { ...prompt, sistema: prompt.sistema + INSTRUCCION_CONSULTA, esquema: primeraLectura, max_llamadas: LIMITES.max_llamadas_ronda }, uso);
        if (r.consulta && uso.llamadas < LIMITES.max_llamadas_ronda && uso.tokens * 2 + cfg.max_tokens + 1500 < LIMITES.max_tokens_agente) {
          const x = planos[r.consulta.plano === "segundo" ? 1 : 0].x;
          const respuesta = consultar(x, r.consulta);
          console.log(`  ${e.rol} consulta ${JSON.stringify(r.consulta)} → ${respuesta.slice(0, 300)}`);
          const final = await pedirJson(cfg, { ...prompt, usuario: prompt.usuario + "\nDatos CAD de " + JSON.stringify(r.consulta) + "\n" + respuesta, esquema: esquemaRonda1, max_llamadas: 1 }, uso);
          r.observaciones = final.observaciones;
          r.candidatos = final.candidatos ?? r.candidatos;
        }
        console.log(`  ${e.rol} candidatos: ${JSON.stringify(r.candidatos ?? [])}`);
        entregaRonda1(e, r).forEach((o, i) =>
          observaciones.push({ ...o, id: `${DEF_ROL[e.rol].prefijo}-${i + 1}`, rol: e.rol, ronda: 1, respuestas: [] }),
        );
        console.log(`\n## ${e.rol} ronda 1: ${uso.llamadas} llamadas, ${uso.tokens} tokens`);
        for (const o of observaciones.filter((o) => o.rol === e.rol)) console.log(`- ${o.id} [${o.severidad}] ${o.titulo} @${JSON.stringify(o.ubicacion)}\n  ${o.detalle}`);
      } catch (err) {
        console.log(`\n## ${e.rol} ronda 1 falló (${uso.tokens} tokens): ${err instanceof Error ? err.message : err}`);
      }
    }),
  );

  if (process.env.RONDA2 === "0" || !observaciones.length) return;
  await Promise.all(
    encargos.map(async (e0) => {
      const e = { ...e0, ronda: 2, otras: observaciones.filter((o) => o.rol !== e0.rol) };
      const uso: Uso = { tokens: 0, llamadas: 0 };
      const p = promptRonda2(e);
      await escribir(`${e.rol}-ronda2`, `${p.sistema}\n\n${instruccionJson(esquemaRonda2)}`, p.usuario);
      try {
        const r = await pedirJson(cfg, { ...p, esquema: esquemaRonda2, max_llamadas: LIMITES.max_llamadas_ronda }, uso);
        console.log(`\n## ${e.rol} ronda 2: ${uso.llamadas} llamadas, ${uso.tokens} tokens`);
        const d = entregaRonda2(e, r);
        for (const x of d.respuestas) console.log(`- ${x.postura} ${x.observacion}: ${x.texto}`);
        for (const o of d.observaciones) console.log(`- nueva [${o.severidad}] ${o.titulo}: ${o.detalle}`);
      } catch (err) {
        console.log(`\n## ${e.rol} ronda 2 falló (${uso.tokens} tokens): ${err instanceof Error ? err.message : err}`);
      }
    }),
  );
}

/** Los dos mensajes tal cual van al endpoint (sistema con la instrucción JSON incluida). */
async function escribir(nombre: string, sistema: string, usuario: string) {
  await writeFile(join(SALIDA, `${nombre}.system.md`), sistema);
  await writeFile(join(SALIDA, `${nombre}.user.md`), usuario);
}

await main();
