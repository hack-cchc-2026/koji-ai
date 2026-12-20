import { redAgua, redDesague } from "./capas-sanitarias";
import { medirEntrepisos } from "./geometria-cortes";
import { recogerLosas, type DatosLosa } from "./losas-3d";
import type { Documento3d, Tramo } from "./modelo-3d";
import type { PlanoExtraccion } from "./tipos";
import { transformar, type Registro } from "./coordinacion";
import { ErrorPlanoIfc } from "./federacion";

export type Punto = [number, number];
export type Marca = {
  x: number;
  y: number;
  h: string;
  capa: string;
  tipo: "valvula" | "reduccion" | "bajante" | "camara";
  diametro?: number;
};
export type Rotulo = { x: number; y: number; texto: string; rol: string };
export type Planta = {
  x: number;
  y: number;
  ancho: number;
  fondo: number;
  tipo: boolean;
  nivelesTipo?: number[];
  medicion?: ReturnType<typeof medirEntrepisos>;
  avisosLosa?: string[];
  numero?: number;
  numeroUnico?: boolean;
  losas?: Partial<Record<"piso" | "cielo", DatosLosa>>;
  tramos: Tramo[];
  artefactos?: import("./terminales-3d").Artefacto[];
  externos?: Tramo[];
  marcas: Marca[];
  rotulos: Rotulo[];
};
export type Contorno = { p: Punto[]; h: string; capa: string; doc: Documento3d };

// Un contorno de otra vista solo sirve como hipótesis si encaja en ambas
// dimensiones y tiene un homólogo en una segunda disciplina.
export function contornos(doc: Documento3d, x: PlanoExtraccion, f: number) {
  const candidatos: Contorno[] = [];
  for (const e of x.entidades) {
    const g = e.geo;
    if (
      !g ||
      g.k !== "p" ||
      !g.cerrada ||
      !e.b ||
      !/muro|wall|viga|beam|losa|slab|radier/i.test(e.c) ||
      g.p.length < 8 ||
      g.p.length > 512
    )
      continue;
    const [a, b, c, d] = e.b;
    if (Math.min(c - a, d - b) * f < 2) continue;
    const p: Punto[] = [];
    for (let i = 0; i < g.p.length; i += 2) {
      const q: Punto = [(g.p[i] - a) * f, (g.p[i + 1] - b) * f];
      if (!p.length || Math.hypot(q[0] - p.at(-1)![0], q[1] - p.at(-1)![1]) > 0.001) p.push(q);
    }
    if (p.length < 3 || !p.flat().every(Number.isFinite)) continue;
    if (Math.hypot(p[0][0] - p.at(-1)![0], p[0][1] - p.at(-1)![1]) < 0.001) p.pop();
    if (p.length >= 3) candidatos.push({ doc, p, h: e.h, capa: e.c });
    if (candidatos.length >= 64) break;
  }
  return candidatos;
}
function simple(p: Punto[]) {
  const lado = (a: Punto, b: Punto, c: Punto) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const n = p.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = p[i],
      b = p[(i + 1) % n];
    area += lado([0, 0], a, b);
    for (let j = i + 2; j < n; j++) {
      if (!i && j === n - 1) continue;
      const c = p[j],
        d = p[(j + 1) % n];
      if (
        [0, 1].some((k) => Math.max(a[k], b[k]) < Math.min(c[k], d[k]) || Math.max(c[k], d[k]) < Math.min(a[k], b[k]))
      )
        continue;
      if (lado(a, b, c) * lado(a, b, d) <= 0 && lado(c, d, a) * lado(c, d, b) <= 0) return false;
    }
  }
  return Math.abs(area) > 2;
}
export function huella(planta: Pick<Planta, "ancho" | "fondo">, candidatos: Contorno[]) {
  const validos = candidatos.filter(
    ({ p }) =>
      [planta.ancho, planta.fondo].every((dim, i) => Math.abs(dim - Math.max(...p.map((q) => q[i]))) < 0.06) &&
      simple(p),
  );
  const coincide = (a: Punto[], b: Punto[]) => a.every(([x, y]) => b.some(([u, v]) => Math.hypot(x - u, y - v) < 0.21));
  const par = validos.find(
    (a) =>
      a.doc.rol === "arquitectura" &&
      validos.some((b) => b.doc.rol === "estructura" && coincide(a.p, b.p) && coincide(b.p, a.p)),
  );
  return par ?? validos.find((a) => /losa|slab|radier/i.test(a.capa));
}

