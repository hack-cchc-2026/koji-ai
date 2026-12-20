import { registros, transformar, type Registro } from "./coordinacion";
import { capaArtefactos, redAgua, redDesague } from "./capas-sanitarias";
import type { Geo, PlanoExtraccion, Revision } from "./tipos";

export class ErrorPlanoIfc extends Error {}
type Punto = [number, number];
type Mapa = (x: number, y: number) => Punto;
type Caja = [number, number, number, number];
type Plano = { nombre: string; id: string; x: PlanoExtraccion };
export type Fuente = { archivo: string; version: string; base: string; capa: string; handles: Set<string> };
const identidad: Mapa = (x, y) => [x, y];

export function geometria(g: Geo, m: Mapa): Geo | undefined {
  if (g.k === "t") return;
  const p: number[] = [];
  if (g.k === "c" || g.k === "a") {
    const inicio = g.k === "a" ? g.a0 : 0;
    const fin = g.k === "a" ? g.a1 : 2 * Math.PI;
    const arco = fin > inicio ? fin - inicio : fin - inicio + 2 * Math.PI;
    for (let i = 0; i <= 16; i++) {
      const ang = inicio + (arco * i) / 16;
      p.push(...m(g.c[0] + g.r * Math.cos(ang), g.c[1] + g.r * Math.sin(ang)));
    }
    return { k: "p", p, cerrada: g.k === "c" };
  }
  for (let i = 0; i + 1 < g.p.length; i += 2) p.push(...m(g.p[i], g.p[i + 1]));
  return { k: "p", p, cerrada: g.k === "p" && g.cerrada };
}

function caja(p: number[]): Caja {
  const b: Caja = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 2) {
    b[0] = Math.min(b[0], p[i]);
    b[1] = Math.min(b[1], p[i + 1]);
    b[2] = Math.max(b[2], p[i]);
    b[3] = Math.max(b[3], p[i + 1]);
  }
  return b;
}

