import { it, expect, vi } from "vitest";
import worker from "../src/index";
import { OrquestadorAgent } from "../src/agentes/orquestador";
import type { Env, Revision } from "../src/tipos";
const mock = vi.hoisted(() => ({ orq: null as unknown as OrquestadorAgent }));
vi.mock("agents", () => ({ Agent: class {}, getAgentByName: () => mock.orq }));
import { plano, revision } from "./fixtures";
import { generar, proponer, reubicar } from "../src/desvio";
import { analizarSolidos } from "../src/patrones-3d";
import { revisionGeometrica } from "../src/mesa-3d";
import { disciplinas } from "../src/modelo-3d";
import type { PlanoExtraccion } from "../src/tipos";
function caso(largo: boolean) {
  const line = (c: string, h: string, p: [number, number, number, number]) => ({
    c,
    h,
    t: "LINE",
    geo: { k: "l" as const, p },
  });
  const fuentes: Record<string, PlanoExtraccion> = {
    a: plano,
    b: { ...plano, entidades: [line("E-MURO", "m", largo ? [2400, 1000, 2400, 3000] : [2400, 1650, 2400, 2350])] },
    c: { ...plano, entidades: [line("AGUA-FRIA", "agua", [1500, 2000, 3400, 2000])] },
    d: { ...plano, entidades: [line("S-ALC", "alc", [1500, 2800, 3000, 2800])] },
  };
  const leer = async (id: string) => fuentes[id];
  const puntos = [0, 0, 2000, 0, 0, 0, 2000, 0];
  const modelo = {
    docs: disciplinas.map((rol, i) => ({ rol, id: "abcd"[i], nombre: rol })),
    anclas: { b: puntos, c: puntos, d: puntos },
  };
  const rev = { ...revision([]), modelo3d: modelo };
  return { rev, leer, modelo, fuentes };
}
async function preparar(largo = false) {
  let { rev, leer, modelo, fuentes } = caso(largo);
  const { resultados } = await analizarSolidos(generar(rev, leer, true));
  const r = revisionGeometrica(rev.proyecto_id, "prueba", modelo, undefined, resultados);
  const o = r.observaciones.find(
    (o) => o.elementos?.some((e) => e.handle === "agua") && o.elementos.some((e) => e.handle === "m"),
  )!;
  return { r, o, leer, fuentes };
}
it("rodea un muro corto sin cambiar los extremos ni introducir choques", async () => {
  const { r, o, leer } = await preparar();
  const p = await proponer(r, o.id, leer);
  expect(p.ruta.puntos[0]).toEqual([0.5, 1]);
  expect(p.ruta.puntos.at(-1)).toEqual([2.4, 1]);
  expect(p.eliminados).toBeGreaterThan(0);
  const nuevo = await analizarSolidos(generar(r, leer, true, p.ruta));
  expect(nuevo.piezas.filter((t) => t.h === "agua")).toHaveLength(5);
  expect(
    nuevo.resultados.filter((t) => t.estado !== "Conexión directa" && [t.a, t.b].some((k) => k.h === "agua")),
  ).toHaveLength(0);
});
it("rechaza muros continuos y decisiones protegidas", async () => {
  const { r, o, leer } = await preparar(true);
  await expect(proponer(r, o.id, leer)).rejects.toThrow("ambos extremos");
  o.decision = "cerrada";
  await expect(proponer(r, o.id, leer)).rejects.toThrow("abierta");
});

