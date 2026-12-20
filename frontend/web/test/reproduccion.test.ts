// Reproducción de una revisión de agentes (src/components/agentes/reproduccion.ts), con la
// revisión de ejemplo. Corre con `bun test`.

import { describe, expect, it } from "bun:test";

import type { Mensaje, Revision } from "../src/api/agentes-tipos";
import type { PlanoExtraccion } from "../src/api/archivos-tipos";
import { capasDeRol, centroDisciplina } from "../src/components/agentes/disciplinas";
import { activos, armarLinea, DUR_MAX, DUR_MIN, estado, hastaAhora, HUECO_MAX, llegada, posicion, ubicar, ubicarObs } from "../src/components/agentes/reproduccion";
import { PLANO_EJEMPLO, REVISION_EJEMPLO } from "../src/lib/revision-ejemplo";

const linea = armarLinea(REVISION_EJEMPLO);

describe("línea de tiempo", () => {
  it("un paso por mensaje, en orden", () => {
    expect(linea.pasos.map((p) => p.m.n)).toEqual(REVISION_EJEMPLO.mensajes.map((m) => m.n));
    for (let i = 1; i < linea.pasos.length; i++) expect(linea.pasos[i].t).toBeGreaterThan(linea.pasos[i - 1].t);
  });

  it("marca las rondas y la consolidación", () => {
    expect(linea.rondas.map((r) => r.nombre)).toEqual(["Ronda 1", "Ronda 2", "Consolidación"]);
  });

  it("enlaza respuestas con su observación y su postura", () => {
    const r = linea.pasos.find((p) => p.m.n === 9)!;
    expect(r.obs?.id).toBe("arq-2");
    expect(r.postura).toBe("interferencia");
  });
});

describe("ubicación y cursores", () => {
  it("usa las coordenadas y, si no hay, el centro del recinto", () => {
    const o = REVISION_EJEMPLO.observaciones[0];
    expect(ubicar(o, PLANO_EJEMPLO)).toEqual([2.3, 3.65]);
    const soloRecinto = { ...o, ubicacion: { recinto: "Cocina", x: null, y: null } };
    expect(ubicar(soloRecinto, PLANO_EJEMPLO)).toEqual([6.2, 5.5]);
    expect(ubicar({ ...o, ubicacion: null }, PLANO_EJEMPLO)).toEqual([2.5, 4.8]); // el texto nombra el estar-comedor
    expect(ubicar({ ...o, ubicacion: null, titulo: "Altura de cielo", detalle: "Bajo el mínimo." }, PLANO_EJEMPLO)).toBeNull();
  });

  it("el cursor aparece con su primera tarea, en el centro de su disciplina, y llega a tiempo", () => {
    const tarea = linea.pasos[0]; // "Ronda 1" a todos
    expect(posicion("arquitecto", tarea.t - 0.01, linea, PLANO_EJEMPLO)).toBeNull();
    expect(posicion("arquitecto", tarea.t, linea, PLANO_EJEMPLO)).toEqual(centroDisciplina(PLANO_EJEMPLO, "arquitecto"));
    const primero = linea.pasos.find((p) => p.m.de === "arquitecto")!;
    expect(posicion("arquitecto", primero.t, linea, PLANO_EJEMPLO)).toEqual([2.3, 3.65]);
  });
});

describe("respuestas sobre el plano", () => {
  it("quien responde se queda donde estaba", () => {
    const r = linea.pasos.find((p) => p.m.n === 12)!; // eléctrico responde por la logia
    expect(posicion("electrico", r.t, linea, PLANO_EJEMPLO)).toEqual([8.3, 2.25]);
  });

  it("un agente que solo responde entra al lado de lo que responde", () => {
    const r = linea.pasos.find((p) => p.m.n === 9)!; // gas, por la logia (8; 6,45)
    const [x, y] = posicion("gas", r.t, linea, PLANO_EJEMPLO)!;
    expect(x).toBeGreaterThan(8);
    expect(y).toBeLessThan(6.45);
  });
});

describe("estados", () => {
  it("gas espera la ronda 1 y trabaja en la ronda 2", () => {
    expect(estado("gas", 10, linea, REVISION_EJEMPLO)).toBe("esperando");
    const r2 = linea.rondas[1].t;
    expect(estado("gas", r2 + 0.5, linea, REVISION_EJEMPLO)).toBe("trabajando");
  });

  it("al final manda el estado real", () => {
    expect(estado("electrico", linea.dur, linea, REVISION_EJEMPLO)).toBe("entregó");
    expect(estado("orquestador", linea.dur, linea, REVISION_EJEMPLO)).toBe("terminó");
  });
});