export function recoger(
  planta: Planta,
  x: PlanoExtraccion,
  doc: Documento3d,
  r: Registro | undefined,
  anclas: number[] | undefined,
  f: number,
  altura: number,
) {
  const manual = anclas && transformar([...anclas.slice(4), ...anclas.slice(0, 4)]);
  const ang = r?.red?.angulo ?? 0,
    co = Math.cos(ang),
    si = Math.sin(ang);
  const mapa = (x: number, y: number) => {
    const m = manual
      ? manual({ x, y, h: "", dx: 0, dy: 0 })
      : { x: (x * co - y * si) * r!.escala + r!.tx, y: (y * co + x * si) * r!.escala + r!.ty };
    return { x: (m.x - planta.x) * f, y: (m.y - planta.y) * f };
  };
  const dentro = (p: { x: number; y: number }, margen: number) =>
    p.x >= -margen && p.y >= -margen && p.x <= planta.ancho + margen && p.y <= planta.fondo + margen;
  const escala = r ? r.escala * f : Math.hypot(mapa(1, 0).x - mapa(0, 0).x, mapa(1, 0).y - mapa(0, 0).y);
  if (doc.rol === "estructura") {
    const medida = medirEntrepisos(x, escala, altura);
    if (medida?.aviso) (planta.avisosLosa ??= []).push(medida.aviso);
    if (medida?.valor) planta.medicion = { ...medida, fuente: doc.nombre + " (" + doc.id + ") · " + medida.fuente };
    return recogerLosas(planta, x, doc, mapa, escala);
  }
  for (const e of x.entidades) {
    if (doc.rol === "alcantarillado" && e.geo?.k === "l" && /^(?:red[ _-])?p[uú]blic[oa]$/i.test(e.c)) {
      const [x, y, u, v] = e.geo.p,
        a = mapa(x, y),
        b = mapa(u, v);
      if (dentro(a, 3) && dentro(b, 3) && Math.hypot(a.x - b.x, a.y - b.y) > 0.1)
        (planta.externos ??= []).push({ ...a, u: b.x, v: b.y, doc, capa: e.c, h: e.h });
    }
    if (doc.rol === "alcantarillado" && e.geo?.k === "c" && redDesague.test(e.c)) {
      const q = mapa(...e.geo.c),
        diametro = 2 * e.geo.r * escala;
      if (diametro >= 0.04 && diametro <= 0.2 && dentro(q, 0))
        planta.marcas.push({ ...q, capa: e.c, h: e.h, tipo: "bajante", diametro });
      if (diametro >= 0.45 && diametro <= 1.5 && dentro(q, 2))
        planta.marcas.push({ ...q, capa: e.c, h: e.h, tipo: "camara", diametro });
    }
    if (doc.rol === "agua" && e.bloqueCad) {
      const { nombre, punto } = e.bloqueCad,
        q = mapa(...punto);

      const tipo = /^llp\b|llave de paso|v[aá]lvula|valve/i.test(nombre)
        ? "valvula"
        : /reducci[oó]n|reducer/i.test(nombre)
          ? "reduccion"
          : null;
      if (!tipo) continue;
      if (dentro(q, 0)) planta.marcas.push({ ...q, capa: e.c, h: e.h, tipo });
      else if (
        tipo === "valvula" &&
        e.b &&
        e.partes &&
        (/agua|water/i.test(e.c) || redAgua.test(e.c)) &&
        !/texto|text/i.test(e.c)
      ) {
        // Una definición desplazada puede tener su origen muy lejos del símbolo.
        const candidatos = new Map<string, ReturnType<typeof mapa>>();
        for (const g of e.partes) {
          if (g.k !== "l") continue;
          const [px, y, u, v] = g.p;
          for (const punto of [mapa(px, y), mapa(u, v)]) {
            if (!dentro(punto, 0)) continue;
            const toca = x.entidades.some(
              (linea) =>
                linea.c === e.c &&
                linea.geo?.k === "l" &&
                [0, 2].some((j) => {
                  const geo = linea.geo;
                  if (geo?.k !== "l") return false;
                  const extremo = mapa(geo.p[j], geo.p[j + 1]);
                  return Math.hypot(extremo.x - punto.x, extremo.y - punto.y) < 0.002;
                }),
            );
            if (toca) candidatos.set([punto.x, punto.y].map((a) => Math.round(a * 1000)).join("/"), punto);
          }
        }
        if (candidatos.size === 1)
          planta.marcas.push({ ...Array.from(candidatos.values())[0], capa: e.c, h: e.h, tipo });
      }
    }
  }
  for (const t of x.textos) {
    const q = mapa(t.x, t.y);
    if (
      dentro(q, 2) &&
        /PPR|PVC|%|cota|^\s*(?:cruz|cruceta)\b|^(?:w\.?c\.?|lavamanos|inodoro|tina|bañera|lavaplatos|L°|B°|Lp|Lv)$|^\d{2,3}(?:\(\d+\))?$|\bDN\s*\d/i.test(
        t.texto,
      )
    )
      planta.rotulos.push({ ...q, texto: t.texto, rol: doc.rol });
  }
  if (planta.marcas.length > 1500 || planta.rotulos.length > 3000)
    throw new ErrorPlanoIfc("Demasiadas referencias hidráulicas en la planta.");
}
