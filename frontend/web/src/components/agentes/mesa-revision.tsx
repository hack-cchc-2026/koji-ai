"use client";

import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";

import { NOMBRE, ROLES } from "@/api/agentes";
import type { Autor, Contexto, Postura, Revision, Rol } from "@/api/agentes-tipos";
import type { PlanoExtraccion } from "@/api/archivos-tipos";
import { cx } from "@/components/ui";
import { leerConsulta, tieneJsonLargo } from "@/lib/consulta-cad";
import { numero } from "@/lib/formato";
import { IndicadorScroll } from "@/components/indicador-scroll";
import { curva, DUR, EASE, movimientoReducido } from "@/lib/movimiento";
import { type Caja, chocan, colocar, type Pieza } from "./colocar-rotulos";
import { IconoEspecialidad } from "./icono-especialidad";
import { destinos, estado, type Linea, llegada, posicion, textoHallazgo, ubicar, ubicarObs, VIAJE, VIVO, VUELO } from "./reproduccion";

/**
 * La revisión como escena: la mesa (quién habla con quién), los agentes sobre el plano, el hilo y
 * la línea de tiempo. Todo se calcula desde el instante `t` de la reproducción, así que pausar,
 * retroceder o saltar a un mensaje es solo cambiar `t`. Reglas de movimiento: DESIGN.md.
 */

/** Color de cada autor como token (sirve en SVG, en estilos y dentro del lienzo oscuro). */
export const TINTA: Record<Autor, string> = {
  orquestador: "var(--color-texto-2)",
  electrico: "var(--color-agente-electrico)",
  sanitario: "var(--color-agente-sanitario)",
  gas: "var(--color-agente-gas)",
  arquitecto: "var(--color-agente-arquitecto)",
};
export const POSTURA: Record<Postura, string> = { de_acuerdo: "De acuerdo", objeta: "Objeta", interferencia: "Interferencia" };
/** La postura se dice con los colores de estado (no con el del agente). */
const TINTA_POSTURA: Record<Postura, string> = { de_acuerdo: "var(--color-ok)", objeta: "var(--color-peligro)", interferencia: "var(--color-aviso)" };
const ESTADO_TEXTO: Record<string, string> = {
  esperando: "esperando", trabajando: "trabajando", entregó: "entregó", sin_presupuesto: "sin presupuesto", error: "error", escuchando: "escuchando", terminó: "terminó",
};
const enfasis = curva(EASE.enfasis);

// ---------- Reproducción ----------

export function useReproduccion(linea: Linea, vivo: boolean) {
  const [t, setT] = useState(linea.dur);
  const [jugando, setJugando] = useState(false);
  const [vel, setVel] = useState(2);
  const [siguiendo, setSiguiendo] = useState(vivo);
  const [pulso, setPulso] = useState(0);
  const ultimo = useRef(0);

  // En vivo, el cabezal sigue al último mensaje mientras nadie lo mueva.
  const [durPrevia, setDurPrevia] = useState(linea.dur);
  if (durPrevia !== linea.dur) {
    setDurPrevia(linea.dur);
    if (siguiendo || (!jugando && t >= durPrevia - 0.01)) setT(linea.dur);
  }

  useEffect(() => {
    if (!jugando) return;
    let id = 0;
    ultimo.current = performance.now();
    const paso = (ahora: number) => {
      const dt = (ahora - ultimo.current) / 1000;
      ultimo.current = ahora;
      setT((x) => {
        const n = x + dt * vel;
        if (n >= linea.dur) {
          setJugando(false);
          return linea.dur;
        }
        return n;
      });
      id = requestAnimationFrame(paso);
    };
    id = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(id);
  }, [jugando, vel, linea.dur]);

  // El anillo de "trabajando" avanza a saltos (12 por segundo) aunque la reproducción esté quieta.
  useEffect(() => {
    if (movimientoReducido()) return;
    const id = setInterval(() => setPulso((p) => p + 1), 1000 / 12);
    return () => clearInterval(id);
  }, []);

  const ir = useCallback((x: number) => {
    setJugando(false);
    setSiguiendo(false);
    setT(Math.max(0, Math.min(linea.dur, x)));
  }, [linea.dur]);

  const jugar = useCallback(() => {
    setSiguiendo(false);
    if (movimientoReducido()) {
      // Sin animación: avanza al mensaje siguiente.
      setT((x) => linea.pasos.find((p) => p.t > x + 0.01)?.t ?? linea.dur);
      return;
    }
    setT((x) => (x >= linea.dur - 0.01 ? 0 : x));
    setJugando(true);
  }, [linea]);

  const enVivo = useCallback(() => {
    setJugando(false);
    setSiguiendo(true);
    setT(linea.dur);
  }, [linea.dur]);

  return { t, ir, jugando, jugar, pausar: () => setJugando(false), vel, setVel, siguiendo: vivo && siguiendo, enVivo, pulso };
}

// ---------- Mesa: quién habla con quién ----------

const NODO: Record<Autor | "estructura", [number, number]> = {
  orquestador: [160, 118], electrico: [252, 54], sanitario: [252, 182], gas: [68, 182], arquitecto: [68, 54], estructura: [160, 22],
};
const MARCAS = 36;

