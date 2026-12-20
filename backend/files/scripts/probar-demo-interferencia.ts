// Caso de demo: descarga PVC Ø110 del WC que atraviesa un muro HA sin pasada (docs/demo/interferencias).
// Desde backend/files:
//   bun build scripts/probar-demo-interferencia.ts --target=node --outfile=.wrangler/demo-interferencia.mjs
//   node --max-old-space-size=480 .wrangler/demo-interferencia.mjs \
//     ../../docs/demo/interferencias/ARQUITECTURA.dxf ../../docs/demo/interferencias/ALCANTARILLADO.dxf
// Solo local: no llama al LLM ni escribe en producción.
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { procesar } from "../container/servidor";
import { detectarChoques } from "../src/choques";
import { compararPlanos } from "../../agentes/src/coordinacion";
import { planoParaRol } from "../../agentes/src/expediente";
import type { PlanoExtraccion } from "../../agentes/src/tipos";

const rss = () => Math.round(process.memoryUsage().rss / 1024 ** 2);

async function leer(ruta: string) {
  const respuesta = await procesar(new Request("http://cad/dxf", { method: "POST", body: await readFile(ruta) }));
  assert.equal(respuesta.status, 200, "procesar respondió " + respuesta.status + " para " + ruta);
  const x = (await respuesta.json()) as PlanoExtraccion;
  const capas = x.capas.filter((c) => c.entidades).map((c) => c.nombre + ":" + c.entidades).join(", ");
  console.log(`${ruta}\n  ${x.entidades.length} entidades, ${x.textos.length} textos, ${x.recintos.length} recintos, unidades ${x.unidades}, RSS ${rss()} MiB`);
  console.log("  " + capas);
  if (x.advertencias.length) console.log("  Advertencias: " + x.advertencias.join(" | "));
  return x;
}

const [rutaArq, rutaSan] = process.argv.slice(2);
assert.ok(rutaArq && rutaSan, "Uso: node demo-interferencia.mjs ARQUITECTURA.dxf ALCANTARILLADO.dxf");
const arq = await leer(rutaArq);
const san = await leer(rutaSan);
assert.equal(arq.unidades, "m");
assert.equal(san.unidades, "m");

// 1. Lo que ve la regla de un solo plano (superposición, fierro contra tubería, tubería contra muro).
const choquesDe = (nombre: string, x: PlanoExtraccion) => {
  const r = detectarChoques(x.entidades);
  console.log(`\ndetectarChoques(${nombre}): ${r.cuerpos} cuerpos, ${r.tuberias} tuberías, ${r.muros} muros, ${r.choques.length} choques`);
  for (const g of r.grupos) {
    const pasada = g.pasada ? ` · pasada ${g.pasada.capa} [${g.pasada.handle}]` : "";
    console.log(`  ${g.nivel} ${g.regla}: ${g.a.capa} [${g.a.handles}] × ${g.b.capa} [${g.b.handles}] en ${g.punto.map((n) => n.toFixed(3)).join(", ")}${pasada}`);
  }
  return r.grupos;
};
// Arquitectura: la pasada Ø160 dibujada dentro del muro HA del eje 4 ya no es un choque.
const gruposArq = choquesDe("Arquitectura", arq);
assert.ok(!gruposArq.some((g) => /muro/i.test(g.a.capa + g.b.capa) && /pasad/i.test(g.a.capa + g.b.capa)), "MUROS-HA × PASADAS no es choque");
// Alcantarillado: trae la base de muros (BASE-ARQ-MUROS), así que el tubo de línea × muro se ve en un solo plano.
const gruposSan = choquesDe("Alcantarillado", san);
const cruceEn = (x0: number, x1: number, y0: number, y1: number) =>
  gruposSan.filter((g) => g.regla === "tuberia_muro" && g.punto[0] >= x0 && g.punto[0] <= x1 && g.punto[1] >= y0 && g.punto[1] <= y1);
const [real] = cruceEn(9.19, 9.21, 7.9, 8.1);
assert.ok(real, "Falta el choque real Ø110 × muro en (9.20, 7.90–8.10)");
assert.equal(real.nivel, "grave");
assert.deepEqual([real.a.capa, real.b.capa], ["ALCANTARILLADO-TUBERIA", "BASE-ARQ-MUROS"]);
// El señuelo (Ø50 en x=9.90–10.10, y=1.60) también sale grave aquí: este plano no tiene la capa
// PASADAS (está en arquitectura), así que la regla de un plano no puede saber que la pasada existe.
// La coordinación entre planos (paso 2) es la que la encuentra.
const [senuelo] = cruceEn(9.9, 10.1, 1.59, 1.61);
assert.ok(senuelo && senuelo.nivel === "grave" && !senuelo.pasada, "El señuelo sin capa PASADAS debería salir grave");
// El vano de la puerta de la logia (y=3.95) no es choque, y no hay más cruces que esos dos.
assert.equal(cruceEn(-Infinity, Infinity, 3.65, 4.25).length, 0, "El vano de la puerta no debe marcarse");
assert.equal(cruceEn(-Infinity, Infinity, -Infinity, Infinity).length, 2, "Se esperaban 2 cruces tubería × muro");
console.log("OK 0. Un solo plano: Ø110 × BASE-ARQ-MUROS grave en " + real.punto.map((n) => n.toFixed(3)).join(", ") + "; sin MUROS-HA × PASADAS");

