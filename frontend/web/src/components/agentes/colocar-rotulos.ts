/**
 * Colocación de rótulos sobre el plano sin choques (como la colisión de rótulos de un mapa).
 * Función pura y codiciosa por prioridad: lo que se coloca primero reserva su lugar y lo que
 * viene después lo esquiva. Se llama en cada fotograma, así que no mide el DOM: los anchos se
 * estiman por largo de texto.
 *
 * Orden: pines (nunca se ocultan) → rótulo del agente que habla → etiqueta de postura viva →
 * demás rótulos (inactivos, entregados). Nada tapa un pin: lo que no cabe se achica o se oculta.
 */

export type Punto = readonly [number, number];
export type Caja = { x: number; y: number; w: number; h: number };
export type Medida = { w: number; h: number };

export type Pieza =
  /** Pin numerado: su caja preferida. Si toca otro pin, baja de a `BAJA_PIN` px. */
  | { id: string; tipo: "pin"; caja: Caja }
  /**
   * Etiqueta de postura: va sobre la línea de a → b (en el medio si cabe), si no a un lado de la
   * línea; si tampoco, en su forma corta (`corta`: solo la palabra, sin caja). Nunca tapa pines ni
   * rótulos ya puestos: si no cabe de ninguna forma, se oculta (la línea y el registro la dicen).
   */
  | { id: string; tipo: "postura"; a: Punto; b: Punto; w: number; h: number; corta?: Medida }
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
/** Fracciones de la línea que prueba la etiqueta de postura, del medio hacia los extremos. */
const TRAMOS = [0.5, 0.35, 0.65, 0.2, 0.8];
/** Separación entre la línea y la etiqueta cuando va a un lado. */
const LADO = 6;

/**
 * Lugares para una etiqueta de medida w×h sobre la línea a → b: primero centrada en la línea
 * (cada tramo), después a cada lado de ella (perpendicular, cerca y luego al doble), en los mismos tramos.
 */
export function sobreLinea(a: Punto, b: Punto, { w, h }: Medida): Caja[] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const largo = Math.hypot(dx, dy) || 1;
  // Normal unitaria; cuánto hay que correrse para que la caja no toque la línea.
  const [nx, ny] = [-dy / largo, dx / largo];
  const d = Math.abs(nx) * (w / 2) + Math.abs(ny) * (h / 2) + LADO;
  const en = (f: number, k: number): Caja => {
    const mx = a[0] + dx * f + nx * d * k;
    const my = a[1] + dy * f + ny * d * k;
    return { x: mx - w / 2, y: my - h / 2, w, h };
  };
  return [0, 1, -1, 2, -2].flatMap((k) => TRAMOS.map((f) => en(f, k)));
}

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

  // 2. Rótulos por prioridad: primera ancla libre; si no, la variante más corta; si no, anclas
  //    lejanas (con línea guía); si no, se oculta y queda solo la cruz. El de prioridad 0 (el que
  //    habla) va antes de la postura; los demás, después, y la esquivan.
  const rotulos = items
    .map((it, i) => ({ it, i }))
    .filter((x): x is { it: Extract<Pieza, { tipo: "rotulo" }>; i: number } => x.it.tipo === "rotulo")
    .sort((a, b) => a.it.prioridad - b.it.prioridad || a.i - b.i);
  const ponerRotulo = (it: Extract<Pieza, { tipo: "rotulo" }>) => {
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
  };
  for (const { it } of rotulos) if (it.prioridad <= 0) ponerRotulo(it);

  // 3. Etiqueta de postura viva: a lo largo de su línea, a un lado, o corta; nunca encima de un
  //    pin o de un rótulo ya puesto. Si no cabe de ninguna forma, se oculta.
  for (const it of items) {
    if (it.tipo !== "postura") continue;
    const formas = it.corta ? [{ w: it.w, h: it.h }, it.corta] : [{ w: it.w, h: it.h }];
    let puesto: Colocado = { caja: null, variante: 0, guia: null };
    for (let v = 0; v < formas.length && !puesto.caja; v++) {
      const c = sobreLinea(it.a, it.b, formas[v]).find(libre);
      if (c) puesto = { caja: c, variante: v, guia: null };
    }
    if (puesto.caja) tomadas.push(puesto.caja);
    res.set(it.id, puesto);
  }

  for (const { it } of rotulos) if (it.prioridad > 0) ponerRotulo(it);
  return res;
}
