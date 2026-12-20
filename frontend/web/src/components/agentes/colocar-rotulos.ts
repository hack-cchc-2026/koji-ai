/**
 * Colocación de rótulos sobre el plano sin choques (como la colisión de rótulos de un mapa).
 * Función pura y codiciosa por prioridad: lo que se coloca primero reserva su lugar y lo que
 * viene después lo esquiva. Se llama en cada fotograma, así que no mide el DOM: los anchos se
 * estiman por largo de texto.
 *
 * Orden: pines (nunca se ocultan) → etiqueta de postura viva → rótulos de agentes por prioridad
 * (activo, inactivos, entregados).
 */

export type Punto = readonly [number, number];
export type Caja = { x: number; y: number; w: number; h: number };
export type Medida = { w: number; h: number };

export type Pieza =
  /** Pin numerado: su caja preferida. Si toca otro pin, baja de a `BAJA_PIN` px. */
  | { id: string; tipo: "pin"; caja: Caja }
  /** Etiqueta de postura: va sobre la línea de a → b, en el medio si cabe. */
  | { id: string; tipo: "postura"; a: Punto; b: Punto; w: number; h: number }
  /**
   * Rótulo de un agente junto a su cruz. `variantes` va de la más larga a la más corta (nombre →
   * abreviatura → cuadrado); `prioridad` menor se coloca antes.
   */
  | { id: string; tipo: "rotulo"; cruz: Punto; variantes: Medida[]; prioridad: number };

export type Colocado = {
  /** Dónde quedó; null si se ocultó (solo le pasa a un rótulo). */
  caja: Caja | null;
  /** Índice de la variante usada (rótulos); 0 en lo demás. */
  variante: number;
  /** Línea guía [x1, y1, x2, y2] cuando la pieza quedó lejos de su punto. */
  guia: [number, number, number, number] | null;
};

/** Separación entre la cruz y el rótulo (anclas cercanas). */
export const SEP = { x: 10, y: 6 } as const;
/** Cuánto más lejos van las anclas de respaldo. */
export const LEJOS = 18;
/** Distancia a partir de la cual se dibuja la línea guía. */
export const GUIA = 12;
/** Cuánto baja un pin que toca a otro. */
export const BAJA_PIN = 24;
/** Aire mínimo entre dos cajas. */
const AIRE = 2;
/** Fracciones de la línea que prueba la etiqueta de postura. */
const TRAMOS = [0.5, 0.35, 0.65];

export const chocan = (a: Caja, b: Caja, aire = AIRE) =>
  a.x < b.x + b.w + aire && b.x < a.x + a.w + aire && a.y < b.y + b.h + aire && b.y < a.y + a.h + aire;

const dentro = (c: Caja, l: Caja | undefined) => !l || (c.x >= l.x && c.y >= l.y && c.x + c.w <= l.x + l.w && c.y + c.h <= l.y + l.h);

/** Punto de la caja más cercano a p. */
const cercano = (c: Caja, p: Punto): [number, number] => [Math.max(c.x, Math.min(p[0], c.x + c.w)), Math.max(c.y, Math.min(p[1], c.y + c.h))];

const guiaSiLejos = (c: Caja, p: Punto): Colocado["guia"] => {
  const [qx, qy] = cercano(c, p);
  return Math.hypot(qx - p[0], qy - p[1]) > GUIA ? [p[0], p[1], qx, qy] : null;
};

/** Las 4 anclas en torno a la cruz: abajo-der → arriba-der → abajo-izq → arriba-izq. */
export function anclas([x, y]: Punto, { w, h }: Medida, extra = 0): Caja[] {
  const dx = SEP.x + extra;
  const dy = SEP.y + extra;
  return [
    { x: x + dx, y: y + dy, w, h },
    { x: x + dx, y: y - dy - h, w, h },
    { x: x - dx - w, y: y + dy, w, h },
    { x: x - dx - w, y: y - dy - h, w, h },
  ];
}

/**
 * Coloca las piezas esquivando `ocupados` (controles flotantes, cruces) y lo ya colocado.
 * `limite`, si viene, es el área visible: lo que se sale cuenta como choque.
 */
export function colocar(items: Pieza[], ocupados: Caja[], limite?: Caja): Map<string, Colocado> {
  const res = new Map<string, Colocado>();
  const tomadas = [...ocupados];
  const libre = (c: Caja) => dentro(c, limite) && !tomadas.some((o) => chocan(c, o));

  // 1. Pines: nunca se ocultan; solo se separan entre ellos.
  const pines: Caja[] = [];
  for (const it of items) {
    if (it.tipo !== "pin") continue;
    const c = { ...it.caja };
    for (let i = 0; i < 12 && pines.some((o) => chocan(c, o)); i++) c.y += BAJA_PIN;
    const movido = c.y !== it.caja.y;
    res.set(it.id, { caja: c, variante: 0, guia: movido ? [it.caja.x + it.caja.w / 2, it.caja.y + it.caja.h, c.x + c.w / 2, c.y] : null });
    pines.push(c);
  }
  tomadas.push(...pines);

  // 2. Etiqueta de postura viva: se desliza por la línea; si no cabe en ninguna parte, al medio.
  for (const it of items) {
    if (it.tipo !== "postura") continue;
    const en = (f: number): Caja => {
      const mx = it.a[0] + (it.b[0] - it.a[0]) * f;
      const my = it.a[1] + (it.b[1] - it.a[1]) * f;
      return { x: mx - it.w / 2, y: my - it.h / 2, w: it.w, h: it.h };
    };
    const c = TRAMOS.map(en).find(libre) ?? en(0.5);
    res.set(it.id, { caja: c, variante: 0, guia: null });
    tomadas.push(c);
  }

  // 3. Rótulos por prioridad: primera ancla libre; si no, la variante más corta; si no, anclas
  //    lejanas (con línea guía); si no, se oculta y queda solo la cruz.
  const rotulos = items
    .map((it, i) => ({ it, i }))
    .filter((x): x is { it: Extract<Pieza, { tipo: "rotulo" }>; i: number } => x.it.tipo === "rotulo")
    .sort((a, b) => a.it.prioridad - b.it.prioridad || a.i - b.i);
  for (const { it } of rotulos) {
    let puesto: Colocado | null = null;
    for (let v = 0; v < it.variantes.length && !puesto; v++) {
      const c = anclas(it.cruz, it.variantes[v]).find(libre);
      if (c) puesto = { caja: c, variante: v, guia: guiaSiLejos(c, it.cruz) };
    }
    const ult = it.variantes.length - 1;
    if (!puesto && ult >= 0) {
      const c = anclas(it.cruz, it.variantes[ult], LEJOS).find(libre);
      if (c) puesto = { caja: c, variante: ult, guia: guiaSiLejos(c, it.cruz) };
    }
    if (puesto?.caja) tomadas.push(puesto.caja);
    res.set(it.id, puesto ?? { caja: null, variante: ult, guia: null });
  }
  return res;
}
