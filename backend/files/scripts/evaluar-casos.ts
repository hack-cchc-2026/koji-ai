// Mide la capa determinista (lectura del DXF + compararPlanos + clasificación por datos) contra la
// verdad de los casos de docs/demo/interferencias/casos. Solo local: no llama al LLM.
// Desde backend/files:
//   bun build scripts/evaluar-casos.ts --target=node --outfile=.wrangler/evaluar-casos.mjs
//   node --max-old-space-size=480 .wrangler/evaluar-casos.mjs ../../docs/demo/interferencias/casos [--json salida.json]
//
// Informa, por caso y por conjunto (desarrollo / ciego): cruces encontrados, clasificación por datos,
// falsas altas y duplicados; las puertas de suficiencia; y el alcance de los casos sobre los ejes del
// problema (catalogo.json), con el eje menos cubierto y la tasa de acierto por cada valor de eje.
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { procesar } from "../container/servidor";
import { candidatos, compararPlanos, type Candidato } from "../../agentes/src/coordinacion";
import type { PlanoExtraccion } from "../../agentes/src/tipos";

type Tipo = "choque" | "senuelo" | "permitido" | "control";
interface Item {
  id: string;
  tipo: Tipo;
  punto: [number, number];
  elemento: string;
  pasada: string;
  geometria: string;
  esperado: { clasificacion: string | null; severidad: string | null };
  descripcion: string;
}
interface Verdad {
  id: string;
  conjunto: "desarrollo" | "ciego";
  ejes: Record<string, string>;
  principal: string;
  segundo: string;
  /** Unidades de dibujo del plano principal, en las que vienen los puntos. Por omisión, metros. */
  unidades?: "m" | "cm" | "mm";
  items: Item[];
}
interface Catalogo {
  ejes: Record<string, string[]>;
}

/** Un candidato corresponde a un cruce de la verdad si está a menos de esto (m, plano principal). */
const TOLERANCIA = 0.3;
const POR_METRO = { m: 1, cm: 100, mm: 1000 } as const;
const PUERTAS = { encontrados: 1, clasificacion: 0.95, falsas_altas: 0 };

const rss = () => Math.round(process.memoryUsage().rss / 1024 ** 2);

async function leer(ruta: string): Promise<PlanoExtraccion> {
  const r = await procesar(new Request("http://cad/dxf", { method: "POST", body: await readFile(ruta) }));
  if (r.status !== 200) throw new Error(`procesar respondió ${r.status} para ${ruta}`);
  return (await r.json()) as PlanoExtraccion;
}

/** ¿El item salió como debía? Es la unidad de las tasas por valor de eje. */
function acierto(it: Item, encontrados: Candidato[]): boolean {
  if (it.tipo === "control") return encontrados.length === 0;
  if (it.tipo === "permitido") return !encontrados.some((c) => c.regla === "choque_sin_pasada");
  return encontrados.length > 0 && encontrados[0].regla === it.esperado.clasificacion;
}

