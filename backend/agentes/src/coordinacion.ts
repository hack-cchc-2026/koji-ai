import { reticulas } from "./reticulas";
import type { Geo, PlanoExtraccion } from "./tipos";

type Segmento = { x: number; y: number; dx: number; dy: number; h: string };
type Plano = { nombre: string; x: PlanoExtraccion };

function segmentos(geos: Geo[], h: string): Segmento[] {
  const lista: Segmento[] = [];
  for (const g of geos) {
    if (g.k !== "l" && g.k !== "p") continue;
    const p = g.p;
    const fin = p.length - (g.k === "p" && g.cerrada ? 0 : 2);
    for (let i = 0; i < fin; i += 2) {
      const j = (i + 2) % p.length;
      const x = p[i],
        y = p[i + 1],
        dx = p[j] - x,
        dy = p[j + 1] - y;
      if (dx || dy) lista.push({ x, y, dx, dy, h });
    }
  }
  return lista;
}

// Los bloques insertados de base conservan los vectores del original. Las unidades
// declaradas por los DWG pueden ser iguales aunque la escala del dibujo difiera.
function alinear(muros: Segmento[], base: Segmento[], arquitectura: Plano, sanitario: Plano, restringido = false) {
  const votos = new Map<string, { escala: number; tx: number; ty: number; puntos: Set<string> }>();
  const clave = (x: number, y: number) => Math.round(x * 10) + ":" + Math.round(y * 10);
  const indice = new Map<string, Segmento[]>();
  for (const m of muros) {
    const k = clave(m.dx, m.dy);
    const grupo = indice.get(k) ?? [];
    if (grupo.length < 40) grupo.push(m);
    indice.set(k, grupo);
  }
  for (const escala of [1, 10, 100, 1000, 0.1, 0.01, 0.001]) {
    for (const b of base) {
      if (Math.hypot(b.dx, b.dy) * escala < 1) continue;
      for (const m of indice.get(clave(b.dx * escala, b.dy * escala)) ?? []) {
        const tx = m.x - b.x * escala,
          ty = m.y - b.y * escala;
        const k = escala + ":" + clave(tx, ty);
        const v = votos.get(k) ?? { escala, tx, ty, puntos: new Set<string>() };
        v.puntos.add(clave(m.x, m.y));
        votos.set(k, v);
        if (votos.size > 30000) return;
      }
    }
  }
  // Una planta tipo puede repetir casi todos los muros del primer piso.
  // Descartar la coincidencia si el rótulo de planta contradice el nivel.
  const inferior = Math.min(...base.map((s) => s.y));
  const izquierda = Math.min(...base.map((s) => s.x));
  const titulo = sanitario.x.textos
    .filter((t) => /^PLANTA\s+(TIPO|1[°º])/i.test(t.texto) && t.y < inferior)
    .sort((a, b) => Math.hypot(a.x - izquierda, a.y - inferior) - Math.hypot(b.x - izquierda, b.y - inferior))[0];
  const candidatas = [...votos.values()]
    .filter((v) => v.puntos.size >= 6)
    .filter((v) => {
      if (restringido || !titulo) return true;
      const tipo = arquitectura.x.textos.some(
        (t) =>
          /^PISO TIPO$/i.test(t.texto) &&
          Math.abs((t.y - v.ty) / v.escala - inferior) < 14 &&
          Math.abs((t.x - v.tx) / v.escala - izquierda) < 25,
      );
      return tipo === /TIPO/i.test(titulo.texto);
    });
  const [mejor, otro] = candidatas.sort((a, b) => b.puntos.size - a.puntos.size);
  if (mejor && mejor.puntos.size >= 6 && mejor.puntos.size > (otro?.puntos.size ?? 0)) return mejor;
}

// Dos puntos homólogos por dibujo. La semejanza incluye giro y escala uniforme.
export function transformar(p: number[]) {
  if (p.length !== 8 || !p.every(Number.isFinite)) return;
  const [x, y, u, v, X, Y, U, V] = p;
  const dx = u - x,
    dy = v - y,
    ax = U - X,
    ay = V - Y;
  const d = dx * dx + dy * dy;
  if (!d || !(ax * ax + ay * ay)) return;
  const a = (dx * ax + dy * ay) / d,
    b = (dx * ay - dy * ax) / d;
  if (!Number.isFinite(a + b) || !Math.hypot(a, b)) return;
  return (s: Segmento) => ({
    h: s.h,
    x: X + a * (s.x - x) - b * (s.y - y),
    y: Y + b * (s.x - x) + a * (s.y - y),
    dx: a * s.dx - b * s.dy,
    dy: b * s.dx + a * s.dy,
  });
}

const filtrar = (p: Plano, re: RegExp) =>
  p.x.entidades.filter((e) => re.test(e.c) && e.geo).flatMap((e) => segmentos([e.geo!], e.h));

