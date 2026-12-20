// Colocación de rótulos sobre el plano (src/components/agentes/colocar-rotulos.ts). Corre con `bun test`.

import { describe, expect, it } from "bun:test";

import { anclas, BAJA_PIN, chocan, colocar, type Pieza } from "../src/components/agentes/colocar-rotulos";

const rotulo = (id: string, cruz: [number, number], prioridad = 1, variantes = [{ w: 80, h: 26 }, { w: 50, h: 26 }]): Pieza =>
  ({ id, tipo: "rotulo", cruz, prioridad, variantes });
const libre = { x: 0, y: 0, w: 1000, h: 800 };

describe("colocar", () => {
  it("sin estorbos, el rótulo va abajo a la derecha de su cruz y sin línea guía", () => {
    const r = colocar([rotulo("a", [100, 100])], [], libre).get("a")!;
    expect(r.caja).toEqual(anclas([100, 100], { w: 80, h: 26 })[0]);
    expect(r.variante).toBe(0);
    expect(r.guia).toBeNull();
  });

  it("prueba las anclas en orden: arriba-der si abajo-der está tomada", () => {
    const [abajoDer, arribaDer] = anclas([100, 100], { w: 80, h: 26 });
    const r = colocar([rotulo("a", [100, 100])], [abajoDer], libre).get("a")!;
    expect(r.caja).toEqual(arribaDer);
  });

  it("el activo se coloca antes que los inactivos aunque venga después", () => {
    const res = colocar([rotulo("inactivo", [100, 100], 1), rotulo("activo", [100, 100], 0)], [], libre);
    expect(res.get("activo")!.caja).toEqual(anclas([100, 100], { w: 80, h: 26 })[0]);
    expect(chocan(res.get("activo")!.caja!, res.get("inactivo")!.caja!)).toBe(false);
  });

  it("si no cabe completo se acorta, y si no cabe ni lejos se oculta", () => {
    // Muros a los lados de la cruz: el nombre (200) no cabe entre ellos, la abreviatura sí.
    const corto = colocar([rotulo("a", [100, 100], 0, [{ w: 200, h: 26 }, { w: 30, h: 26 }])], [{ x: 0, y: 0, w: 20, h: 800 }, { x: 150, y: 0, w: 850, h: 800 }], libre).get("a")!;
    expect(corto.caja).not.toBeNull();
    expect(corto.variante).toBe(1);
    const oculto = colocar([rotulo("a", [100, 100])], [{ x: 0, y: 0, w: 1000, h: 800 }]).get("a")!;
    expect(oculto.caja).toBeNull();
  });

  it("dibuja línea guía cuando el rótulo queda lejos de su cruz", () => {
    // Algo tapa el entorno inmediato de la cruz: solo quedan las anclas lejanas.
    const r = colocar([rotulo("a", [100, 100], 1, [{ w: 50, h: 26 }])], [{ x: 75, y: 80, w: 50, h: 40 }], libre).get("a")!;
    expect(r.caja).not.toBeNull();
    expect(r.guia).not.toBeNull();
    expect(r.guia!.slice(0, 2)).toEqual([100, 100]);
  });

  it("no se sale del área visible", () => {
    const r = colocar([rotulo("a", [990, 790])], [], libre).get("a")!;
    expect(r.caja!.x + r.caja!.w).toBeLessThanOrEqual(1000);
    expect(r.caja!.y + r.caja!.h).toBeLessThanOrEqual(800);
  });

  it("los pines nunca se ocultan: el segundo que toca baja con línea guía", () => {
    const caja = { x: 100, y: 100, w: 24, h: 24 };
    const res = colocar([{ id: "1", tipo: "pin", caja }, { id: "2", tipo: "pin", caja: { ...caja, x: 110 } }], [{ x: 0, y: 0, w: 1000, h: 800 }], libre);
    expect(res.get("1")!.caja).toEqual(caja);
    // Un paso no basta (quedaría a 0 px, sin aire), así que baja dos.
    expect(res.get("2")!.caja!.y).toBe(100 + 2 * BAJA_PIN);
    expect(res.get("2")!.guia).not.toBeNull();
  });

  it("la etiqueta de postura va al medio y se desliza por la línea si choca", () => {
    const pieza: Pieza = { id: "e", tipo: "postura", a: [0, 0], b: [200, 0], w: 40, h: 22 };
    expect(colocar([pieza], []).get("e")!.caja!.x).toBe(80);
    const conPin = colocar([pieza, { id: "p", tipo: "pin", caja: { x: 95, y: -12, w: 24, h: 24 } }], []);
    expect(conPin.get("e")!.caja!.x).toBe(50);
  });

  it("los rótulos esquivan pines y postura", () => {
    const res = colocar([
      { id: "p", tipo: "pin", caja: { x: 110, y: 106, w: 24, h: 24 } },
      { id: "e", tipo: "postura", a: [60, 60], b: [140, 60], w: 100, h: 22 },
      rotulo("a", [100, 100]),
    ], [], libre);
    const a = res.get("a")!.caja!;
    expect(chocan(a, res.get("p")!.caja!)).toBe(false);
    expect(chocan(a, res.get("e")!.caja!)).toBe(false);
  });

  it("la postura nunca tapa un pin: si la línea está llena de pines, se va a un lado", () => {
    const pines: Pieza[] = [0, 30, 60, 90, 120, 150, 180].map((x) => ({ id: `p${x}`, tipo: "pin", caja: { x, y: -12, w: 24, h: 24 } }));
    const res = colocar([...pines, { id: "e", tipo: "postura", a: [0, 0], b: [200, 0], w: 60, h: 22 }], [], { x: -100, y: -100, w: 400, h: 200 });
    const e = res.get("e")!.caja!;
    for (const p of pines) {
      expect(res.get(p.id)!.caja).toEqual((p as Extract<Pieza, { tipo: "pin" }>).caja);
      expect(chocan(e, res.get(p.id)!.caja!)).toBe(false);
    }
  });

  it("la postura esquiva el rótulo del que habla", () => {
    const res = colocar([
      { id: "e", tipo: "postura", a: [100, 100], b: [300, 100], w: 60, h: 22 },
      rotulo("habla", [190, 85], 0, [{ w: 80, h: 26 }]),
    ], [], libre);
    expect(chocan(res.get("e")!.caja!, res.get("habla")!.caja!)).toBe(false);
  });

  it("si la caja completa no cabe, va la palabra sola; si tampoco, se oculta sin tapar", () => {
    const pieza: Pieza = { id: "e", tipo: "postura", a: [0, 0], b: [100, 0], w: 90, h: 22, corta: { w: 40, h: 14 } };
    // Un pasillo de 20 px de alto en torno a la línea: la caja (22) no entra, la palabra (14) sí.
    const muros = [{ x: -50, y: -60, w: 200, h: 50 }, { x: -50, y: 10, w: 200, h: 50 }];
    const corta = colocar([pieza], muros).get("e")!;
    expect(corta.variante).toBe(1);
    expect(corta.caja!.h).toBe(14);
    const nada = colocar([pieza], [{ x: -200, y: -200, w: 500, h: 400 }]).get("e")!;
    expect(nada.caja).toBeNull();
  });

  it("los rótulos esquivan una zona ocupada (la mesa flotante)", () => {
    const mesa = { x: 100, y: 100, w: 300, h: 200 };
    const r = colocar([rotulo("a", [95, 150])], [mesa], libre).get("a")!;
    expect(r.caja).not.toBeNull();
    expect(chocan(r.caja!, mesa)).toBe(false);
  });
});