export function Mesa({
  rev, linea, t, pulso, filtro, alFiltrar, alContexto,
}: {
  rev: Revision;
  linea: Linea;
  t: number;
  pulso: number;
  filtro: Autor | null;
  alFiltrar: (a: Autor | null) => void;
  alContexto: (r: Rol, x: number, y: number) => void;
}) {
  // El SVG se dibuja a su tamaño real en píxeles: así el texto queda en la escala del sistema
  // (11 y 13 px) y las líneas en 1 px, sea la mesa chica o en grande. Solo se escala la posición.
  const caja = useRef<HTMLDivElement>(null);
  const [tam, setTam] = useState({ w: 320, h: 250 });
  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setTam({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const k = Math.max(0.6, Math.min(tam.w / 320, tam.h / 250));
  const ox = (tam.w - 320 * k) / 2;
  const oy = (tam.h - 250 * k) / 2;
  const P = (a: Autor | "estructura"): [number, number] => [ox + NODO[a][0] * k, oy + NODO[a][1] * k];
  const radio = (a: Autor) => (a === "orquestador" ? 24 : 18) * Math.min(k, 1.5);

  const paquetes = linea.pasos.flatMap((p) => {
    const dt = t - p.t;
    if (dt < 0 || dt > VUELO) return [];
    const e = enfasis(dt / VUELO);
    return destinos(p.m, ROLES).map((d) => {
      const ruta = p.m.de === "orquestador" || d === "orquestador" ? [P(p.m.de), P(d)] : [P(p.m.de), P("orquestador"), P(d)];
      const f = e * (ruta.length - 1);
      const i = Math.min(ruta.length - 2, Math.floor(f));
      const u = f - i;
      return { id: `${p.m.n}-${d}`, de: p.m.de, ruta, x: ruta[i][0] + (ruta[i + 1][0] - ruta[i][0]) * u, y: ruta[i][1] + (ruta[i + 1][1] - ruta[i][1]) * u };
    });
  });
  const reducido = movimientoReducido();
  const [cx0, cy0] = P("orquestador");
  const [ex, ey] = P("estructura");
  const r2 = (n: number) => Math.round(n * 10) / 10;

  return (
    <div ref={caja} className="h-full w-full">
      <svg width={tam.w} height={tam.h} className="block" role="img" aria-label="Mesa de la revisión: el orquestador al centro y los especialistas alrededor">
        {ROLES.map((r) => {
          const [x, y] = P(r);
          return <line key={r} x1={cx0} y1={cy0} x2={x} y2={y} style={{ stroke: "var(--color-borde)" }} />;
        })}
        <line x1={cx0} y1={cy0} x2={ex} y2={ey} strokeDasharray="3 4" style={{ stroke: "var(--color-borde)" }} />
        <g opacity={0.5}>
          <circle cx={ex} cy={ey} r={14} strokeDasharray="3 3" style={{ fill: "var(--color-lienzo)", stroke: "var(--color-texto-3)" }} />
          <text x={ex + 22} y={ey - 2} className="rotulo" style={{ fill: "var(--color-texto-3)" }}>Estructura</text>
          <text x={ex + 22} y={ey + 12} className="font-mono text-rotulo" style={{ fill: "var(--color-texto-3)" }}>sin agente aún</text>
        </g>
        {paquetes.map((q) => (
          <g key={q.id}>
            <polyline points={q.ruta.map((p) => p.join(",")).join(" ")} fill="none" strokeDasharray="2 3" style={{ stroke: TINTA[q.de], strokeOpacity: 0.35 }} />
            <rect x={q.x - 3.5} y={q.y - 3.5} width={7} height={7} style={{ fill: TINTA[q.de] }} />
          </g>
        ))}
        {(["orquestador", ...ROLES] as Autor[]).map((a) => {
          const [x, y] = P(a);
          const R = radio(a);
          const est = estado(a, t, linea, rev);
          const trabaja = est === "trabajando";
          const cuenta = a === "orquestador"
            ? rev.observaciones.filter((o) => linea.pasos.some((p) => p.obs?.id === o.id && p.m.tipo === "observacion" && p.t <= t)).length
            : linea.pasos.filter((p) => p.m.de === a && p.t <= t && (p.m.tipo === "observacion" || p.m.tipo === "respuesta")).length;
          const lado = x < cx0 ? -1 : 1;
          const apagado = filtro != null && filtro !== a;
          const lit = reducido ? 0 : pulso % MARCAS;
          const nombre = NOMBRE[a];
          // Los tokens solo caben con la mesa en grande.
          const tokens = k >= 1.05 && a !== "orquestador" && (est === "entregó" || t >= linea.dur - 0.01) ? rev.agentes.find((g) => g.rol === a)?.tokens : undefined;
          return (
            <g key={a} opacity={apagado ? 0.35 : 1}>
              <g className="cursor-pointer outline-none focus-visible:[&>*]:stroke-acento" onClick={() => alFiltrar(filtro === a ? null : a)} role="button" tabIndex={0} aria-pressed={filtro === a} aria-label={`Ver solo a ${nombre}`}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); alFiltrar(filtro === a ? null : a); } }}>
                {/* Radial de marcas finas (Quynh Cao): avanza mientras el agente trabaja */}
                {Array.from({ length: MARCAS }, (_, i) => {
                  const ang = (i / MARCAS) * Math.PI * 2 - Math.PI / 2;
                  const encendida = trabaja && (i - lit + MARCAS) % MARCAS < 8;
                  return (
                    <line key={i} x1={r2(x + (R + 3) * Math.cos(ang))} y1={r2(y + (R + 3) * Math.sin(ang))} x2={r2(x + (R + 7) * Math.cos(ang))} y2={r2(y + (R + 7) * Math.sin(ang))}
                      style={{ stroke: encendida ? TINTA[a] : "var(--color-borde)" }} />
                  );
                })}
                <circle cx={x} cy={y} r={R} strokeDasharray={est === "esperando" ? "3 3" : undefined} style={{ fill: "var(--color-lienzo)", stroke: TINTA[a] }} />
                {cuenta > 0 && <text x={x} y={y + 4.5} textAnchor="middle" className="font-mono text-meta font-medium" style={{ fill: "var(--color-texto)" }}>{cuenta}</text>}
                {/* Nombre en texto neutro; el color del agente va en la marca de al lado */}
                <g transform={`translate(${x} ${y + R + 22})`}>
                  <rect x={-(nombre.length * 3.3) - 12} y={-8} width={7} height={7} style={{ fill: TINTA[a] }} />
                  <text x={4} textAnchor="middle" className="rotulo" style={{ fill: "var(--color-texto)" }}>{nombre}</text>
                </g>
                <text x={x} y={y + R + 37} textAnchor="middle" className="font-mono text-rotulo" style={{ fill: "var(--color-texto-3)" }}>
                  {ESTADO_TEXTO[est]}{tokens != null ? ` · ${numero(tokens)} tk` : ""}
                </text>
              </g>
              {a !== "orquestador" && (
                <g className="cursor-pointer outline-none focus-visible:[&>rect]:stroke-acento" role="button" tabIndex={0} aria-label={`Contexto de ${NOMBRE[a]}`} onClick={(e) => alContexto(a, e.clientX, e.clientY)}
                  onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); const b = (e.currentTarget as SVGGElement).getBoundingClientRect(); alContexto(a, b.right, b.top); } }}>
                  <title>{`Contexto de ${NOMBRE[a]}: quién es, qué normas usa y con qué criterio`}</title>
                  {/* Hoja con la esquina doblada: el contexto del agente */}
                  <rect x={x + lado * (R + 24) - 12} y={y - 12} width={24} height={24} style={{ fill: "var(--color-lienzo)", stroke: "var(--color-borde-fuerte)" }} />
                  <path transform={`translate(${x + lado * (R + 24) - 5} ${y - 7})`} d="M0 0h6.5L10 3.5V14H0zM6.5 0v3.5H10M2.5 7h5M2.5 10h5" fill="none" strokeWidth={1} style={{ stroke: "var(--color-texto-2)" }} />
                </g>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// ---------- Agentes sobre el plano ----------

/** Abreviatura del rótulo de un agente que no está hablando. */
const ABREV: Record<Rol, string> = { arquitecto: "ARQ", electrico: "ELE", sanitario: "SAN", gas: "GAS" };
/** Ancho estimado de una letra de rótulo a 12 px (6,8 px a 11 px), para no medir el DOM. */
const LETRA = 7.4;
const ALTO_ROTULO = 26;
/** Caja del rótulo: cuadrado de 8 + 6 de separación + 16 de relleno + 2 de borde. */
const anchoRotulo = (texto: string) => texto.length * LETRA + 32;
/** Ancho del pin: el número y, si la ubicación es aproximada (el centro de un recinto), "aprox.". */
const anchoPin = (i: number, aprox = false) => Math.max(24, String(i).length * 8 + 12) + (aprox ? 44 : 0);
/** Los rótulos sobre el plano: 12 px y texto-2 para leerse proyectados (la clase .rotulo da 11). */
const TEXTO_PLANO = { fontSize: 12 } as const;

type Forma = "nombre" | "abrev" | "cuadro";

/** Ancho estimado de una letra a 12 px en texto corrido (no en versalitas). */
const LETRA_TEXTO = 6.2;


/**
 * Lo que flota sobre la escena y no hay que tapar (en coordenadas de la escena). Solo cuando el
 * plano va en grande; en el plano chico no hay controles encima. Medidas de vista-revision.tsx.
 * La mesa flotante se mueve, así que llega de afuera con su rectángulo actual.
 */
function reservados(tam: { w: number; h: number }, alFinal: boolean, mesa: Caja | null | undefined): Caja[] {
  if (tam.w < 560) return [];
  const r: Caja[] = [
    { x: 8, y: 4, w: 320, h: 26 }, // título del plano
    { x: tam.w - 12 - 260, y: 8, w: 260, h: 40 }, // selector Plano 2D / Mesa (con 3D es más ancho)
    { x: 0, y: tam.h - 34, w: tam.w, h: 34 }, // barra de atajos del lienzo
  ];
  if (mesa) r.push(mesa); // la mesa flotante, donde la dejó la persona
  if (alFinal) r.push({ x: 360, y: tam.h - 44 - 28, w: 120, h: 28 }); // "Reproducir" (pastilla junto a la mesa)
  return r;
}

/**
 * Los agentes, pines y posturas sobre el plano, en capas con z explícito (la jugada en foco
 * arriba, el plano abajo). Los rótulos se colocan sin chocar con `colocar`.
 *
 * | z  | capa                                                             |
 * | 50 | jugada en foco: postura viva, esquineros, cruz que habla, pin elegido |
 * | 40 | pines                                                            |
 * | 30 | cursores (cruces de registro)                                    |
 * | 20 | rótulos de agentes                                               |
 * | 10 | líneas de respuesta                                              |
 */
/** Qué queda bajo la mesa flotante: cuántos pines y si alguno está en juego ahora. */
export type BajoMesa = { pines: number; activo: boolean };

export function CapaAgentes({
  rev, linea, t, ex, aPantalla, tam, elegida, alElegir, mesa, alBajoMesa,
}: {
  rev: Revision;
  linea: Linea;
  t: number;
  ex: PlanoExtraccion | undefined;
  aPantalla: (x: number, y: number) => [number, number];
  tam: { w: number; h: number };
  elegida: string | null;
  alElegir: (id: string | null) => void;
  /** Rectángulo actual de la mesa flotante (coordenadas de la escena), si está sobre el plano. */
  mesa?: Caja | null;
  alBajoMesa?: (b: BajoMesa) => void;
}) {
  const pos: Partial<Record<Rol, [number, number]>> = {};
  for (const r of ROLES) {
    const p = posicion(r, t, linea, ex);
    if (p) pos[r] = aPantalla(p[0], p[1]);
  }
  const vistas = linea.pasos.filter((p) => p.m.tipo === "observacion" && p.obs && p.t <= t);
  const respuestas = linea.pasos.filter((p) => p.m.tipo === "respuesta" && p.t <= t);
  // Esquineros: lo que mira cada agente justo antes y después de hablar.
  const mirando = linea.pasos.filter((p) => p.obs && t >= p.t - VIAJE && t < p.t + 1.6 && p.m.de !== "orquestador");
  // Quién habla: el emisor del paso vivo (hasta el mensaje siguiente).
  const ultimo = [...linea.pasos].reverse().find((p) => p.t <= t);
  const habla = ultimo && t - ultimo.t < VIVO && ultimo.m.de !== "orquestador" ? (ultimo.m.de as Rol) : null;

  // ---- Geometría de cada pieza ----
  // Una observación sin nada ubicable no va al plano (queda en la lista, "sin ubicación").
  const pines = vistas.flatMap((p) => {
    const u = ubicarObs(p.obs, ex);
    if (!u || !p.obs) return [];
    const [x, y] = aPantalla(u.x, u.y);
    const i = rev.observaciones.findIndex((o) => o.id === p.obs!.id) + 1;
    return [{ p, obs: p.obs, i, x, y, aprox: u.aprox }];
  });
  const ultimaRespuesta = respuestas.at(-1);
  const lineas = respuestas.flatMap((p) => {
    // De quien responde al pin de la observación que responde.
    const a = pos[p.m.de as Rol];
    const u = ubicar(p.obs, ex);
    const b = u ? aPantalla(u[0], u[1]) : undefined;
    if (!a || !b) return [];
    const viva = p === ultimaRespuesta && t - p.t < VIVO; // una a la vez: la última, mientras está recién dicha
    const etiqueta = viva && p.postura ? POSTURA[p.postura].toUpperCase() : "";
    return [{ p, a, b, viva, etiqueta }];
  });
  const formas: Partial<Record<Rol, Forma[]>> = {};
  const piezas: Pieza[] = [
    ...pines.map(({ obs, i, x, y, aprox }): Pieza => ({ id: `p${obs.id}`, tipo: "pin", caja: { x: x + 14, y: y - 32, w: anchoPin(i, aprox), h: 24 } })),
    ...lineas.filter((l) => l.etiqueta).map(({ p, a, b, etiqueta }): Pieza => ({
      id: `e${p.m.n}`, tipo: "postura", a, b, w: etiqueta.length * LETRA + 20, h: 22, corta: { w: etiqueta.length * LETRA + 4, h: 16 },
    })),
  ];
  for (const r of ROLES) {
    const p = pos[r];
    if (!p) continue;
    const f: Forma[] = r === habla ? ["nombre", "abrev"] : estado(r, t, linea, rev) === "entregó" ? ["cuadro"] : ["abrev"];
    formas[r] = f;
    piezas.push({
      id: `a${r}`, tipo: "rotulo", cruz: p, prioridad: r === habla ? 0 : f[0] === "cuadro" ? 2 : 1,
      variantes: f.map((x) => (x === "cuadro" ? { w: 6, h: 6 } : { w: anchoRotulo(x === "nombre" ? NOMBRE[r] : ABREV[r]), h: ALTO_ROTULO })),
    });
  }
  // Se reservan los controles flotantes y el centro de cada cruz (los brazos pueden cruzarse).
  const cruces = ROLES.flatMap((r) => (pos[r] ? [{ x: pos[r][0] - 4, y: pos[r][1] - 4, w: 8, h: 8 }] : []));
  const lugar = colocar(piezas, [...reservados(tam, t >= linea.dur - 0.01, mesa), ...cruces], { x: 0, y: 0, w: tam.w, h: tam.h });

  // ---- Rótulo del hallazgo: el último que apareció, pegado a su pin, hasta que llega el siguiente ----
  // Va al lado del pin (nunca encima); si a la derecha choca con la mesa flotante o sale del
  // lienzo, se pone al otro lado. Al final de la reproducción no hay: el plano queda en reposo.
  const ultimoHallazgo = t < linea.dur - 0.01 ? vistas.at(-1) : undefined;
  const pinHallazgo = ultimoHallazgo ? pines.find((x) => x.p === ultimoHallazgo) : undefined;
  const cajaPinHallazgo = pinHallazgo ? lugar.get(`p${pinHallazgo.obs.id}`)?.caja : undefined;
  const hallazgo = pinHallazgo && cajaPinHallazgo ? (() => {
    const c = cajaPinHallazgo;
    const texto = textoHallazgo(pinHallazgo.obs);
    const w = Math.min(tam.w - 8, texto.length * LETRA_TEXTO + 14 + 6 + 18);
    const h = 24;
    const y = Math.max(0, Math.min(c.y, tam.h - h));
    const der: Caja = { x: c.x + c.w + 6, y, w, h };
    const izq: Caja = { x: c.x - 6 - w, y, w, h };
    const libre = (k: Caja) => !mesa || !chocan(k, mesa, 4);
    const dentro = (k: Caja) => k.x >= 0 && k.x + k.w <= tam.w;
    // A la derecha si cabe; si no, a la izquierda si cabe; si ninguno cabe entero, el lado que no tapa la mesa.
    const cabe = (k: Caja) => libre(k) && dentro(k);
    const lado = cabe(der) ? "der" : cabe(izq) ? "izq" : libre(der) || !libre(izq) ? "der" : "izq";
    const k = lado === "der" ? der : izq;
    return { obs: pinHallazgo.obs, texto, lado, caja: { ...k, x: Math.max(0, Math.min(k.x, tam.w - w)) } };
  })() : null;
  const reducido = movimientoReducido();

  // Los pines no se mueven por la mesa (están anclados al plano): se cuenta cuáles quedan debajo
  // para avisar, y si alguno está en juego (nuevo, elegido, mirado o el que habla) la mesa se
  // aclara mientras tanto.
  const enJuego = new Set([...mirando, ...respuestas.filter((p) => t - p.t < VIVO)].flatMap((p) => (p.obs ? [p.obs.id] : [])));
  let debajo = 0;
  let activo = false;
  if (mesa) {
    for (const x of pines) {
      const c = lugar.get(`p${x.obs.id}`)?.caja;
      if (!c || !chocan(c, mesa, 0)) continue;
      debajo++;
      if (elegida === x.obs.id || t - x.p.t < 2.5 || enJuego.has(x.obs.id)) activo = true;
    }
    const h = habla && pos[habla];
    if (h && chocan({ x: h[0] - 12, y: h[1] - 12, w: 24, h: 24 }, mesa, 0)) activo = true;
  }
  useEffect(() => {
    alBajoMesa?.({ pines: debajo, activo });
  }, [alBajoMesa, debajo, activo]);

  const pin = ({ p, obs, i, x, y, aprox }: (typeof pines)[number]) => {
    const c = lugar.get(`p${obs.id}`)?.caja ?? { x: x + 14, y: y - 32 };
    const nueva = t - p.t < 2.5;
    const activa = elegida === obs.id;
    // Ya decidida: atenuada y con ✓ (la elegida siempre a plena vista).
    const decidida = !!obs.decision;
    return (
      <button
        key={obs.id}
        type="button"
        data-sobre-lienzo
        data-pin
        onClick={() => alElegir(activa ? null : obs.id)}
        aria-pressed={activa}
        className={cx("pin-cae pointer-events-auto absolute grid h-6 min-w-6 cursor-pointer place-items-center px-1.5 font-mono text-meta font-medium text-sobre-claro ring-2 transition-[transform,opacity] duration-(--dur-corto) before:absolute before:-inset-1.5 before:content-[''] hover:scale-110 hover:opacity-100 hover:ring-acento focus-visible:opacity-100 motion-reduce:transition-none", activa ? "z-10 ring-acento" : "ring-lienzo")}
        style={{ left: c.x, top: c.y, background: TINTA[p.m.de], opacity: decidida && !activa ? 0.55 : undefined }}
        aria-label={`Observación ${i}${decidida ? " (decidida)" : ""}: ${obs.titulo}${aprox ? " (ubicación aproximada: centro del recinto que nombra)" : ""}`}
        title={`${obs.id} · ${obs.titulo}${decidida ? " · decidida" : ""}${aprox ? " · ubicación aproximada (centro del recinto que nombra)" : ""} · clic para abrir`}
      >
        {nueva && (
          <span className="pointer-events-none absolute -inset-1.5 border" style={{ borderColor: TINTA[p.m.de], opacity: 1 - (t - p.t) / 2.5, transform: `scale(${1 + 0.3 * (1 - enfasis(Math.min(1, (t - p.t) / 0.6)))})` }} />
        )}
        {/* La elegida respira: un anillo menta que se abre y se apaga lento. Con movimiento reducido no está (queda el ring-acento fijo). */}
        {activa && <span aria-hidden className="pin-respira pointer-events-none absolute -inset-1 border border-acento motion-reduce:hidden" />}
        {aprox ? <span className="flex items-baseline gap-1">{i}<span className="text-rotulo font-normal">aprox.</span></span> : i}
        {decidida && (
          <span aria-hidden className="pointer-events-none absolute -right-1.5 -top-1.5 grid size-3 place-items-center bg-lienzo text-[9px] leading-none text-ok">✓</span>
        )}
      </button>
    );
  };

  const cruz = (r: Rol) => {
    const p = pos[r];
    if (!p) return null;
    const entrego = estado(r, t, linea, rev) === "entregó";
    // Cada agente es una cruz de registro (la firma del lienzo). Solo se mueve cuando llega un
    // mensaje real.
    return (
      <svg key={r} width="25" height="25" viewBox="-12.5 -12.5 25 25" className="absolute left-0 top-0" aria-hidden
        style={{ transform: `translate(${p[0] - 12.5}px, ${p[1] - 12.5}px)`, opacity: entrego ? 0.6 : 1 }}>
        <circle r="5.5" fill="none" strokeWidth="1" style={{ stroke: TINTA[r] }} />
        <path d="M0 -12v8M0 4v8M-12 0h8M4 0h8" strokeWidth="1" style={{ stroke: TINTA[r] }} />
      </svg>
    );
  };

  const guiasRotulo = ROLES.flatMap((r) => {
    const g = lugar.get(`a${r}`)?.guia;
    return g ? [{ r, g }] : [];
  });
  const guiasPin = pines.flatMap((x) => {
    const g = lugar.get(`p${x.obs.id}`)?.guia;
    return g ? [{ x, g }] : [];
  });

  return (
    // isolate: las capas ordenan entre ellas y nada sale por encima de los controles de la escena.
    <div className="pointer-events-none absolute inset-0 isolate">
      {/* z 10 · líneas de respuesta */}
      <svg className="absolute inset-0 z-10" width={tam.w} height={tam.h} aria-hidden>
        {lineas.map(({ p, a, b, viva }) => {
          const k = enfasis(Math.min(1, (t - p.t) / VUELO));
          const c = TINTA[p.m.de];
          return (
            <g key={`r${p.m.n}`} opacity={viva ? 1 : 0.22}>
              <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} strokeDasharray="3 5" style={{ stroke: c }} />
              {k < 1 && <rect x={a[0] + (b[0] - a[0]) * k - 4} y={a[1] + (b[1] - a[1]) * k - 4} width={8} height={8} style={{ fill: c }} />}
            </g>
          );
        })}
      </svg>

      {/* z 20 · rótulos de agentes: activo con nombre y borde de su color; los demás abreviados */}
      <div className="absolute inset-0 z-20">
        <svg className="absolute inset-0" width={tam.w} height={tam.h} aria-hidden>
          {guiasRotulo.map(({ r, g }) => (
            <line key={r} x1={g[0]} y1={g[1]} x2={g[2]} y2={g[3]} strokeWidth={1} style={{ stroke: TINTA[r] }} opacity={0.6} />
          ))}
        </svg>
        {ROLES.map((r) => {
          const p = pos[r];
          const l = lugar.get(`a${r}`);
          const forma = formas[r]?.[l?.variante ?? 0];
          if (!p || !l?.caja || !forma) return null;
          const izq = l.caja.x < p[0];
          const sitio = { left: izq ? l.caja.x + l.caja.w : l.caja.x, top: l.caja.y, transform: izq ? "translateX(-100%)" : undefined };
          const cuadro = <span className="size-2 shrink-0" style={{ background: TINTA[r] }} aria-hidden />;
          if (forma === "cuadro") {
            return (
              <span key={r} className="group pointer-events-auto absolute flex items-center opacity-50 transition-opacity duration-(--dur-corto) hover:opacity-100 motion-reduce:transition-none" style={sitio}>
                <span className="size-1.5" style={{ background: TINTA[r] }} aria-hidden />
                <span className="rotulo absolute left-3 top-1/2 hidden -translate-y-1/2 whitespace-nowrap border border-borde-fuerte bg-lienzo px-2 py-1 group-hover:block" style={{ ...TEXTO_PLANO, color: "var(--color-texto-2)" }}>
                  {NOMBRE[r]}
                </span>
              </span>
            );
          }
          const activo = forma === "nombre";
          return (
            <span key={r}
              className={cx("group rotulo absolute flex cursor-default select-none items-center gap-1.5 whitespace-nowrap bg-lienzo/85 px-1.5 py-0.5 transition-opacity duration-(--dur-corto) motion-reduce:transition-none",
                activo ? "pointer-events-none opacity-100" : "pointer-events-auto opacity-70 hover:opacity-100")}
              title={activo ? undefined : NOMBRE[r]}
              style={{ ...sitio, ...TEXTO_PLANO, color: activo ? TINTA[r] : "var(--color-texto-2)" }}>
              {cuadro}
              {activo ? NOMBRE[r] : (
                <>
                  <span className="group-hover:hidden">{ABREV[r]}</span>
                  <span className="hidden group-hover:inline">{NOMBRE[r]}</span>
                </>
              )}
            </span>
          );
        })}
      </div>

      {/* z 30 · cursores: las cruces (la del que habla va con la jugada en foco) */}
      <div className="absolute inset-0 z-30">{ROLES.filter((r) => r !== habla).map(cruz)}</div>

      {/* z 40 · pines de observación */}
      <div className="absolute inset-0 z-40">
        {guiasPin.length > 0 && (
          <svg className="absolute inset-0" width={tam.w} height={tam.h} aria-hidden>
            {guiasPin.map(({ x, g }) => (
              <line key={x.obs.id} x1={g[0]} y1={g[1]} x2={g[2]} y2={g[3]} strokeWidth={1} style={{ stroke: TINTA[x.p.m.de] }} />
            ))}
          </svg>
        )}
        {/* Todos en el mismo orden siempre: elegir uno no lo mueve en el DOM (Enter no pierde el foco). */}
        {pines.map(pin)}
      </div>

      {/* z 50 · la jugada en foco */}
      <div className="absolute inset-0 z-50">
        <svg className="absolute inset-0" width={tam.w} height={tam.h} aria-hidden>
          {mirando.map((p) => {
            const u = ubicar(p.obs, ex);
            if (!u) return null;
            const [x, y] = aPantalla(u[0], u[1]);
            const k = enfasis(Math.min(1, (t - (p.t - VIAJE)) / VIAJE));
            const s = 26 * (1.15 - 0.15 * k);
            return (
              <path key={`m${p.m.n}`} d={`M${x - s} ${y - s + 8}v-8h8M${x + s - 8} ${y - s}h8v8M${x + s} ${y + s - 8}v8h-8M${x - s + 8} ${y + s}h-8v-8`}
                fill="none" strokeWidth={1.5} style={{ stroke: TINTA[p.m.de] }} />
            );
          })}
          {lineas.filter((l) => l.etiqueta && l.p.postura).map(({ p, etiqueta }) => {
            const l = lugar.get(`e${p.m.n}`);
            const c = l?.caja;
            if (!c || !p.postura) return null;
            // Forma corta: solo la palabra, con un halo del color del lienzo para leerse sobre el plano.
            if (l.variante === 1) {
              return (
                <text key={`e${p.m.n}`} x={c.x + c.w / 2} y={c.y + c.h / 2 + 4} textAnchor="middle" className="rotulo"
                  style={{ ...TEXTO_PLANO, fill: TINTA_POSTURA[p.postura], stroke: "var(--color-lienzo)", strokeWidth: 3, paintOrder: "stroke" }}>{etiqueta}</text>
              );
            }
            return (
              <g key={`e${p.m.n}`}>
                <rect x={c.x} y={c.y} width={c.w} height={c.h} style={{ fill: "var(--color-lienzo)", stroke: TINTA_POSTURA[p.postura] }} />
                <text x={c.x + c.w / 2} y={c.y + c.h / 2 + 4} textAnchor="middle" className="rotulo" style={{ ...TEXTO_PLANO, fill: TINTA_POSTURA[p.postura] }}>{etiqueta}</text>
              </g>
            );
          })}
        </svg>
        {habla && cruz(habla)}
        {hallazgo && (
          // A la izquierda se ancla por su borde derecho: el ancho es estimado y el rótulo queda pegado al pin igual.
          <span key={hallazgo.obs.id} aria-hidden className="pointer-events-none absolute flex"
            style={{ left: hallazgo.lado === "der" ? hallazgo.caja.x : hallazgo.caja.x + hallazgo.caja.w, top: hallazgo.caja.y, maxWidth: hallazgo.caja.w,
              transform: hallazgo.lado === "der" ? undefined : "translateX(-100%)" }}>
            <motion.span initial={reducido ? false : { opacity: 0, x: hallazgo.lado === "der" ? -4 : 4 }} animate={{ opacity: 1, x: 0 }}
              transition={{ duration: DUR.corto, ease: EASE.entrada }}
              className="flex h-6 min-w-0 items-center gap-1.5 whitespace-nowrap border bg-lienzo px-2 text-texto"
              style={{ ...TEXTO_PLANO, borderColor: TINTA[hallazgo.obs.rol] }}>
              <IconoEspecialidad esp={hallazgo.obs.rol} />
              <span className="truncate">{hallazgo.texto}</span>
            </motion.span>
          </span>
        )}
      </div>
    </div>
  );
}

// ---------- Hilo ----------

export function Hilo({ linea, t, filtro, alIr }: { linea: Linea; t: number; filtro: Autor | null; alIr: (t: number) => void }) {
  const actual = [...linea.pasos].reverse().find((p) => p.t <= t);
  const lista = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (actual) lista.current?.querySelector(`[data-n="${actual.m.n}"]`)?.scrollIntoView({ block: "nearest" });
  }, [actual]);
  const pasos = linea.pasos.filter((p) => !filtro || p.m.de === filtro);
  if (!pasos.length) return <p className="px-4 py-8 text-center text-cuerpo text-texto-2">Sin mensajes todavía.</p>;
  return (
    <ol ref={lista} className="divide-y divide-borde">
      <AnimatePresence initial={false}>
        {pasos.map((p) => {
          const futuro = p.t > t;
          const dest = p.m.para === "todos" ? "todos" : p.m.para.map((d) => NOMBRE[d]).join(", ");
          const consulta = leerConsulta(p.m.texto);
          const largo = !consulta && tieneJsonLargo(p.m.texto);
          return (
            <motion.li key={p.m.n} data-n={p.m.n} initial={{ opacity: 0, y: 4 }} animate={{ opacity: futuro ? 0.32 : 1, y: 0 }} transition={{ duration: DUR.corto, ease: EASE.entrada }}>
              <button
                type="button"
                onClick={() => alIr(llegada(linea, linea.pasos.indexOf(p)))}
                className={cx("grid w-full grid-cols-[10px_1fr_auto] gap-x-2.5 gap-y-1 border-l-2 px-3 py-2.5 text-left hover:bg-superficie-2", actual?.m.n === p.m.n ? "border-acento bg-superficie-2" : "border-transparent")}
              >
                <span className="mt-1.5 size-2.5" style={{ background: TINTA[p.m.de] }} aria-hidden />
                <span className="min-w-0 truncate text-meta">
                  <span className="font-semibold text-texto">{NOMBRE[p.m.de]}</span>
                  <span className="text-texto-3"> → {dest}</span>
                </span>
                <time className="font-mono text-rotulo text-texto-3">{new Date(p.m.t).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}</time>
                <span className="col-start-2 col-end-4 text-cuerpo text-texto-2">
                  <span className={cx("rotulo mr-2 inline-block border px-1.5 py-px", p.m.tipo === "error" ? "border-peligro-borde text-peligro" : p.m.tipo === "observacion" ? "border-borde-fuerte text-texto" : p.postura === "interferencia" ? "border-aviso-borde text-aviso" : p.postura === "objeta" ? "border-peligro-borde text-peligro" : p.postura === "de_acuerdo" ? "border-ok-borde text-ok" : "border-borde-fuerte text-texto-2")}>
                    {p.m.tipo === "observacion" ? "Observación" : p.postura ? POSTURA[p.postura] : TIPO_MENSAJE[p.m.tipo]}
                  </span>
                  {consulta ? (
                    <>
                      <span className="text-texto">{consulta.frase}</span>
                      {consulta.resultado && <span className="text-texto-2"> → {consulta.resultado}</span>}
                    </>
                  ) : (
                    <span className={cx(largo && "line-clamp-3 break-all")}>{p.m.texto}</span>
                  )}
                </span>
              </button>
              {consulta && (
                <div className="space-y-1 pr-3 pb-2.5 pl-[calc(0.75rem+10px+0.625rem+2px)] text-meta text-texto-3">
                  {consulta.ejemplos.length > 0 && (
                    <ul className="space-y-0.5">
                      {consulta.ejemplos.map((e, i) => <li key={i} className="truncate" title={e}>{e}</li>)}
                    </ul>
                  )}
                  <Datos texto={consulta.datos} />
                </div>
              )}
              {largo && (
                <div className="pr-3 pb-2.5 pl-[calc(0.75rem+10px+0.625rem+2px)] text-meta text-texto-3">
                  <Datos texto={p.m.texto} etiqueta="Ver todo" />
                </div>
              )}
            </motion.li>
          );
        })}
      </AnimatePresence>
    </ol>
  );
}

