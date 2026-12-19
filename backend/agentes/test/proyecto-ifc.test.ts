import { expect, it, vi } from "vitest";
import { plano, revision } from "./fixtures";
import { generarIfc } from "../src/ifc";
import type { Env, PlanoExtraccion } from "../src/tipos";
vi.mock("agents", () => ({ getAgentByName: vi.fn() }));
vi.mock("../src/agentes/especialista", () => ({ EspecialistaAgent: class {} }));
vi.mock("../src/agentes/orquestador", () => ({ OrquestadorAgent: class {} }));
import worker from "../src/index";

const puntos = [1000, 1000, 4000, 1000, 1000, 1000, 4000, 1000];
const secundaria: PlanoExtraccion = {
  ...plano,
  entidades: [{ h: "t1", c: "Tuberías", t: "LINE", geo: { k: "l", p: [1000, 1000, 4000, 1000] } }],
};
it("exige los dos planos de la revisión y conserva los handles de ambos", () => {
  const r = { ...revision([]), version_ids: ["a", "b"], archivos: ["A", "B"], puntos };
  expect(() => generarIfc(r, plano, "Demo")).toThrow(/segundo/);
  const ifc = generarIfc(r, plano, "Demo", secundaria);
  expect(ifc.match(/=IFCGROUP\(/g)).toHaveLength(2);
  expect(ifc).toContain("IFCTEXT('t1')");
});
const demo = Array.from({ length: 6 }, (_, i) => ({
  id: "v" + i,
  nombre: "Plano" + i + ".dwg",
  x: i ? secundaria : plano,
}));
async function descargar(query: string, docs = demo, pendiente = false) {
  const env = {
    FILES: {
      fetch: async (url: string) => {
        if (url.endsWith("/proyectos/demo"))
          return Response.json({
            nombre: "Demo",
            documentos: docs.map((d, i) => ({
              tipo: "plano",
              nombre: d.nombre,
              ultima_version: { id: d.id, archivo: d.nombre, estado: i === 4 && pendiente ? "error" : "listo" },
            })),
          });
        const d = docs.find((d) => url.endsWith("/" + d.id + "/extraccion"));
        if (!d) throw Error(url);
        return Response.json(d.x);
      },
    },
  } as unknown as Env;
  return worker.fetch(new Request("https://test/api/agentes/proyectos/demo/proyecto.ifc?" + query), env);
}
it("genera seis grupos sin revisión y ajusta solo la referencia indicada", async () => {
  const res = await descargar("principal=v0&anclas.v1=" + puntos.join("+"));
  expect(res.status).toBe(200);
  const s = await res.text();
  expect(s.match(/=IFCGROUP\(/g)).toHaveLength(6);
  expect(s).toContain("Plantas alineadas / Plano1");
  expect(s).not.toContain("Plantas alineadas / Plano2");
  expect(s).not.toContain("Koji_Observacion");
  expect(s.trim().endsWith("END-ISO-10303-21;")).toBe(true);
});
it("rechaza versiones ajenas, puntos degenerados y expedientes incompletos", async () => {
  expect((await descargar("principal=otra")).status).toBe(400);
  expect((await descargar("principal=v0&anclas.v1=0+0+0+0+1+2+3+4")).status).toBe(400);
  expect((await descargar("principal=v0", demo, true)).status).toBe(422);
});

it("alinea seis plantas con otros nombres, orígenes y escalas, y requiere puntos para un giro", async () => {
  const escalas = [1, 10, 0.1, 100, 0.01, 1000];
  const docs = escalas.map((factor, i) => {
    const entidades: PlanoExtraccion["entidades"] = Array.from({ length: 9 }, (_, j) => {
      const x = j * 750, y = j * j * 100;
      return {
        h: i + "-" + j, c: "A-WALL", t: "LINE",
        geo: { k: "l", p: [x, y, x + 1230 + j * 100, y + j * 10].map(
          (v, n) => v / factor + i * (n % 2 ? -70 : 50),
        ) as [number, number, number, number] },
      };
    });
    return { id: "b" + i, nombre: "Sector-" + i + ".dxf", x: { ...plano, entidades } };
  });
  const s = await (await descargar("principal=b0", docs)).text();
  for (const d of docs) expect(s).toContain("Plantas alineadas / " + d.nombre);
  const segmento = "((140.,0.,0.),(141.23,0.,0.))";
  expect(s.split(segmento).length - 1).toBe(6);
  for (const e of docs[5].x.entidades) {
    if (e.geo?.k !== "l") continue;
    const [x, y, u, v] = e.geo.p;
    e.geo.p = [-y, x, -v, u];
  }
  const giro = await (await descargar("principal=b0", docs)).text();
  expect(giro).not.toContain("Plantas alineadas / Sector-5.dxf");
  const ajuste = await (await descargar("principal=b0&anclas.b5=0+0+1000+0+350+250+350+251", docs)).text();
  expect(ajuste.split(segmento).length - 1).toBe(6);
});
