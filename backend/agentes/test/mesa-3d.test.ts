import { expect, it, vi } from "vitest";
import { plano } from "./fixtures";
import type { Env, PlanoExtraccion, Revision } from "../src/tipos";
import worker from "../src/index";
const mock = vi.hoisted(() => ({ guardar: vi.fn(), ver: vi.fn() }));
vi.mock("agents", () => ({ getAgentByName: () => ({ registrarModelo: mock.guardar, ver: mock.ver }) }));
vi.mock("../src/agentes/especialista", () => ({ EspecialistaAgent: class {} }));
vi.mock("../src/agentes/orquestador", () => ({ OrquestadorAgent: class {} }));

it("lleva también encuentros e incertidumbres a la mesa y sirve el IFC de las mismas versiones con ambos GUID", async () => {
  const linea = (c: string, h: string, p: number[]) => ({
    c,
    h,
    t: "LINE",
    geo: { k: "l" as const, p: p as [number, number, number, number] },
  });
  const aparato = {
    h: "ap",
    c: "S-ARTEF",
    t: "LWPOLYLINE",
    geo: { k: "p" as const, cerrada: true, p: [1800, 1800, 2400, 1800, 2400, 2500, 1800, 2500] },
  };
  const fuentes: Record<string, PlanoExtraccion> = {
    a: plano,
    b: { ...plano, entidades: [linea("E-MURO", "e", [2100, 1100, 2100, 2900])] },
    c: {
      ...plano,
      entidades: [
        linea("S-AP-CAL", "cal", [1200, 1400, 3000, 1400]),
        linea("S-AP-FRIA", "fria", [1200, 1600, 3000, 1600]),
        aparato,
      ],
    },
    d: { ...plano, entidades: [linea("S-ALC", "alc", [1200, 2700, 3000, 2700]), aparato] },
  };
  const env = {
    DB: { prepare: () => ({ bind: () => ({ run: async () => {}, first: async () => ({ id: "test" }) }) }) },
    FILES: {
      fetch: async (url: string) =>
        Response.json(
          url.endsWith("/proyectos/demo")
            ? {
                nombre: "demo",
                documentos: Object.keys(fuentes).map((id) => ({
                  id,
                  tipo: "plano",
                  nombre: id,
                  ultima_version: { id, estado: "listo", archivo: id + ".dxf" },
                })),
              }
            : fuentes[url.split("/").at(-2)!],
        ),
    },
  } as unknown as Env;
  const query =
    "arquitectura=a&estructura=b&agua=c&alcantarillado=d&altura=3" +
    ["b", "c", "d"].map((v) => "&anclas." + v + "=0+0+2000+0+0+0+2000+0").join("");
  const pedir = (recurso: string, method = "GET") =>
    worker.fetch(new Request("https://test/api/agentes/" + recurso, { method }), env);
  expect((await pedir("revisiones/test/consultar-3d","POST")).status).toBe(401);
  const r = await pedir("proyectos/demo/revisiones-3d?" + query, "POST");
  expect(r.status).toBe(201);
  const rev = (await r.json()) as Revision;
  expect(rev.observaciones).toHaveLength(12);
  expect(rev.agentes.every(a=>a.estado==="esperando" && !a.llamadas)).toBe(true);
  expect(rev.observaciones.every(o=>!o.decision && !o.respuestas.length)).toBe(true);
  expect(mock.guardar).toHaveBeenCalledOnce();
  mock.ver.mockResolvedValue(rev);
  const ifc = await (await pedir("revisiones/" + rev.id + "/revision.ifc")).text();
  expect(ifc.match(/=IFCSANITARYTERMINAL\(/g)).toHaveLength(1);
  for (const o of rev.observaciones) {
    expect(o.categoria3d).toBe("Requieren verificación");
    expect(o.posicion).toHaveLength(3);
    expect(o.elementos).toHaveLength(2);
    for (const e of o.elementos!) expect(ifc).toContain(e.guid);
  }
  expect(rev.observaciones.map((o) => o.posicion![2]).sort()).toEqual(expect.arrayContaining([0.3, 0.4, 0.55]));
  expect(rev.observaciones.flatMap((o) => o.elementos!.map((e) => e.handle))).toContain("alc");
});