it("exige autorización explícita y vuelve a validar el IFC antes de descargar", async () => {
  const { r, o, fuentes, pedir } = await escenario();
  const caso = { observacion: o.id };
  expect((await pedir("desvio.ifc")).status).toBe(409);
  expect((await pedir("proponer-desvio", caso, "")).status).toBe(401);
  const p = (await (await pedir("proponer-desvio", caso)).json()) as { id: string };
  expect(p.id).toHaveLength(64);
  const aprobar = { ...caso, id: p.id, confirmarExtremos: true };
  expect((await pedir("aprobar-desvio", { ...caso, id: p.id })).status).toBe(409);
  expect((await pedir("aprobar-desvio", { ...aprobar, id: "otro" })).status).toBe(409);
  expect((await pedir("aprobar-desvio", aprobar)).status).toBe(200);
  expect((await pedir("aprobar-desvio", aprobar)).status).toBe(409);
  const resp = await pedir("desvio.ifc");
  expect(resp.status).toBe(200);
  const ifc = await resp.text();
  expect(ifc.match(/=IFCPIPEFITTING\(/g)).toHaveLength(2);
  expect(ifc.match(/=IFCRELCONNECTSPORTS\(/g)).toHaveLength(4);
  expect(ifc).not.toContain(o.elementos!.find((e) => e.handle === "agua")!.guid);
  expect(r.desvio).toBeUndefined();
  expect(await (await pedir("revision.ifc")).text()).toContain("Muzubi_Decision");
  expect(await (await pedir("revision.ifc?original=1")).text()).not.toContain("Muzubi_Decision");
  fuentes.b.entidades[0].h = "cambiado";
  expect((await pedir("desvio.ifc")).status).not.toBe(200);
});

it("no ofrece trasladar un extremo conectado y excluye redes con pendiente", async () => {
  const { r, leer } = await preparar(true);
  const { piezas } = await analizarSolidos(generar(r, leer, true));
  const tubo = piezas.find((p) => p.h === "agua")!,
    muro = piezas.find((p) => p.h === "m")!;
  expect(reubicar(tubo, muro, piezas).length).toBeGreaterThan(0);
  expect(reubicar({ ...tubo, zFin: tubo.z + 0.1 }, muro, piezas)).toEqual([]);
  expect(reubicar(tubo, muro, [...piezas, { ...tubo, guid: "conectado" }])).toEqual([]);
});

it("aplica la decisión vigente y permite recuperar el original y reabrir", async () => {
  const { o, pedir } = await escenario();
  const original = await (await pedir("revision.ifc")).text();
  o.decision = "dec-1";
  const actualizado = await (await pedir("revision.ifc")).text();
  expect(actualizado).toContain("Muzubi_Decision");
  expect(actualizado).toContain("Aplicado conservando ambos extremos");
  expect(actualizado.match(/=IFCPIPEFITTING\(/g)).toHaveLength(2);
  expect(await (await pedir("revision.ifc?original=1")).text()).toEqual(original);
  o.decision = null;
  expect(await (await pedir("revision.ifc")).text()).toEqual(original);
});

async function escenario() {
  const { r, o, fuentes } = await preparar();
  const env = {
    DB: {
      prepare: () => ({
        bind: () => ({
          all: async () => ({
            results: [
              {
                id: "dec-1",
                decision: "Desviar la tubería",
                motivo: "Prueba local",
                decidido_en: "2026-12-20",
                disciplinas: "[]",
                propuestas: "[]",
                handles: "[]",
              },
            ],
          }),
          first: async () => ({ id: r.id }),
        }),
      }),
    },
    FILES: {
      fetch: async (url: string) =>
        Response.json(url.includes("/proyectos/") ? { nombre: "prueba" } : fuentes[url.split("/").at(-2)!]),
    },
  } as unknown as Env;
  mock.orq = Object.assign(Object.create(OrquestadorAgent.prototype), {
    state: r,
    env,
    setState(x: Revision) {
      this.state = x;
    },
  });
  const pedir = (op: string, body?: unknown, usuario = "prueba") =>
    worker.fetch(
      new Request("https://test/api/agentes/revisiones/" + r.id + "/" + op, {
        method: body ? "POST" : "GET",
        headers: { "X-Koji-Usuario": usuario },
        body: body ? JSON.stringify(body) : undefined,
      }),
      env,
    );
  return { r, o, fuentes, pedir };
}

it("no interpreta negaciones, restricciones ni sugerencias como autorización", async () => {
  const { r, o, leer } = await preparar();
  const { actualizarIfc } = await import("../src/actualizar-ifc");
  const d = {
    observacion: o.id,
    id: "d",
    decision: "Desviar la tubería",
    motivo: "Cruce",
    decidido_por: "prueba",
    decidido_en: "2026-12-20",
  };
  o.decision = d.id;
  for (const cambio of [
    { decision: "No desviar la tubería" },
    { decision: "Desviar la tubería hacia el norte" },
    { restriccion: "No mover el eje" },
  ]) {
    expect((await actualizarIfc(r, [{ ...d, ...cambio }], leer)).rutas).toEqual([]);
  }
  expect((await actualizarIfc(r, [], leer)).rutas).toEqual([]);
});

it("conserva la geometría cuando no hay paso para el desvío decidido", async () => {
  const { r, o, leer } = await preparar(true);
  const { actualizarIfc } = await import("../src/actualizar-ifc");
  o.decision = "d";
  const resultado = await actualizarIfc(
    r,
    [
      {
        observacion: o.id,
        id: "d",
        decision: "Desviar la tubería",
        motivo: "Cruce",
        decidido_por: "prueba",
        decidido_en: "2026-12-20",
      },
    ],
    leer,
  );
  expect(resultado.rutas).toEqual([]);
  expect(resultado.cambios[0].resultado).toContain("Pendiente");
});