async function evaluarCaso(dir: string, v: Verdad) {
  const t0 = performance.now();
  const arq = await leer(join(dir, v.principal));
  const san = await leer(join(dir, v.segundo));
  const evidencia = compararPlanos({ nombre: v.principal, x: arq }, { nombre: v.segundo, x: san });
  const ms = Math.round(performance.now() - t0);
  const lista = [...candidatos(evidencia).values()];
  const base = evidencia.match(/^Base .*$/m)?.[0] ?? null;

  // Cada candidato va al cruce de la verdad más cercano dentro de la tolerancia.
  const de = new Map<string, Candidato[]>();
  const sueltos: Candidato[] = [];
  for (const c of lista) {
    const cerca = v.items
      .map((it) => ({ it, d: Math.hypot(it.punto[0] - c.x, it.punto[1] - c.y) }))
      .filter((x) => x.d <= TOLERANCIA * POR_METRO[v.unidades ?? "m"])
      .sort((a, b) => a.d - b.d)[0];
    if (cerca) de.set(cerca.it.id, [...(de.get(cerca.it.id) ?? []), c]);
    else sueltos.push(c);
  }
  const porItem = v.items.map((it) => {
    const enc = de.get(it.id) ?? [];
    return { it, enc, ok: acierto(it, enc) };
  });
  const reales = porItem.filter((p) => p.it.tipo === "choque" || p.it.tipo === "senuelo");
  const hallados = reales.filter((p) => p.enc.length > 0);
  const bienClasificados = hallados.filter((p) => p.enc[0].regla === p.it.esperado.clasificacion);
  const falsasAltas = [
    ...porItem.filter((p) => (p.it.tipo === "control" || p.it.tipo === "permitido") && p.enc.some((c) => c.regla === "choque_sin_pasada")).map((p) => p.it.id),
    ...sueltos.filter((c) => c.regla === "choque_sin_pasada").map((c) => `${c.id}@${c.x.toFixed(2)},${c.y.toFixed(2)}`),
  ];
  return {
    id: v.id,
    conjunto: v.conjunto,
    ejes: v.ejes,
    ms,
    rss: rss(),
    base,
    parcial: /Comparación parcial|evidencia recortada/.test(evidencia),
    caracteres: evidencia.length,
    candidatos: lista.length,
    reales: reales.length,
    encontrados: hallados.length,
    clasificados_bien: bienClasificados.length,
    falsas_altas: falsasAltas,
    duplicados: porItem.reduce((s, p) => s + Math.max(0, p.enc.length - 1), 0),
    sueltos: sueltos.length,
    items: porItem.map((p) => ({
      id: p.it.id, tipo: p.it.tipo, elemento: p.it.elemento, pasada: p.it.pasada, geometria: p.it.geometria,
      ok: p.ok, candidatos: p.enc.map((c) => `${c.id}:${c.regla ?? "sin regla"}`),
    })),
  };
}

type Resultado = Awaited<ReturnType<typeof evaluarCaso>>;
const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)} %` : "—");

function resumen(nombre: string, rs: Resultado[]) {
  const s = (f: (r: Resultado) => number) => rs.reduce((a, r) => a + f(r), 0);
  const reales = s((r) => r.reales), enc = s((r) => r.encontrados), bien = s((r) => r.clasificados_bien);
  const fa = s((r) => r.falsas_altas.length);
  const puertas = {
    encontrados: reales ? enc / reales >= PUERTAS.encontrados : true,
    clasificacion: enc ? bien / enc >= PUERTAS.clasificacion : true,
    falsas_altas: fa <= PUERTAS.falsas_altas,
  };
  return {
    nombre, casos: rs.length, reales, encontrados: enc, clasificados_bien: bien, falsas_altas: fa,
    duplicados: s((r) => r.duplicados), sueltos: s((r) => r.sueltos), puertas,
    suficiente: Object.values(puertas).every(Boolean),
  };
}

/** Alcance: valores de cada eje con al menos un cruce real o de control en los casos dados. */
function alcance(cat: Catalogo, vs: Verdad[]) {
  const ejes = Object.entries(cat.ejes).map(([eje, valores]) => {
    const vistos = new Set<string>();
    for (const v of vs)
      for (const it of v.items) {
        const val = eje in v.ejes ? v.ejes[eje] : (it as unknown as Record<string, string>)[eje];
        if (valores.includes(val)) vistos.add(val);
      }
    return { eje, cubiertos: vistos.size, total: valores.length };
  });
  const cubiertos = ejes.reduce((a, e) => a + e.cubiertos, 0), total = ejes.reduce((a, e) => a + e.total, 0);
  const peor = [...ejes].sort((a, b) => a.cubiertos / a.total - b.cubiertos / b.total)[0];
  return { cubiertos, total, ejes, peor };
}

/** Tasa de acierto por valor de eje: dónde falla la capa determinista. */
function porValor(cat: Catalogo, rs: Resultado[]) {
  const filas: { eje: string; valor: string; ok: number; n: number }[] = [];
  for (const [eje, valores] of Object.entries(cat.ejes))
    for (const valor of valores) {
      let ok = 0, n = 0;
      for (const r of rs)
        for (const it of r.items) {
          if (it.tipo === "control") continue;
          const val = eje in r.ejes ? r.ejes[eje] : (it as unknown as Record<string, string>)[eje];
          if (val !== valor) continue;
          n++;
          if (it.ok) ok++;
        }
      filas.push({ eje, valor, ok, n });
    }
  return filas;
}

const args = process.argv.slice(2);
const raiz = args.find((a) => !a.startsWith("--"));
if (!raiz) throw new Error("Uso: node evaluar-casos.mjs <carpeta de casos> [--json salida.json]");
const salida = args.includes("--json") ? args[args.indexOf("--json") + 1] : null;
const cat = JSON.parse(await readFile(join(raiz, "catalogo.json"), "utf8")) as Catalogo;
const dirs = (await readdir(raiz, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort();

const verdades: Verdad[] = [];
const resultados: Resultado[] = [];
for (const d of dirs) {
  const v = JSON.parse(await readFile(join(raiz, d, "verdad.json"), "utf8")) as Verdad;
  verdades.push(v);
  try {
    resultados.push(await evaluarCaso(join(raiz, d), v));
  } catch (e) {
    // Un caso que no se puede leer cuenta: queda en la salida y hace fallar la corrida.
    console.log(`${v.id}: ERROR ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  }
}

