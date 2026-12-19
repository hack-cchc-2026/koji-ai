/**
 * Tokens de movimiento para JS (Motion y el canvas). Son los mismos de globals.css; la prueba
 * test/movimiento.test.ts avisa si se separan. Reglas en DESIGN.md, "Movimiento".
 */

/** Duraciones en segundos (Motion las pide así). */
export const DUR = { micro: 0.1, corto: 0.15, medio: 0.24, largo: 0.4, escena: 0.7 } as const;

type Bezier = readonly [number, number, number, number];

/** Curvas de Material 3. */
export const EASE = {
  estandar: [0.2, 0, 0, 1],
  entrada: [0, 0, 0, 1],
  salida: [0.3, 0, 1, 1],
  enfasis: [0.05, 0.7, 0.1, 1],
  enfasisSalida: [0.3, 0, 0.8, 0.15],
} as const satisfies Record<string, Bezier>;

/**
 * La curva como función de 0..1 → 0..1, para interpolar a mano en el canvas (donde Motion no
 * llega). Newton y bisección sobre la x de la Bézier, como hacen los navegadores.
 */
export function curva([x1, y1, x2, y2]: Bezier): (t: number) => number {
  const bx = (u: number) => ((1 - 3 * x2 + 3 * x1) * u + (3 * x2 - 6 * x1)) * u * u + 3 * x1 * u;
  const by = (u: number) => ((1 - 3 * y2 + 3 * y1) * u + (3 * y2 - 6 * y1)) * u * u + 3 * y1 * u;
  const dx = (u: number) => (3 * (1 - 3 * x2 + 3 * x1) * u + 2 * (3 * x2 - 6 * x1)) * u + 3 * x1;
  return (t) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let u = t;
    for (let i = 0; i < 6; i++) {
      const e = bx(u) - t;
      const d = dx(u);
      if (Math.abs(e) < 1e-5) return by(u);
      if (Math.abs(d) < 1e-6) break;
      u -= e / d;
    }
    let lo = 0;
    let hi = 1;
    u = t;
    for (let i = 0; i < 24; i++) {
      if (bx(u) < t) lo = u;
      else hi = u;
      u = (lo + hi) / 2;
    }
    return by(u);
  };
}

/** Prefiere el usuario menos movimiento. Fuera del navegador, no. */
export const movimientoReducido = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
