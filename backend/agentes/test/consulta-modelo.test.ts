import { expect, it, vi } from "vitest";
import { OrquestadorAgent } from "../src/agentes/orquestador";
import { EspecialistaAgent } from "../src/agentes/especialista";
import { revisionGeometrica } from "../src/mesa-3d";
import type { Resultado } from "../../../frontend/web/src/lib/clasificar-3d";
vi.mock("../src/relectura-cad", () => ({ revisarCAD: (...args: unknown[]) => mock.revisar(...args) }));
const mock = vi.hoisted(() => ({ revisar: vi.fn(), especialista: vi.fn(), llm: vi.fn() }));
vi.mock("agents", () => ({ Agent: class {}, getAgentByName: () => ({ contrastarModelo: mock.especialista }) }));
vi.mock("../src/contextos", () => ({ leerContexto: async () => ({ markdown: "Contexto del proyecto" }) }));
vi.mock("../src/expediente", () => ({ normasParaRol: async () => ({ md: "Normas del proyecto" }) }));
vi.mock("../src/llm", () => ({ pedirJson: mock.llm }));
function mesa() {
  const doc = { id: "d", rol: "arquitectura" as const, nombre: "plano" };
  const a = { doc, h: "m", nivel: 0, capa: "muro", clase: "IFCWALL", criterio: "Eje de muro", guid: "m" };
  const pares = Array.from(
    { length: 350 },
    (_, i) =>
      ({
        a,
        b: { ...a, guid: "b" + i },
        estado: "Falso positivo probable",
        regla: "encuentro en T",
        mm: 30,
        posicion: [1, i, 3],
        motivo: "Verificar",
      }) as Resultado,
  );
  const state = revisionGeometrica("p", "u", { docs: [doc], anclas: {} }, undefined, pares);
  const orq = Object.assign(Object.create(OrquestadorAgent.prototype), {
    state,
    decisiones: async () => [],
    setState(x: typeof state) {
      this.state = x;
    },
    env: { DB: { prepare: () => ({ bind: () => ({ run: async () => {} }) }) } },
  });
  const esp = Object.assign(Object.create(EspecialistaAgent.prototype), {
    env: {},
    keepAliveWhile: (f: () => unknown) => f(),
  });
  mock.especialista.mockImplementation(esp.contrastarModelo.bind(esp));
  return orq as OrquestadorAgent;
}
it("mantiene todo el inventario y consulta únicamente el caso seleccionado sin decidir", async () => {
  const orq = mesa();
  mock.llm.mockReset().mockImplementation(async (_, op, uso) => {
    uso.tokens = 50;
    uso.llamadas = 1;
    return op.esquema.parse({ postura: "objeta", texto: "Solicitar detalle de la junta" });
  });
  const r = await orq.consultarModelo("bim-321");
  if (typeof r === "string") throw Error(r);
  expect(r.observaciones).toHaveLength(350);
  expect(r.mensajes.filter((m) => m.tipo === "observacion")).toHaveLength(350);
  expect(r.tokens).toBe(100);
  expect(r.observaciones[320].respuestas.map((x) => x.rol)).toEqual(["arquitecto", "sanitario"]);
  expect(mock.llm.mock.calls[1][1].usuario).toContain("Solicitar detalle de la junta");
  expect(mock.llm.mock.calls[1][1].usuario).not.toContain("bim-320");
  expect(r.observaciones.every((o) => !o.decision && !o.sugerencia)).toBe(true);
  await orq.consultarModelo("bim-321");
  expect(mock.llm).toHaveBeenCalledTimes(2);
});
it("preserva la opinión disponible y permite reintentar solo la faltante", async () => {
  const orq = mesa();
  mock.llm
    .mockReset()
    .mockRejectedValueOnce(Error("sin respuesta"))
    .mockResolvedValue({ texto: "Comprobar la cota", postura: "objeta" });
  await orq.consultarModelo("bim-1");
  const r = await orq.consultarModelo("bim-1");
  if (typeof r === "string") throw Error(r);
  expect(r.observaciones[0].respuestas).toHaveLength(2);
  expect(mock.llm).toHaveBeenCalledTimes(3);
  await orq.marcarDecision("bim-2", "id", "acuerdo");
  expect(typeof (await orq.consultarModelo("bim-2"))).toBe("string");
  expect(mock.llm).toHaveBeenCalledTimes(3);
});

it("una solicitud activa al coordinador y sanitaria recibe su evidencia sin historial", async () => {
  const orq = mesa();
  mock.revisar.mockImplementation(async (s) => ({
    ...s,
    auditoriaCAD: [{ hallazgo: "bim-1", informe: "Trazado sin conexión acreditada." }],
  }));
  mock.llm
    .mockReset()
    .mockResolvedValueOnce({ postura: "objeta", texto: "Verificar V1 y V2 del plano.", revisarCAD: true })
    .mockResolvedValueOnce({ postura: "objeta", texto: "Pedir cota de eje." });
  const rev = await orq.consultarModelo("bim-1");
  if (typeof rev === "string") throw Error(rev);
  expect(mock.revisar).toHaveBeenCalledOnce();
  expect(rev.observaciones[0].respuestas[0].texto).not.toMatch(/V[12]/);
  expect(mock.llm.mock.calls[1][1].usuario).toContain("Trazado sin conexión acreditada");
  await orq.consultarModelo("bim-2", true);
  expect(mock.llm).toHaveBeenCalledTimes(2);
});