describe("hastaAhora (el informe que se llena con la reproducción)", () => {
  const linea = armarLinea(REVISION_EJEMPLO);
  it("al inicio no hay nada", () => {
    const h = hastaAhora(REVISION_EJEMPLO, linea, 0);
    expect(h.obs).toHaveLength(0);
    expect(h.respuestas).toHaveLength(0);
    expect(h.fin).toBe(false);
  });
  it("al final están todas, graves primero", () => {
    const h = hastaAhora(REVISION_EJEMPLO, linea, linea.dur);
    expect(h.obs).toHaveLength(REVISION_EJEMPLO.observaciones.length);
    expect(h.fin).toBe(true);
    const orden = h.obs.map((o) => o.severidad);
    expect(orden).toEqual([...orden].sort((a, b) => ({ alta: 0, media: 1, baja: 2 })[a] - ({ alta: 0, media: 1, baja: 2 })[b]));
    expect(h.cuenta.alta + h.cuenta.media + h.cuenta.baja).toBe(h.obs.length);
  });
  it("las respuestas llegan después que su observación", () => {
    const primera = linea.pasos.find((p) => p.m.tipo === "respuesta")!;
    expect(hastaAhora(REVISION_EJEMPLO, linea, primera.t - 0.01).respuestas.length).toBeLessThan(
      hastaAhora(REVISION_EJEMPLO, linea, primera.t).respuestas.length,
    );
  });
});

// ---- Tiempo comprimido ----

/** Una revisión sintética: n mensajes repartidos en `minutos` reales, con huecos dispares. */
function revisionLarga(n: number, minutos: number): Revision {
  const inicio = Date.UTC(2026, 11, 19, 15, 0, 0);
  // Huecos de 1 s a varios minutos, deterministas.
  const crudos = Array.from({ length: n }, (_, i) => 1 + ((i * 7919) % 97) ** 2 / 10);
  const escala = (minutos * 60_000) / crudos.reduce((a, b) => a + b, 0);
  let ms = inicio;
  const roles = ["electrico", "sanitario", "gas", "arquitecto"] as const;
  const mensajes: Mensaje[] = crudos.map((g, i) => {
    ms += g * escala;
    const ronda = i === 0 ? "Ronda 1: revisen." : i === Math.floor(n / 2) ? "Ronda 2: respondan." : null;
    return {
      n: i + 1, t: new Date(ms).toISOString(), de: ronda ? "orquestador" : roles[i % 4], para: ronda ? "todos" : ["orquestador"],
      tipo: ronda ? "nota" : "nota", texto: ronda ?? `Consulta ${i}`, ref: null,
    };
  });
  return { ...REVISION_EJEMPLO, id: "larga", mensajes, observaciones: [] };
}

describe("tiempo comprimido", () => {
  const casos: [string, Revision][] = [
    ["ejemplo (14 mensajes, 4 min)", REVISION_EJEMPLO],
    ["254 mensajes en 20 min (rev-0fa8ce41)", revisionLarga(254, 20)],
    ["600 mensajes en 3 h", revisionLarga(600, 180)],
    ["40 mensajes en 1 min", revisionLarga(40, 1)],
  ];
  for (const [nombre, rev] of casos) {
    it(`${nombre}: dura entre ${DUR_MIN} y ${DUR_MAX} s a 1×, en orden`, () => {
      const l = armarLinea(rev);
      expect(l.dur).toBeGreaterThanOrEqual(DUR_MIN - 1e-9);
      expect(l.dur).toBeLessThanOrEqual(DUR_MAX + 1e-9);
      expect(l.pasos).toHaveLength(rev.mensajes.length);
      for (let i = 1; i < l.pasos.length; i++) expect(l.pasos[i].t).toBeGreaterThan(l.pasos[i - 1].t);
      expect(l.pasos.at(-1)!.t).toBeLessThan(l.dur);
    });
  }

  it("con muchos mensajes, ningún hueco pasa de HUECO_MAX", () => {
    const l = armarLinea(revisionLarga(254, 20));
    const huecos = l.pasos.slice(1).map((p, i) => p.t - l.pasos[i].t);
    expect(Math.max(...huecos)).toBeLessThanOrEqual(HUECO_MAX + 1e-9);
    // y una espera real larga pesa más que una corta
    expect(Math.max(...huecos)).toBeGreaterThan(Math.min(...huecos) * 2);
  });

  it("la duración real no importa: la misma revisión en 20 min o en 2 h dura lo mismo", () => {
    expect(armarLinea(revisionLarga(254, 20)).dur).toBeCloseTo(armarLinea(revisionLarga(254, 120)).dur, 6);
  });

  it("a 4× se ve en menos de 25 s", () => {
    expect(armarLinea(revisionLarga(254, 20)).dur / 4).toBeLessThan(25);
  });

  it("marca la ronda 2 entre el último mensaje de la 1 y el primero de la 2", () => {
    const l = armarLinea(revisionLarga(254, 20));
    const r2 = l.rondas.find((r) => r.nombre === "Ronda 2")!;
    const i = l.pasos.findIndex((p) => p.ronda === 2);
    expect(r2.t).toBeGreaterThan(l.pasos[i - 1].t);
    expect(r2.t).toBeLessThan(l.pasos[i].t);
  });

  it("saltar a un mensaje cae después de él y antes del siguiente", () => {
    const l = armarLinea(revisionLarga(254, 20));
    for (let i = 0; i < l.pasos.length - 1; i++) {
      expect(llegada(l, i)).toBeGreaterThan(l.pasos[i].t);
      expect(llegada(l, i)).toBeLessThan(l.pasos[i + 1].t);
    }
  });

  it("sin mensajes no hay nada que reproducir", () => {
    expect(armarLinea({ ...REVISION_EJEMPLO, mensajes: [] }).dur).toBe(1);
  });
});