/** Los datos crudos de un mensaje, plegados: mono, acotados en alto y con scroll horizontal. */
function Datos({ texto, etiqueta = "Ver datos" }: { texto: string; etiqueta?: string }) {
  return (
    <details className="text-meta text-texto-3">
      <summary className="enlace w-fit cursor-pointer">{etiqueta}</summary>
      <pre className="mt-1.5 max-h-64 max-w-full overflow-auto border border-borde bg-superficie-2 p-2 font-mono text-meta text-texto-2 whitespace-pre">{texto}</pre>
    </details>
  );
}

const TIPO_MENSAJE: Record<string, string> = { nota: "Nota", observacion: "Observación", respuesta: "Respuesta", resumen: "Conclusión", error: "Error" };

// ---------- Línea de tiempo ----------

const mmss = (s: number) => {
  const n = Math.round(s);
  return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
};

/** `en3d`: la escena muestra el 3D; reproducir lleva al plano 2D, y el botón lo dice antes de hacerlo. */
export function LineaTiempo({ linea, r, vivo, en3d = false, className }: { linea: Linea; r: ReturnType<typeof useReproduccion>; vivo: boolean; en3d?: boolean; className?: string }) {
  const pista = useRef<HTMLDivElement>(null);
  const desde = (x: number) => {
    const b = pista.current?.getBoundingClientRect();
    if (b) r.ir(((x - b.left) / b.width) * linea.dur);
  };
  const saltos = [0, ...linea.pasos.map((_, i) => llegada(linea, i)), linea.dur].sort((a, b) => a - b);
  const alFinal = r.t >= linea.dur - 0.01;
  const paso = (d: number) => r.ir(d > 0 ? (saltos.find((s) => s > r.t + 0.05) ?? linea.dur) : ([...saltos].reverse().find((s) => s < r.t - 0.05) ?? 0));

  return (
    <div className={cx("grid grid-cols-[auto_auto_auto_minmax(0,1fr)_auto] items-stretch border border-borde bg-superficie", className)}>
      <button type="button" className="grid w-12 place-items-center border-r border-borde text-texto hover:bg-superficie-2" onClick={() => (r.jugando ? r.pausar() : r.jugar())} aria-label={r.jugando ? "Pausar" : en3d ? "Reproducir la revisión sobre el plano 2D" : "Reproducir la revisión"}
        title={!r.jugando && en3d ? "La reproducción ocurre sobre el plano 2D: la vista cambia al plano" : undefined}>
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden>
          {r.jugando ? <path d="M4 2h3v12H4zM9 2h3v12H9z" fill="currentColor" /> : <path d="M4 2v12l10-6z" fill="currentColor" />}
        </svg>
      </button>
      <button type="button" className="grid w-10 place-items-center border-r border-borde text-texto hover:bg-superficie-2 disabled:text-texto-3 disabled:hover:bg-transparent" onClick={() => r.ir(linea.dur)} disabled={alFinal}
        aria-label="Ir al final" title="Ir al final (Fin)">
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden><path d="M3 2v12l8-6zM11 2h2v12h-2z" fill="currentColor" /></svg>
      </button>
      <div className="flex border-r border-borde" role="group" aria-label="Velocidad">
        {[1, 2, 4].map((v) => (
          <button key={v} type="button" aria-pressed={r.vel === v} onClick={() => r.setVel(v)} className={cx("px-2.5 font-mono text-meta", r.vel === v ? "text-texto" : "text-texto-3 hover:text-texto-2")}>{v}×</button>
        ))}
      </div>
      <div
        ref={pista}
        className="relative mx-4 h-14 cursor-pointer touch-none"
        role="slider"
        tabIndex={0}
        aria-label="Momento de la revisión"
        aria-valuemin={0}
        aria-valuemax={Math.round(linea.dur)}
        aria-valuenow={Math.round(r.t)}
        aria-valuetext={`${mmss(r.t)} de ${mmss(linea.dur)}`}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); desde(e.clientX); }}
        onPointerMove={(e) => { if (e.buttons) desde(e.clientX); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") { e.preventDefault(); paso(1); }
          if (e.key === "ArrowLeft") { e.preventDefault(); paso(-1); }
          if (e.key === "Home") { e.preventDefault(); r.ir(0); }
          if (e.key === "End") { e.preventDefault(); r.ir(linea.dur); }
        }}
      >
        <span className="absolute inset-x-0 top-8 h-px bg-borde-fuerte" />
        {linea.rondas.map((x) => (
          <span key={x.nombre} className="rotulo absolute top-1.5 h-11 border-l border-borde-fuerte pl-1.5" style={{ left: `${(x.t / linea.dur) * 100}%` }}>{x.nombre}</span>
        ))}
        {linea.pasos.map((p) => (
          <span key={p.m.n} className={cx("absolute w-0.5 -translate-x-1/2", p.m.tipo === "observacion" ? "top-5 h-5" : "top-6.5 h-3")} style={{ left: `${(p.t / linea.dur) * 100}%`, background: TINTA[p.m.de] }} title={p.m.texto} />
        ))}
        <span className="absolute inset-y-0.5 w-px bg-acento" style={{ left: `${(r.t / linea.dur) * 100}%` }}>
          <span className="absolute -left-1 top-0 size-2.5 bg-acento" />
        </span>
      </div>
      <div className="flex items-center gap-3 border-l border-borde px-4 font-mono text-meta text-texto">
        {vivo && (
          <button type="button" onClick={r.enVivo} className={cx("flex items-center gap-1.5 text-rotulo uppercase", r.siguiendo ? "text-acento" : "text-texto-3 hover:text-texto-2")}>
            <span className={cx("size-1.5", r.siguiendo ? "bg-acento" : "bg-texto-3")} aria-hidden />
            En vivo
          </button>
        )}
        <span>{mmss(r.t)} / {mmss(linea.dur)}</span>
      </div>
    </div>
  );
}