// Registro único para detectar y para exportar. La transformación siempre va
// desde la base insertada de instalaciones hacia la arquitectura.
export type Registro = ReturnType<typeof registros> extends Generator<infer R> ? R : never;

// Un rótulo limita la búsqueda. La transformación se vuelve a medir contra
// los muros de la planta destino, sin copiar el desplazamiento de otro DWG.
export function ajustarEnVentana(arq: Plano, otro: Plano, r: Registro, caja: number[]) {
  const [x, y, u, v] = caja;
  const muros = filtrar(arq, /muro|wall/i).filter(m =>
    m.x >= x && m.x <= u && m.y >= y && m.y <= v);
  const base = segmentos(r.bloque.partes ?? [], r.bloque.h).slice(0, 4000);
  const ajuste = alinear(muros, base, arq, otro, true);
  if (!ajuste || ajuste.puntos.size < 12 || ajuste.escala !== r.escala) return;
  const { escala, tx, ty } = ajuste;
  const w = u - x, h = v - y;
  if (Math.abs(r.xmin * escala + tx - x) > w * .05 ||
      Math.abs(r.xmax * escala + tx - u) > w * .05 ||
      Math.abs(r.ymin * escala + ty - y) > h * .05 ||
      Math.abs(r.ymax * escala + ty - v) > h * .05) return;
  const puntos = [...ajuste.puntos].map(p => p.split(":").map(Number));
  const rango = (i: number) => {
    const valores = puntos.map(p => p[i]);
    return (Math.max(...valores) - Math.min(...valores)) / 10;
  };
  if (rango(0) < .3 * w || rango(1) < .3 * h) return;
  return { ...r, ...ajuste };
}
export function* registros(arq: Plano, san: Plano, puntosManual?: number[]) {
  const muros = filtrar(arq, /muro|wall/i);
  const manual = puntosManual && transformar(puntosManual);
  const redes = !manual && reticulas(arq.x, san.x);
  if (redes) {
    for (const r of redes) {
      const [xmin,ymin,xmax,ymax] = r.ventana;
      const h = "Retícula " + (r.i+1) + " · " + (r.nx+r.ny) + " ejes · " + r.muros + " muros · XY";
      const puntos = new Set(Array.from({length:r.nx+r.ny},(_,i)=>String(i)));
      const cos=Math.cos(r.angulo),sin=Math.sin(r.angulo);
      const rotar=(s:Segmento)=>({...s,x:s.x*cos-s.y*sin,y:s.x*sin+s.y*cos,dx:s.dx*cos-s.dy*sin,dy:s.dx*sin+s.dy*cos});
      yield {escala:r.escala,tx:r.tx,ty:r.ty,puntos,bloque:{h,partes:[] as Geo[]},manual:rotar,directo:false,xmin,ymin,xmax,ymax,red:r};
    }
    return;
  }
  const ejes = (p: Plano) =>
    p.x.entidades
      .filter((e) => /ejes?|grid/i.test(e.c))
      .flatMap((e) => segmentos(e.partes ?? (e.geo ? [e.geo] : []), e.h))
      .slice(0, 4000);
  const ref = ejes(arq),
    origen = ejes(san);
  const compartido = !manual ? alinear(muros, filtrar(san, /muro|wall/i).slice(0, 4000), arq, san) : undefined;
  const ajusteEjes = compartido ?? (!manual && ref.length && origen.length ? alinear(ref, origen, arq, san) : undefined);
  const directo = manual || ajusteEjes;
  const bases = directo
    ? [{ h: manual ? "manual" : compartido ? "muros comunes" : "ejes", partes: [] }]
    : san.x.entidades
        .filter((e) => e.partes?.length && !/formato|viñeta|simbolog|title.?block/i.test(e.c))
        .sort((a, b) => b.partes!.length - a.partes!.length)
        // Al expandir plantas grandes también aparecen fondos de otras vistas.
        // Mantener un presupuesto acotado sin desplazar las plantas menores.
        .slice(0, 12);

  for (const bloque of bases) {
    const base = segmentos(bloque.partes!, bloque.h).slice(0, 4000);
    const ajuste = manual
      ? { escala: 1, tx: 0, ty: 0, puntos: new Set([1, 2]) }
      : (ajusteEjes ?? alinear(muros, base, arq, san));
    if (!ajuste) continue;
    const { escala, tx, ty, puntos } = ajuste;
    const xs = base.flatMap((b) => [b.x, b.x + b.dx]),
      ys = base.flatMap((b) => [b.y, b.y + b.dy]);
    const xmin = Math.min(...xs),
      xmax = Math.max(...xs),
      ymin = Math.min(...ys),
      ymax = Math.max(...ys);
    yield { escala, tx, ty, puntos, bloque, manual, directo, xmin, xmax, ymin, ymax, red:undefined };
  }
}