// El IFC usa XY del primer plano, igual que las observaciones y la revisión.
// Conservamos juntos los trazos de cada planta sin atribuirles un Z constructivo.
export function federar(
  rev: Pick<Revision, "puntos" | "unidad_ifc">,
  primero: Plano,
  segundo: Plano,
  ajustes?: Registro[],
) {
  const fuentes = new Map<string, Fuente>();
  const entidades: PlanoExtraccion["entidades"] = [];
  const recintos: PlanoExtraccion["recintos"] = [];
  const limites: Caja = [Infinity, Infinity, -Infinity, -Infinity];
  const enPlano = (p: Plano, re: RegExp) => p.x.entidades.some((e) => re.test(e.c));
  const invertir = !ajustes && !enPlano(primero, /muro|wall/i) && enPlano(segundo, /muro|wall/i);
  const [arq, san] = invertir ? [segundo, primero] : [primero, segundo];
  const par = rev.puntos;
  const inverso = par && [...par.slice(4), ...par.slice(0, 4)];
  const manual = inverso && transformar(inverso);
  if (par && !manual) throw new ErrorPlanoIfc("Puntos de alineación inválidos.");
  let vertices = 0;
  const incluir = (p: Plano, m: Mapa, base: string, ventana?: Caja, conEjes = false) => {
    const dentro = (b: Caja) =>
      !ventana || !(b[2] < ventana[0] || b[0] > ventana[2] || b[3] < ventana[1] || b[1] > ventana[3]);
    for (const e of p.x.entidades) {
      if (e.h === base && p === san && e.t === "INSERT") continue;
      if (/isom[eé]tric/i.test(e.c) || /^(?:T-|TEXT|COTA|ISOM|NIVEL|CORTE|FORMATO|VIÑETA|PUBLICO|ESCONDER)/i.test(e.c))
        continue;
      if (
        !(conEjes && /eje|grid|axis|axes/i.test(e.c) && !/cota|texto|dimens/i.test(e.c)) &&
        !redAgua.test(e.c) && !redDesague.test(e.c) && !capaArtefactos.test(e.c) &&
        !/muro|wall|tabiq|puerta|ventana|artefact|recinto|room|space|alcantar|sanit|tuber|desag|agua|duct|elect|enchuf|canaliz|cable|gas|viga|pilar|losa|estruct|ilum|clima|red|fierro/i.test(
          e.c,
        )
      )
        continue;
      if (p === san && ventana && e.partes?.length && e.c === "0") continue;
      const geos = e.partes?.length ? e.partes : e.geo ? [e.geo] : [];
      for (const g of geos) {
        const geo = geometria(g, m);
        if (!geo || geo.k !== "p" || geo.p.length < 4 || !geo.p.every(Number.isFinite)) continue;
        const b = caja(geo.p);
        if (!dentro(b)) continue;
        // Un marco puede envolver la planta sin que ningún lado la toque.
        if (ventana && geo.p.length > 4) {
          const puntos = geo.p;
          let toca = false;
          for (let i = geo.cerrada ? 0 : 2; i < puntos.length && !toca; i += 2) {
            const j = i ? i - 2 : puntos.length - 2;
            toca = dentro(caja([puntos[j], puntos[j+1], puntos[i], puntos[i+1]]));
          }
          if (!toca) continue;
        }
        vertices += geo.p.length / 2;
        if (vertices > 100000) throw new ErrorPlanoIfc("Más de 100.000 vértices CAD. Divide la revisión por sectores.");
        const clave = JSON.stringify([p.id, base, e.c]);
        const fuente = fuentes.get(clave) ?? {
          archivo: p.nombre,
          version: p.id,
          base,
          capa: e.c,
          handles: new Set<string>(),
        };
        fuente.handles.add(e.h);
        fuentes.set(clave, fuente);
        entidades.push({ h: e.h, t: "LWPOLYLINE", c: clave, geo, b });
        limites[0] = Math.min(limites[0], b[0]);
        limites[1] = Math.min(limites[1], b[1]);
        limites[2] = Math.max(limites[2], b[2]);
        limites[3] = Math.max(limites[3], b[3]);
      }
    }
    if (p !== arq) return;
    const origen = m(0, 0),
      unidad = m(1, 0);
    const escala = Math.hypot(unidad[0] - origen[0], unidad[1] - origen[1]);
    for (const r of p.x.recintos) {
      const centro = m(...r.centro);
      if (!dentro([...centro, ...centro])) continue;
      const capa = JSON.stringify([p.id, base, r.capa]);
      if (fuentes.has(capa))
        recintos.push({ ...r, capa, centro, area: r.area * escala ** 2, perimetro: r.perimetro * escala });
    }
  };
  for (const r of ajustes ?? registros(arq, san, invertir ? par : inverso)) {
    if(r.red){
      const {angulo,tx,ty,escala,ventana}=r.red;
      const c=Math.cos(angulo),s=Math.sin(angulo);
      const ida:Mapa=(x,y)=>[tx+escala*(c*x-s*y),ty+escala*(s*x+c*y)];
      const vuelta:Mapa=(x,y)=>[((x-tx)*c+(y-ty)*s)/escala,((y-ty)*c-(x-tx)*s)/escala];
      const [x,y,u,v]=ventana;
      const limite=invertir?caja([ ...vuelta(x,y),...vuelta(x,v),...vuelta(u,y),...vuelta(u,v)]):ventana;
      incluir(arq,invertir?vuelta:identidad,r.bloque.h,limite,true);
      incluir(san,invertir?identidad:ida,r.bloque.h,limite,true);
      continue;
    }
    const a: Mapa = invertir ? (x, y) => [(x - r.tx) / r.escala, (y - r.ty) / r.escala] : identidad;
    const b: Mapa = invertir ? identidad : (x, y) => [x * r.escala + r.tx, y * r.escala + r.ty];
    const mapManual: Mapa = (x, y) => {
      const q = manual!({ x, y, h: "", dx: 0, dy: 0 });
      return [q.x, q.y];
    };
    const ventana: Caja | undefined = r.directo ? undefined : [...b(r.xmin, r.ymin), ...b(r.xmax, r.ymax)];
    incluir(arq, manual && invertir ? mapManual : a, r.bloque.h, ventana);
    incluir(san, manual && !invertir ? mapManual : b, r.bloque.h, ventana);
  }
  if (new Set([...fuentes.values()].map((f) => f.version)).size !== 2)
    throw new ErrorPlanoIfc(
      "No hay dos geometrías alineadas con suficiente evidencia. Revisa las capas y usa dos puntos comunes.",
    );
  const x: PlanoExtraccion = {
    ...primero.x,
    unidades: rev.unidad_ifc ?? primero.x.unidades,
    entidades,
    recintos,
    limites,
    ia: null,
  };
  return { x, fuentes };
}