console.log("\n## Por caso\n");
console.log("| Caso | Conjunto | Ejes del caso | Base | Encontrados | Clasif. por datos | Falsas altas | Duplicados | Sueltos | Evidencia | ms | RSS |");
console.log("|---|---|---|---|---|---|---|---|---|---|---|---|");
for (const r of resultados) {
  const e = r.ejes;
  const base = r.base ? r.base.replace(/^Base /, "").split(" → ")[0].slice(0, 28) : "sin alinear";
  console.log(`| ${r.id} | ${r.conjunto} | ${Object.values(e).join(" · ")} | ${base}${r.parcial ? " (parcial)" : ""} | ${r.encontrados}/${r.reales} | ${r.clasificados_bien}/${r.encontrados} | ${r.falsas_altas.length} | ${r.duplicados} | ${r.sueltos} | ${r.caracteres} car. | ${r.ms} | ${r.rss} |`);
}
console.log("\n## Fallas por cruce\n");
for (const r of resultados)
  for (const it of r.items.filter((i) => !i.ok))
    console.log(`- ${r.id} ${it.id} ${it.tipo} · ${it.elemento} · pasada ${it.pasada} · ${it.geometria} → ${it.candidatos.join(", ") || "sin candidato"}`);

console.log("\n## Suficiencia (capa determinista)\n");
const conjuntos = [resumen("desarrollo", resultados.filter((r) => r.conjunto === "desarrollo")), resumen("ciego", resultados.filter((r) => r.conjunto === "ciego")), resumen("todos", resultados)];
console.log("| Conjunto | Casos | Encontrados | Clasificación por datos | Falsas altas | Duplicados | Puertas |");
console.log("|---|---|---|---|---|---|---|");
for (const c of conjuntos) {
  const p = Object.entries(c.puertas).map(([k, ok]) => `${ok ? "✅" : "❌"} ${k}`).join(" · ");
  console.log(`| ${c.nombre} | ${c.casos} | ${c.encontrados}/${c.reales} (${pct(c.encontrados, c.reales)}) | ${c.clasificados_bien}/${c.encontrados} (${pct(c.clasificados_bien, c.encontrados)}) | ${c.falsas_altas} | ${c.duplicados} | ${p} |`);
}

console.log("\n## Alcance y diversificación\n");
for (const [nombre, vs] of [["desarrollo", verdades.filter((v) => v.conjunto === "desarrollo")], ["ciego", verdades.filter((v) => v.conjunto === "ciego")], ["todos", verdades]] as const) {
  const a = alcance(cat, vs);
  console.log(`- ${nombre}: alcance ${a.cubiertos}/${a.total} (${pct(a.cubiertos, a.total)}); eje menos cubierto: ${a.peor.eje} ${a.peor.cubiertos}/${a.peor.total}`);
}
console.log("\n## Acierto por valor de eje (sin controles)\n");
console.log("| Eje | Valor | Acierto |");
console.log("|---|---|---|");
for (const f of porValor(cat, resultados)) console.log(`| ${f.eje} | ${f.valor} | ${f.ok}/${f.n} (${pct(f.ok, f.n)}) |`);

if (salida) await writeFile(salida, JSON.stringify({ resultados, conjuntos, alcance: alcance(cat, verdades), por_valor: porValor(cat, resultados) }, null, 1));
console.log(`\nRSS máximo ${Math.round(process.resourceUsage().maxRSS / 1024)} MiB`);