function cruces(arq: Plano, san: Plano, principal: Plano, puntosManual?: number[]) {
  const muros = filtrar(arq, /muro|wall/i);
  const tubos = filtrar(san, /alcantar|tuber|desag/i).sort((a, b) => Math.hypot(b.dx, b.dy) - Math.hypot(a.dx, a.dy));
  if (!muros.length || !tubos.length) return [];
  const resultados: string[] = [];
  let presupuesto = 2_000_000;
  for (const { escala, tx, ty, puntos, bloque, manual, directo, xmin, xmax, ymin, ymax, red } of registros(arq, san, puntosManual)) {
    const lista: string[] = [];
    for (const original of tubos) {
      const t = manual ? manual(original) : original;
      const dx = t.dx * escala,
        dy = t.dy * escala;
      for (const m of muros) {
        if (--presupuesto < 0) return [...resultados, "Comparación parcial por límite geométrico."];
        const det = dx * m.dy - dy * m.dx;
        if (!det) continue;
        const u = m.x - t.x * escala - tx,
          v = m.y - t.y * escala - ty;
        const a = (u * m.dy - v * m.dx) / det,
          b = (u * dy - v * dx) / det;
        if (!(a > 0 && a < 1 && b > 0 && b < 1)) continue;
        const x = t.x + t.dx * a,
          y = t.y + t.dy * a;
        const uBase=red?x*escala+tx:x, vBase=red?y*escala+ty:y;
        if (!directo && (uBase < xmin || uBase > xmax || vBase < ymin || vBase > ymax)) continue;
        const px = principal === arq ? x * escala + tx : original.x + original.dx * a;
        const py = principal === arq ? y * escala + ty : original.y + original.dy * a;
        lista.push(t.h + " × " + m.h + " en " + px.toFixed(4) + ", " + py.toFixed(4));
        if (lista.length === 18) break;
      }
      if (lista.length >= 18) break;
    }
    if (lista.length)
      resultados.push(
        "Base " +
          bloque.h +
          " → " +
          arq.nombre +
          " (" +
          puntos.size +
          " anclas" +
          (manual ? "" : ", escala ×" + escala) +
          "). Trazo de " +
          san.nombre +
          " × muro, XY del primer plano:\n" +
          lista.slice(0, 18).join("\n"),
      );
  }
  return resultados.length
    ? resultados
    : ["Sin cruces verificables con las bases reconocidas. Comprobar alineación manualmente."];
}

function niveles(p: Plano) {
  const pisos = new Map<string, Set<number>>();
  for (const t of p.x.textos) {
    const m = t.texto.match(/^\s*(\d+)\s*[º°]?\s*PISO\s*(?:NPT\s*)?[+±]\s*(\d+[.,]\d+)/i);
    if (!m) continue;
    const alturas = pisos.get(m[1]) ?? new Set<number>();
    alturas.add(Number(m[2].replace(",", ".")));
    pisos.set(m[1], alturas);
  }
  return pisos;
}

export function compararPlanos(a: Plano, b: Plano, puntos?: number[]) {
  const lineas = [
    "Coordinación entre " +
      a.nombre +
      " y " +
      b.nombre +
      ". Revisar candidatos 2D. No afirmar choque 3D sin cotas absolutas, fundaciones y pasadas.",
  ];
  const segundo = niveles(b);
  for (const [piso, valores] of niveles(a)) {
    const otros = segundo.get(piso);
    if (!otros || valores.size !== 1 || otros.size !== 1) continue;
    const [x] = valores,
      [y] = otros;
    if (x !== y)
      lineas.push(
        "Piso " +
          piso +
          ": " +
          x +
          " frente a " +
          y +
          " m, diferencia " +
          Math.round(Math.abs(x - y) * 1000) +
          " mm. Confirmar referencia común.",
      );
  }
  for (const p of [a, b]) {
    const vistos = new Set<string>();
    for (const t of p.x.textos) {
      const m = t.texto.match(/i\s*=\s*([\d.,]+)\s*%.*?L\s*=\s*([\d.,]+)\s*m\b/i);
      if (!m || vistos.has(m[0])) continue;
      const desnivel = (Number(m[1].replace(",", ".")) * Number(m[2].replace(",", "."))) / 100;
      if (!Number.isFinite(desnivel)) continue;
      vistos.add(m[0]);
      lineas.push(p.nombre + " " + m[0] + " → desnivel relativo " + desnivel.toFixed(3) + " m.");
      if (vistos.size >= 8) break;
    }
  }
  return [...lineas, ...cruces(a, b, a, puntos && [...puntos.slice(4), ...puntos.slice(0, 4)]), ...cruces(b, a, a, puntos)]
    .join("\n")
    .slice(0, 4000);
}