// 2. Coordinación entre los dos planos.
const evidencia = compararPlanos({ nombre: "ARQUITECTURA.dxf", x: arq }, { nombre: "ALCANTARILLADO.dxf", x: san });
console.log("\n--- compararPlanos ---\n" + evidencia + "\n---");
// Alinea por retícula de ejes (si la reconoce) o por muros comunes; los cruces son los mismos.
assert.match(evidencia, /Base (Retícula \d+ · \d+ ejes|muros comunes) .*→ ARQUITECTURA\.dxf \(\d+ anclas/, "No alineó los planos");

const capaDe = (x: PlanoExtraccion, h: string) => x.entidades.find((e) => e.h === h)?.c;
const cruces = [...evidencia.matchAll(/^(?:C\d+ · )?(\S+) × (\S+) en (-?[\d.]+), (-?[\d.]+) · (.+)$/gm)].map((m) => ({
  tubo: m[1], muro: m[2], x: Number(m[3]), y: Number(m[4]), contexto: m[5],
}));
for (const c of cruces) {
  assert.equal(capaDe(san, c.tubo), "ALCANTARILLADO-TUBERIA", "El trazo " + c.tubo + " no es tubería");
  assert.equal(capaDe(arq, c.muro), "MUROS-HA", "El trazo " + c.muro + " no es muro HA");
  assert.ok(c.contexto.startsWith("ALCANTARILLADO-TUBERIA × MUROS-HA · 2 caras a 0.20 m"), "Contexto incompleto: " + c.contexto);
}
// Las dos caras del muro HA (polilínea cerrada de 0,20 m) quedan en un solo cruce, en su punto medio.
const cerca = (x: number, y: number, tol = 0.01) => cruces.filter((c) => Math.hypot(c.x - x, c.y - y) <= tol);
const esperados = [
  { caso: "1. Choque real: PVC Ø110 del WC × muro HA eje D", x: 9.2, y: 8.0, contexto: ["«PVC Ø110", "SIN PASADA a menos de 1 m"] },
  { caso: "2. Señuelo: PVC Ø50 lavaplatos × muro HA eje 4 en la pasada", x: 10.0, y: 1.6, contexto: ["«PVC Ø50", "PASADA DIBUJADA en capa PASADAS a 0.00 m", "«PASADA Ø160 PREVISTA (ver EST-02)»"] },
];
for (const e of esperados) {
  const [c] = cerca(e.x, e.y);
  assert.ok(c, "Falta " + e.caso);
  for (const dato of e.contexto) assert.ok(c.contexto.includes(dato), e.caso + ": falta «" + dato + "» en " + c.contexto);
  console.log(`OK ${e.caso}: ${c.tubo} × ${c.muro} en ${c.x}, ${c.y} · ${c.contexto}`);
}
assert.ok(!cerca(9.2, 8.0)[0].contexto.includes("PASADA DIBUJADA"), "El choque real no tiene pasada");
// 3. Control: el ramal del lavadero sale por el vano de la puerta de la logia (eje 4, y=3,95).
assert.equal(cruces.filter((c) => Math.abs(c.y - 3.95) < 0.3).length, 0, "El vano de la puerta no debe marcarse");
assert.equal(cruces.length, 2, "Se esperaban exactamente 2 cruces (uno por muro)");
console.log("OK 3. Control: sin cruce en el vano de la puerta de la logia (y=3.95)");
// Con el alcantarillado como plano principal salen los mismos cruces (XY del alcantarillado, aquí iguales).
const inversa = compararPlanos({ nombre: "ALCANTARILLADO.dxf", x: san }, { nombre: "ARQUITECTURA.dxf", x: arq });
for (const c of cruces) assert.ok(inversa.includes(`${c.tubo} × ${c.muro} en ${c.x.toFixed(4)}, ${c.y.toFixed(4)} · ${c.contexto}`), "Orden inverso");
// Desniveles leídos de los rótulos de tubería.
for (const valor of ["i=3% L=3.35 m → desnivel relativo 0.101 m", "i=3% L=1.30 m → desnivel relativo 0.039 m"]) {
  assert.ok(evidencia.includes(valor), "Falta " + valor);
}

// 4. Material que lee el especialista sanitario (mismo recorte que en orquestador.ts).
const mdSan = planoParaRol(san, "sanitario", 5750);
const mdArq = planoParaRol(arq, "sanitario", 5750);
for (const valor of ["PVC Ø110 i=3% L=3.35 m", "PVC Ø50 i=3% L=1.30 m", "C.I. N°1 CT=-0.15 CF=-0.57", "ALCANTARILLADO-TUBERIA"]) {
  assert.ok(mdSan.includes(valor), "planoParaRol(sanitario) no incluye " + valor);
}
assert.ok(mdArq.includes("PASADA Ø160 PREVISTA (ver EST-02)"), "El sanitario no ve la pasada de arquitectura");
const material = [evidencia, "# ARQUITECTURA.dxf\n" + mdArq, "# ALCANTARILLADO.dxf\n" + mdSan].join("\n");
if (process.env.VER_MATERIAL) console.log("\n" + material);
console.log(`\nMaterial del especialista sanitario: ${material.length} caracteres (~${Math.round(material.length / 4)} tokens)`);
console.log("Verificado. RSS actual", rss(), "MiB; RSS máximo", Math.round(process.resourceUsage().maxRSS / 1024), "MiB");
