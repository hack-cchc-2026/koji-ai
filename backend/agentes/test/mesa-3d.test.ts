import { expect, it, vi } from "vitest";
import { plano } from "./fixtures";
import type { Env, PlanoExtraccion, Revision } from "../src/tipos";
import { revisarCAD } from "../src/relectura-cad";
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
      textos: [
        ...plano.textos,
        ...[1200, 3000].map((x) => ({ x, y: 1400, capa: "texto", texto: "Cota de eje (NPT) = -35 cm" })),
      ],
      entidades: [
        linea("S-AP-CAL", "cal", [1200, 1400, 3000, 1400]),
        linea("S-AP-FRIA", "fria", [1200, 1600, 3000, 1600]),
        aparato,
      ],
    },
    d: { ...plano, entidades: [linea("S-ALC", "alc", [1200, 2700, 3000, 2700]), aparato] },
  };
  const env = {
    DB: {
      prepare: () => ({
        bind: () => ({
          run: async () => {},
          all: async () => ({
            results: [
              {
                id: "conservar",
                decision: "Conservar",
                motivo: "Prueba local",
                decidido_en: "2026-12-20",
                disciplinas: "[]",
                propuestas: "[]",
                handles: "[]",
              },
            ],
          }),
          first: async () => ({ id: "test" }),
        }),
      }),
    },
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
  expect((await pedir("revisiones/test/consultar-3d", "POST")).status).toBe(401);
  const r = await pedir("proyectos/demo/revisiones-3d?" + query, "POST");
  expect(r.status).toBe(201);
  const rev = (await r.json()) as Revision;
  // El desagüe bajo el muro solo coincide en planta.
  expect(rev.observaciones).toHaveLength(11);
  expect(rev.observaciones.some(o=>o.detalle.includes("corroboró internamente"))).toBe(true);
  expect(rev.observaciones.every(o=>!o.controlCAD && !o.detalle.includes("Solo proyección"))).toBe(true);
  expect(rev.agentes.every((a) => a.estado === "esperando" && !a.llamadas)).toBe(true);
  expect(rev.observaciones.every((o) => !o.decision && !o.respuestas.length)).toBe(true);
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
  const caso = rev.observaciones.find((o) => o.elementos?.some((e) => e.handle === "cal"))!;
  const otro = rev.observaciones.find((o) => !o.elementos?.some((e) => e.handle === "cal"))!;
  otro.decision = "conservar";
  const controles = async () =>
    rev.modelo3d!.docs.map((d) => ({
      ...d,
      datos: {
        total: 0,
        grupos: [],
        advertencias: [],
        por_nivel: { grave: 0, medio: 0, agudo: 0 },
        revisados: { cuerpos: 0, fierros: 0, tuberias: 0 },
      },
    }));
  const leer = async (id: string) => fuentes[id];
  const parcial = await revisarCAD(rev, caso.id, leer, async () => []);
  expect(parcial.modelo3d).toEqual(rev.modelo3d);
  const corregida = await revisarCAD(rev, caso.id, leer, controles);
  expect(corregida.auditoriaCAD?.[0].cambios?.[0].despues).toEqual([-0.35, -0.35]);
  expect(corregida.observaciones.find((o) => o.id === otro.id)?.decision).toBe("conservar");
  expect(corregida.observaciones.some((o) => o.id === caso.id)).toBe(false);
  expect(corregida.observaciones.length).toBeLessThan(rev.observaciones.length);
  expect(corregida.auditoriaCAD?.[0].retirados?.some((x) => x.id === caso.id)).toBe(true);
  expect(corregida.mensajes.some((m) => m.ref === caso.id)).toBe(false);
  expect(corregida.mensajes.filter((m) => m.tipo === "resumen").map((m) => m.texto)).toEqual([corregida.resumen]);
  const duplicada = { ...fuentes.c, textos: [...fuentes.c.textos, fuentes.c.textos.at(-1)!] };
  const ambigua = await revisarCAD(rev, caso.id, async (vid) => (vid === "c" ? duplicada : leer(vid)), controles);
  expect(ambigua.modelo3d).toEqual(rev.modelo3d);
  const decidida = structuredClone(rev);
  decidida.observaciones.find((o) => o.id === caso.id)!.decision = "protegida";
  await expect(revisarCAD(decidida, caso.id, leer, controles)).rejects.toThrow("abierto");
  const desnivel = {
    ...fuentes.c,
    textos: fuentes.c.textos.map((t) => (t.x === 3000 && t.y === 1400 ? { ...t, texto: "Cota eje NPT: -30 cm" } : t)),
  };
  const inclinada = await revisarCAD(rev, caso.id, async (vid) => (vid === "c" ? desnivel : leer(vid)), controles);
  expect(inclinada.auditoriaCAD?.[0].cambios?.[0].despues).toEqual([-0.35, -0.3]);
  mock.ver.mockResolvedValue(corregida);
  const salida = await (await pedir("revisiones/" + rev.id + "/revision.ifc")).text();
  const cambio = corregida.auditoriaCAD![0].cambios![0];
  expect(salida).toContain(cambio.nuevo);
  expect(salida).not.toContain(cambio.guid);
  expect(fuentes.c.textos.at(-1)?.texto).toContain("(NPT)");
  const sinCambio = await revisarCAD(
    rev,
    caso.id,
    async (id) => (id === "c" ? { ...fuentes.c, textos: fuentes.c.textos.slice(0, -1) } : fuentes[id]),
    controles,
  );
  expect(sinCambio.modelo3d).toEqual(rev.modelo3d);
  expect(sinCambio.observaciones).toEqual(rev.observaciones);
  expect(rev.observaciones.flatMap((o) => o.elementos!.map((e) => e.handle))).not.toContain("alc");
});
