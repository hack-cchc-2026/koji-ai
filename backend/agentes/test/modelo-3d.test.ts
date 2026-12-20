import { expect, it, vi } from "vitest";
import { plano } from "./fixtures";
import type { Env, PlanoExtraccion } from "../src/tipos";
import { entrepiso } from "../src/modelo-3d";
vi.mock("agents", () => ({ getAgentByName: vi.fn() }));
vi.mock("../src/agentes/especialista", () => ({ EspecialistaAgent: class {} }));
vi.mock("../src/agentes/orquestador", () => ({ OrquestadorAgent: class {} }));
import worker from "../src/index";

const parametros = "arquitectura=a&estructura=b&agua=c&alcantarillado=d";
const puntos = "0+0+2000+0+0+0+2000+0";
const manual = ["b", "c", "d"].map((v) => "&anclas." + v + "=" + puntos).join("");
const documento = (c: string, y: number): PlanoExtraccion => ({
  ...plano,
  entidades: [{ h: "h", t: "LINE", c, geo: { k: "l", p: [1200, y, 3000, y] } }],
});
async function descargar(query: string, recurso = "modelo-3d.ifc") {
  const planos: Record<string, PlanoExtraccion> = {
    a: plano,
    b: documento("Est-Vigas", 1100),
    c: documento("Agua fría", 1300),
    d: documento("ALCANTARILLADO", 1600),
  };
  const lecturas: string[] = [];
  const env = {
    FILES: {
      fetch: async (url: string) => {
        if (url.endsWith("/proyectos/demo"))
          return Response.json({
            nombre: "Proyecto",
            documentos: ["a", "b", "c", "d", "e", "f"].map((id) => ({
              nombre: id === "e" ? "Eléctrico" : "Plano " + id,
              tipo: "plano",
              ultima_version: { id, archivo: id + ".dwg", estado: id === "f" ? "pendiente" : "listo" },
            })),
          });
        const id = url.split("/").at(-2)!;
        lecturas.push(id);
        return Response.json(planos[id]);
      },
    },
  } as unknown as Env;
  const respuesta = await worker.fetch(
    new Request("https://test/api/agentes/proyectos/demo/" + recurso + "?" + query),
    env,
  );
  return { respuesta, lecturas, body: await respuesta.text() };
}

it("genera sólidos 3D con cuatro fuentes y no lee los demás planos", async () => {
  const { respuesta, lecturas, body } = await descargar(parametros + manual + "&altura=2.85");
  expect(respuesta.status).toBe(200);
  expect(lecturas).toEqual(["a", "b", "c", "d"]);
  expect(body.match(/=IFCGROUP\(/g)).toHaveLength(4);
  expect(body).toContain("=IFCWALL(");
  expect(body).toContain("=IFCBEAM(");
  expect(body.match(/=IFCPIPESEGMENT\(/g)).toHaveLength(2);
  expect(body).toContain("IFCLENGTHMEASURE(2.85)");
  expect(body).toContain("IFCCIRCLEPROFILEDEF");
  expect(body).not.toContain("IFCANNOTATION");
  expect(body.trim().endsWith("END-ISO-10303-21;")).toBe(true);
});
it("comparte GUID, versiones y puertos entre los sólidos de revisión y el IFC", async () => {
  const q = parametros + manual;
  const ifc = await descargar(q);
  const res = await descargar(q, "solidos-3d.json");
  expect(res.respuesta.headers.get("content-type")).toBe("application/json");
  const piezas = JSON.parse(res.body);
  expect(piezas.length).toBeGreaterThanOrEqual(4);
  for (const p of piezas) {
    expect(ifc.body).toContain(p.clase + "('" + p.guid + "'");
    expect(["a", "b", "c", "d"]).toContain(p.doc.id);
    if (p.clase === "IFCPIPESEGMENT") expect(p.puertos).toHaveLength(2);
  }
  const externa = await descargar(q.replace("agua=c", "agua=externo"), "solidos-3d.json");
  expect(externa.respuesta.status).toBe(422);
  expect(externa.lecturas).toEqual([]);
});
it.each(["c=e", "c=f", "c=a", "c=externo"])("rechaza versiones no aptas %s antes de leer geometrías", async (v) => {
  const { respuesta, lecturas } = await descargar(parametros.replace("agua=c", "agua=" + v.slice(2)));
  expect(respuesta.status).toBe(422);
  expect(lecturas).toEqual([]);
});
it("no entrega un modelo parcial si falta alineación", async () => {
  const { respuesta, body } = await descargar(parametros);
  expect(respuesta.status).toBe(422);
  expect(body).toContain("ajuste");
});
it("infiere el entrepiso, admite un valor manual y no toma cotas contradictorias", () => {
  const textos = ["2º PISO NPT +2,46", "3º PISO NPT +4.92"].map((texto) => ({ texto, x: 0, y: 0, capa: "Niveles" }));
  expect(entrepiso(textos).altura).toBe(2.46);
  expect(entrepiso(textos, 3).altura).toBe(3);
  expect(() => entrepiso(textos, 0)).toThrow();
  textos[1].texto = "3º PISO NPT +6.00";
  expect(entrepiso(textos).altura).toBe(2.6);
});

it("agrupa con las mismas versiones y conserva los GUID de sólidos", async () => {
  const q = parametros + manual;
  const r = await descargar(q, "patrones-3d.json");
  expect(r.respuesta.status).toBe(200);
  const { resumen, pares, elementos } = JSON.parse(r.body);
  const piezas = JSON.parse((await descargar(q, "solidos-3d.json")).body);
  const ids = piezas.map((p: { guid: string }) => p.guid);
  expect(elementos).toBe(ids.length);
  expect(resumen.pares).toBe(pares.length);
  for (const par of pares) {
    expect(ids).toContain(par.a);
    expect(ids).toContain(par.b);
  }
  const invalido = await descargar(q.replace("agua=c", "agua=externo"), "patrones-3d.json");
  expect(invalido.respuesta.status).toBe(422);
  expect(invalido.lecturas).toEqual([]);
});
