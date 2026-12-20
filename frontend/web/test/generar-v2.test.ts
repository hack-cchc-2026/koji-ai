// Corre con `bun test`.
import { describe, expect, it } from "bun:test";
import { aplicables, cambios3d, origenV2, duracionCorreccion, estadoCorreccion, inicioPaso, metrosPorUnidad, planEjemplo, TIEMPO } from "../src/lib/generar-v2";
import { REVISION_EJEMPLO } from "../src/lib/revision-ejemplo";

const todoDecidido = REVISION_EJEMPLO.observaciones.map((o) => ({ ...o, decision: o.decision ?? `d-${o.id}` }));

describe("generar v2: guion del ejemplo", () => {
  it("solo planifica lo decidido", () => {
    expect(planEjemplo(REVISION_EJEMPLO.observaciones).map((p) => p.id)).toEqual(["arq-2"]);
  });

  it("sigue el orden del planificador, con el calefón rechazado y el enchufe movido", () => {
    const p = planEjemplo(todoDecidido);
    expect(p.map((x) => x.id)).toEqual(["arq-1", "san-1", "ele-1", "arq-2", "ele-2"]);
    expect(p.find((x) => x.id === "arq-2")).toMatchObject({ aplicado: false, dibujo: { k: "nube" } });
    expect(p.find((x) => x.id === "ele-1")?.dibujo).toMatchObject({ k: "mover", x0: 6.6, y0: 3.05, y: 2.05 });
  });

  it("cada paso cae en el pin de su observación", () => {
    for (const p of planEjemplo(todoDecidido)) {
      const o = REVISION_EJEMPLO.observaciones.find((x) => x.id === p.id)!;
      expect([p.x, p.y]).toEqual([o.ubicacion!.x!, o.ubicacion!.y!]);
    }
  });
});

describe("generar v2: línea de tiempo", () => {
  it("primero piensa, después cada cambio se aplica cuando llega la cámara", () => {
    expect(estadoCorreccion(0, 3)).toEqual({ pensando: true, actual: null, hechos: 0 });
    expect(estadoCorreccion(inicioPaso(0), 3)).toEqual({ pensando: false, actual: 0, hechos: 0 });
    expect(estadoCorreccion(inicioPaso(0) + TIEMPO.camara, 3)).toEqual({ pensando: false, actual: 0, hechos: 1 });
    expect(estadoCorreccion(inicioPaso(2) + TIEMPO.camara + 0.01, 3)).toEqual({ pensando: false, actual: 2, hechos: 3 });
    expect(estadoCorreccion(duracionCorreccion(3), 3)).toEqual({ pensando: false, actual: null, hechos: 3 });
    expect(estadoCorreccion(999, 0)).toEqual({ pensando: false, actual: null, hechos: 0 });
  });
});

describe("cambios en 3D", () => {
  const pasos = planEjemplo(todoDecidido);

  it("no dibuja nada antes del primer paso y suma uno por paso hecho", () => {
    expect(cambios3d(pasos, 0, 1)).toEqual([]);
    expect(cambios3d(pasos, 2, 1).map((c) => c.id)).toEqual(pasos.slice(0, 2).map((p) => p.id));
  });

  it("pasa a metros relativos al pin: mover conserva la posición anterior", () => {
    const ele = pasos.findIndex((p) => p.id === "ele-1");
    const mover = cambios3d(pasos, ele + 1, 1)[ele];
    expect(mover).toMatchObject({ k: "mover", dx0: 0, dy0: 0, dx: 0, dy: -1 });
    // El mismo paso en un plano en milímetros: 1000 unidades son 1 m.
    const mm = cambios3d([{ ...pasos[ele], x: 6600, y: 3050, dibujo: { k: "mover", x0: 6600, y0: 3050, x: 6600, y: 2050, rotulo: "1 m" } }], 1, 0.001)[0];
    expect(mm).toMatchObject({ dx: 0, dy: -1 });
  });

  it("lo rechazado entra como nube", () => {
    const rechazados = cambios3d(pasos, pasos.length, 1).filter((c, i) => !pasos[i].aplicado);
    expect(rechazados.length).toBeGreaterThan(0);
    expect(rechazados.every((c) => c.k === "nube" && c.rotulo === "para el proyectista")).toBe(true);
  });

  it("lee las unidades como el backend al generar el IFC", () => {
    expect(metrosPorUnidad("mm")).toBe(0.001);
    expect(metrosPorUnidad(" M ")).toBe(1);
    expect(metrosPorUnidad("pies")).toBe(0.3048);
    expect(metrosPorUnidad(undefined)).toBe(1);
  });
});

describe("modo demo: sin decisiones usa las sugerencias", () => {
  const sinDecidir = REVISION_EJEMPLO.observaciones.map((o) => ({ ...o, decision: null }));

  it("sin ninguna decisión aplica lo sugerido; con una, solo lo decidido", () => {
    expect(origenV2(sinDecidir)).toBe("sugerencias");
    expect(aplicables(sinDecidir).every((o) => o.sugerencia?.decision)).toBe(true);
    expect(origenV2(REVISION_EJEMPLO.observaciones)).toBe("decisiones");
    expect(aplicables(REVISION_EJEMPLO.observaciones).every((o) => o.decision)).toBe(true);
  });

  it("el guion del ejemplo corre sin decidir nada", () => {
    expect(planEjemplo(sinDecidir).length).toBeGreaterThan(0);
  });
});