// ---------- Contexto de un agente ----------

export function TarjetaContexto({ rol, ctx, pid, x, y, alto, alCerrar }: { rol: Rol; ctx: Contexto | null | undefined; pid: string; x: number; y: number; alto?: number; alCerrar: () => void }) {
  return (
    <motion.div
      data-sobre-lienzo
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: DUR.corto, ease: EASE.entrada }}
      className="absolute z-50 flex max-h-[60vh] w-80 cursor-default flex-col border border-borde-fuerte bg-superficie text-meta text-texto shadow-lg"
      style={{ left: x, top: y, maxHeight: alto ? `min(60vh, ${Math.round(alto)}px)` : undefined }}
      role="dialog"
      aria-label={`Contexto de ${NOMBRE[rol]}`}
    >
      <div className="flex shrink-0 items-center justify-between border-b border-borde px-3 py-2">
        <span className="rotulo flex items-center gap-2"><span className="size-2" style={{ background: TINTA[rol] }} aria-hidden />Contexto · {NOMBRE[rol]}</span>
        <button type="button" className="grid size-6 place-items-center text-texto-3 hover:text-texto" onClick={alCerrar} aria-label="Cerrar contexto">✕</button>
      </div>
      {/* Crece con el texto hasta ~60vh; recién ahí aparece el scroll (uno solo, el del cuerpo). */}
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {ctx ? (
          <>
            <pre className="whitespace-pre-wrap border border-borde bg-fondo p-2 font-mono text-rotulo leading-relaxed text-texto-2">{ctx.markdown}</pre>
            {ctx.fuentes.length > 0 && (
              <>
                <p className="rotulo">Fuentes</p>
                <ul className="list-disc pl-4 text-texto-2">{ctx.fuentes.map((f) => <li key={f}>{f}</li>)}</ul>
              </>
            )}
            <p className="text-texto-3">Actualizado {ctx.actualizado_por ? `por ${ctx.actualizado_por}` : "por Muzubi"}.</p>
          </>
        ) : (
          <p className="text-texto-2">Este agente todavía no tiene contexto en el proyecto.</p>
        )}
        <p className="text-texto-3">Muzubi lo genera con IA desde las normas cargadas en el proyecto y el equipo lo puede editar a mano.</p>
        <IndicadorScroll className="-mx-3 -mb-3" />
      </div>
      <div className="shrink-0 border-t border-borde px-3 py-2">
        <a href={`/proyectos/${pid}/agentes`} className="inline-block text-acento hover:underline">Editar en Contextos →</a>
      </div>
    </motion.div>
  );
}