// ---- El plano con datos reales ----

describe("disciplinas en el plano", () => {
  const plano = (capas: string[], ia?: PlanoExtraccion["ia"]): PlanoExtraccion => ({
    ...PLANO_EJEMPLO,
    capas: capas.map((nombre) => ({ nombre, entidades: 1, color: 7, apagada: false })),
    entidades: capas.flatMap((c, i) => [
      { h: `${i}a`, t: "LINE", c, g: "", b: [i * 10, 0, i * 10 + 2, 2] },
      { h: `${i}b`, t: "LINE", c, g: "", b: [i * 10, 4, i * 10 + 2, 6] },
    ]),
    ia,
  });

  it("clasifica las capas por nombre, como el backend", () => {
    const ex = plano(["A-MURO-HA", "S-AP-FRIA", "EL-ALUMB", "G-GAS", "0"]);
    expect([...capasDeRol(ex, "electrico")]).toEqual(["EL-ALUMB"]);
    expect([...capasDeRol(ex, "sanitario")]).toEqual(["S-AP-FRIA"]);
    expect([...capasDeRol(ex, "gas")]).toEqual(["G-GAS"]);
    expect([...capasDeRol(ex, "arquitecto")]).toEqual(["A-MURO-HA"]);
  });

  it("si hay lectura con IA, manda la IA", () => {
    const ex = plano(["X1", "X2"], { modelo: "m", resumen: "", capas: [{ capa: "X2", disciplina: "electrico", descripcion: "" }], recintos: [], alertas: [] });
    expect([...capasDeRol(ex, "electrico")]).toEqual(["X2"]);
    expect(centroDisciplina(ex, "electrico")).toEqual([11, 3]);
    expect(centroDisciplina(ex, "gas")).toBeNull();
  });

  it("activos: quien trabaja en su ronda; al final, nadie", () => {
    const r2 = linea.rondas[1].t;
    expect(activos(["gas"], r2 + 0.5, linea, REVISION_EJEMPLO)).toEqual(["gas"]);
    expect(activos(["electrico", "sanitario", "gas", "arquitecto"], linea.dur, linea, REVISION_EJEMPLO)).toEqual([]);
  });
});

describe("observaciones sin coordenadas", () => {
  const base = REVISION_EJEMPLO.observaciones[0];

  it("con coordenadas: exacta", () => {
    expect(ubicarObs(base, PLANO_EJEMPLO)).toMatchObject({ x: 2.3, y: 3.65, aprox: false });
  });

  it("si nombra un recinto que existe, va a su centro, aproximada", () => {
    const o = { ...base, ubicacion: null, titulo: "Cañería sin registro", detalle: "La descarga de la cocina no tiene cámara de inspección." };
    expect(ubicarObs(o, PLANO_EJEMPLO)).toEqual({ x: 6.2, y: 5.5, aprox: true, recinto: "Cocina" });
  });

  it("si no hay nada ubicable, no va al plano", () => {
    const o = { ...base, ubicacion: null, titulo: "Falta el cuadro de cargas", detalle: "No se adjunta el cuadro de cargas del tablero." };
    expect(ubicarObs(o, PLANO_EJEMPLO)).toBeNull();
    expect(ubicar(o, PLANO_EJEMPLO)).toBeNull();
  });

  it("un recinto repetido en lugares distintos no se adivina", () => {
    const ex: PlanoExtraccion = {
      ...PLANO_EJEMPLO,
      recintos: [
        { capa: "A", area: 4, perimetro: 8, vertices: 4, centro: [1, 1], etiqueta: "Baño 1" },
        { capa: "A", area: 4, perimetro: 8, vertices: 4, centro: [9, 9], etiqueta: "Baño 1" },
      ],
    };
    const o = { ...base, ubicacion: null, titulo: "Ventilación del baño 1", detalle: "" };
    expect(ubicarObs(o, ex)).toBeNull();
  });

  it("sin coordenadas ni recinto el cursor del especialista igual muestra su trabajo, sin moverse sin datos", () => {
    const rev: Revision = { ...REVISION_EJEMPLO, observaciones: REVISION_EJEMPLO.observaciones.map((o) => ({ ...o, ubicacion: null, titulo: "x", detalle: "y" })) };
    const l = armarLinea(rev);
    const c = centroDisciplina(PLANO_EJEMPLO, "electrico");
    expect(c).not.toBeNull();
    for (const p of l.pasos) if (p.t >= l.pasos[0].t) expect(posicion("electrico", p.t, l, PLANO_EJEMPLO)).toEqual(c);
  });
});
