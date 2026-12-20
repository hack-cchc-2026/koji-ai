// Corre con `bun test`.
import { describe, expect, it } from "bun:test";
import type { PasoV2 } from "../src/api/agentes-tipos";
import { aplicables, cambios3d, formaDe, origenV2, duracionCorreccion, estadoCorreccion, inicioPaso, metrosPorUnidad, planEjemplo, TIEMPO } from "../src/lib/generar-v2";
import { REVISION_EJEMPLO } from "../src/lib/revision-ejemplo";

const todoDecidido = REVISION_EJEMPLO.observaciones.map((o) => ({ ...o, decision: o.decision ?? `d-${o.id}` }));

describe("generar v2: guion del ejemplo", () => {
  it("planifica lo decidido y, sin decisión, lo sugerido; cada paso dice de dónde viene", () => {
    const pasos = planEjemplo(REVISION_EJEMPLO.observaciones);
    expect(pasos.find((p) => p.id === "arq-2")?.origen).toBe("decision");
    expect(pasos.filter((p) => p.id !== "arq-2").every((p) => p.origen === "sugerencia")).toBe(true);
    expect(pasos.length).toBeGreaterThan(1);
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

describe("decisiones y, sin decisión, sugerencias", () => {
  const sinDecidir = REVISION_EJEMPLO.observaciones.map((o) => ({ ...o, decision: null }));
  const todoDecididoSinSug = todoDecidido.map((o) => ({ ...o, sugerencia: null }));

  it("el origen del plan: todo sugerido, todo decidido o mezclado (como el backend)", () => {
    expect(origenV2(sinDecidir)).toBe("sugerencias");
    expect(origenV2(todoDecididoSinSug)).toBe("decisiones");
    expect(origenV2(REVISION_EJEMPLO.observaciones)).toBe("mixto");
  });

  it("con 1 decidida entran también las sugeridas: no se pierden las demás", () => {
    const entran = aplicables(REVISION_EJEMPLO.observaciones);
    expect(entran.some((o) => o.decision)).toBe(true);
    expect(entran.some((o) => !o.decision && o.sugerencia?.decision)).toBe(true);
    expect(entran.every((o) => o.ubicacion?.x != null)).toBe(true);
  });

  it("el guion del ejemplo corre sin decidir nada", () => {
    expect(planEjemplo(sinDecidir).length).toBeGreaterThan(0);
  });
});

describe("forma de lo agregado", () => {
  it("deduce la forma igual que el backend (rótulos reales de producción)", () => {
    expect([
      formaDe("TABIQUES, PUERTAS, VANOS Y RECINTOS ETIQ", "A-TABIQUE"),
      formaDe("RECINTO HUMEDO + VENTILACION SANITARIA", "A-TABIQUE"),
      formaDe("PASADA AF POR E-MURO 6.50,7.50 c/sello", "AGUA-FRIA"),
      formaDe("TRAZADO AS/AG A WC, LAV, DUCHA Y LAVAD", "ALCANTARILLADO"),
      formaDe("CAMARA DE INSPECCION + TAPA RF", "S-ALC"),
      formaDe("ducto Ø110", "SAN-VENTILACION"),
      formaDe("cosa"),
    ]).toEqual(["tabique", "ducto", "pasada", "trazado", "camara", "ducto", "marca"]);
  });

  it("el 3D recibe la forma del plan o, en planes viejos, la deducida", () => {
    const paso = (forma?: "camara"): PasoV2 => ({ id: "s", x: 0, y: 0, severidad: "alta", accion: "", capa: "S-ALC", aplicado: true, motivo: null, porque: null,
      dibujo: { k: "agregar", x: 1, y: 0, rotulo: "PASADA AF c/sello", ...(forma ? { forma } : {}) } });
    expect(cambios3d([paso("camara")], 1, 1)[0].forma).toBe("camara");
    expect(cambios3d([paso()], 1, 1)[0].forma).toBe("pasada");
  });
});
