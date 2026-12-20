import { aguaCaliente } from "./capas-sanitarias";
import type { Pieza } from "./solidos-ifc";
import type { Planta, Marca } from "./evidencia-3d";
import { ErrorPlanoIfc } from "./federacion";
type XY = { x: number; y: number };
type Nodo = XY & { z: number; marca?: Marca; cruz?: boolean; extremos: Extremo[] };
type Extremo = { p: Pieza; fin: boolean; nivel: number; dir: number[] };
const distancia = (a: XY, b: XY) => Math.hypot(a.x - b.x, a.y - b.y);
function proyectar(t: XY & { u: number; v: number }, q: XY) {
  const dx = t.u - t.x,
    dy = t.v - t.y;
  const a = Math.max(0, Math.min(1, ((q.x - t.x) * dx + (q.y - t.y) * dy) / (dx * dx + dy * dy)));
  const p = { x: t.x + a * dx, y: t.y + a * dy };
  return { ...p, a, d: distancia(q, p) };
}
function evidencia(pl: Planta, t: XY & { u: number; v: number }) {
  const fin = { x: t.u, y: t.v },
    l = distancia(t, fin);
  const camara = (q: XY) => pl.marcas.some((m) => m.tipo === "camara" && distancia(q, m) <= m.diametro! / 2 + 0.005);
  const inicio = camara(t),
    final = camara(fin);
  const valores = new Set<number>(),
    dn = new Set<number>();
  for (const r of pl.rotulos) {
    if (r.rol !== "alcantarillado" || proyectar(t, r).d > 0.35) continue;
    const nota = r.texto.match(
      /(?:i|pend(?:iente)?\.?)\s*[:=]?\s*(\d+(?:[.,]\d+)?)\s*%.*?L\s*[:=]\s*(\d+(?:[.,]\d+)?)\s*m/i,
    );
    if (!nota) continue;
    const valor = Number(nota[1].replace(",", ".")) / 100,
      longitud = Number(nota[2].replace(",", "."));
    if (!(valor > 0 && valor <= 0.15 && Math.abs(longitud - l) <= Math.min(0.45, 0.06 * longitud))) continue;
    valores.add(valor);
    const d = r.texto.match(/(?:PVC|DN|Ø)\s*(\d{2,3})\s*(?:mm|\b)/i);
    if (d && +d[1] >= 40 && +d[1] <= 315) dn.add(+d[1]);
  }
  return {
    camara: inicio || final,
    entreCamaras: inicio && final,
    dn,
    pendiente: valores.size === 1 && dn.size <= 1 ? [...valores][0] * (Number(inicio) - Number(final)) : 0,
    rotulado: valores.size === 1,
  };
}
// Solo prolongar dos extremos libres enfrentados, con correspondencia recíproca.
function cerrarBrechas(tubos: Pieza[]) {
  const puntos = tubos.flatMap((t) => [
    { x: t.x, y: t.y, dx: t.x - t.u, dy: t.y - t.v, t, fin: false },
    { x: t.u, y: t.v, dx: t.u - t.x, dy: t.v - t.y, t, fin: true },
  ]);
  const libres = puntos.filter(
    (a) => !tubos.some((t) => t !== a.t && t.color === a.t.color && t.z === a.t.z && proyectar(t, a).d < 0.002),
  );
  const mira = (a: (typeof libres)[number], b: (typeof libres)[number]) =>
    (b.x - a.x) * a.dx + (b.y - a.y) * a.dy > 0.998 * distancia(a, b) * Math.hypot(a.dx, a.dy);
  const parejas = libres.map((a) =>
    puntos.filter(
      (b) =>
        a.t !== b.t &&
        a.t.color === b.t.color &&
        a.t.z === b.t.z &&
        distancia(a, b) <= Math.min(0.03, a.t.ancho, b.t.ancho) &&
        mira(a, b) &&
        mira(b, a),
    ),
  );
  for (const [i, a] of libres.entries()) {
    const [b] = parejas[i];
    if (parejas[i].length !== 1 || parejas[libres.indexOf(b)]?.length !== 1) continue;
    const x = (a.x + b.x) / 2,
      y = (a.y + b.y) / 2;
    if (a.fin) {
      a.t.u = x;
      a.t.v = y;
    } else {
      a.t.x = x;
      a.t.y = y;
    }
    a.t.criterio += " Continuidad axial inferida.";
  }
}
export function conectar(plantas: Planta[], listas: Pieza[][], altura: number) {
  const nodos = new Map<string, Nodo[]>();
  const buscar = (color: string, q: XY, z: number) => {
    const k = color + "/" + Math.round(z * 1000);
    const grupo = nodos.get(k) ?? [];
    const previo = grupo.find((n) => distancia(n, q) < 0.002);
    if (previo) return previo;
    const n: Nodo = { x: q.x, y: q.y, z, extremos: [] };
    grupo.push(n);
    nodos.set(k, grupo);
    return n;
  };
  const aristas: { a: Nodo; b: Nodo; p: Pieza; dz: number }[] = [];
  const pendienteIndicada = new Set<Nodo>();
  const enlaces = new Map<Nodo, Set<Nodo>>();
  const unir = (p: Pieza, nivel: number, a: Nodo, b: Nodo, pendiente = 0) => {
    const v = [b.x - a.x, b.y - a.y, b.z - a.z],
      l = Math.hypot(...v);
    if (l < 0.002) return;
    if (enlaces.get(a)?.has(b) || enlaces.get(b)?.has(a)) return;
    if (!enlaces.has(a)) enlaces.set(a, new Set());
    enlaces.get(a)!.add(b);
    if (enlaces.size > 6000) throw new ErrorPlanoIfc("Demasiadas conexiones hidráulicas.");
    aristas.push({ a, b, p, dz: pendiente * distancia(a, b) });
    p.alto = l;
    p.puertos = [];
    a.extremos.push({ p, nivel, fin: false, dir: v.map((d) => d / l) });
    b.extremos.push({ p, nivel, fin: true, dir: v.map((d) => -d / l) });
    listas[nivel].push(p);
  };
  const bajantes = plantas.map((pl) => pl.marcas.filter((m) => m.tipo === "bajante"));
  const pares: [Marca, Marca][] = [];
  if (bajantes.length === 2) {
    const cerca = (m: Marca, i: number) =>
      bajantes[i].filter((n) => distancia(m, n) < 0.08 && Math.abs(m.diametro! - n.diametro!) < 0.012);
    for (const a of bajantes[0]) {
      const b = cerca(a, 1);
      if (b.length === 1 && cerca(b[0], 0).length === 1) pares.push([a, b[0]]);
    }
  }
  for (const [i, pl] of plantas.entries()) {
    const tubos = listas[i].filter((t) => t.clase === "IFCPIPESEGMENT");
    if ((pl.externos?.length ?? 0) > 1600) throw new ErrorPlanoIfc("Demasiados trazos exteriores.");
    for (const t of pl.externos ?? []) {
      const e = evidencia(pl, t);
      if (e.camara && e.rotulado && (e.dn.size === 1 || (e.entreCamaras && !e.dn.size)))
        tubos.push({
          ...t,
          clase: "IFCPIPESEGMENT",
          color: "saneamiento",
          z: -0.18,
          ancho: ([...e.dn][0] ?? 110) / 1000,
          alto: distancia(t, { x: t.u, y: t.v }),
          criterio: "Colector exterior por cámara y rótulo. Verificar diámetro, sentido y cota.",
        });
    }
    if (tubos.length > 1600) throw new ErrorPlanoIfc("Divide la red hidráulica en sectores más pequeños.");
    cerrarBrechas(tubos);
    listas[i] = listas[i].filter((t) => t.clase !== "IFCPIPESEGMENT");
    const cortes = tubos.map((t) => {
      const extremo = (q: XY) => {
        const cerca =
          t.color === "saneamiento"
            ? pares.map((par) => par[i]).filter((m) => distancia(m, q) <= m.diametro! * 0.55)
            : [];
        return buscar(t.color, cerca.length === 1 ? cerca[0] : q, t.z + i * altura);
      };
      return [extremo(t), extremo({ x: t.u, y: t.v })];
    });
    // Solo un extremo sobre un eje permite deducir una derivación.
    for (const [j, t] of tubos.entries()) {
      for (const [k, s] of tubos.entries()) {
        if (j === k || s.color !== t.color || s.z !== t.z) continue;
        for (let extremo = 0; extremo < 2; extremo++) {
          const q = cortes[k][extremo];
          const { a, d } = proyectar(t, q);
          if (d < 0.002 && a > 0 && a < 1) cortes[j].push(q);
        }
      }
    }
    // Un cruce interior solo se conecta con un rótulo explícito y dos ejes inequívocos.
    for (const r of pl.rotulos) {
      if (!/^\s*(?:cruz|cruceta)(?:\s+(?:de\s+)?4\s+v[ií]as)?\s*$/i.test(r.texto)) continue;
      const candidatos = tubos
        .map((t, j) => ({ t, j }))
        .filter(({ t }) => t.doc.rol === r.rol && proyectar(t, r).d < 0.02);
      if (candidatos.length !== 2) continue;
      const [{ t: a, j }, { t: b, j: k }] = candidatos;
      if (a.doc.id !== b.doc.id || a.color !== b.color || a.z !== b.z || a.ancho !== b.ancho) continue;
      const ux = a.u - a.x,
        uy = a.v - a.y,
        vx = b.u - b.x,
        vy = b.v - b.y;
      if (Math.abs(ux * vx + uy * vy) > 1e-5 * Math.hypot(ux, uy) * Math.hypot(vx, vy)) continue;
      const f = ((b.x - a.x) * vy - (b.y - a.y) * vx) / (ux * vy - uy * vx);
      const q = { x: a.x + f * ux, y: a.y + f * uy };
      if (
        !(distancia(r, q) < 0.02) ||
        proyectar(b, q).d > 1e-6 ||
        [...cortes[j], ...cortes[k]].some((n) => distancia(n, q) <= a.ancho) ||
        pl.marcas.some((m) => distancia(m, q) <= a.ancho)
      )
        continue;
      const n = buscar(a.color, q, i * altura + a.z);
      n.cruz = true;
      cortes[j].push(n);
      cortes[k].push(n);
    }
    for (const m of pl.marcas) {
      if (m.tipo !== "reduccion" && m.tipo !== "valvula") continue;
      const opciones = tubos
        .map((t, j) => ({ t, j, q: proyectar(t, m) }))
        .filter(
          ({ t, q }) =>
            t.doc.rol === "agua" &&
            q.d < 0.015 &&
            ((!aguaCaliente.test(m.capa) && !/fr[ií]a/i.test(m.capa)) ||
              t.color === (aguaCaliente.test(m.capa) ? "caliente" : "fria")),
        )
        .sort((a, b) => a.q.d - b.q.d);
      const mejor = opciones[0];
      if (
        !mejor ||
        opciones.some(
          (o) => o.q.d < mejor.q.d + 0.002 && (o.t.color !== mejor.t.color || distancia(o.q, mejor.q) > 0.002),
        )
      )
        continue;
      const n = buscar(mejor.t.color, mejor.q, i * altura + mejor.t.z);
      n.marca = m;
      cortes[mejor.j].push(n);
    }
    for (const [j, t] of tubos.entries()) {
      const ns = [...new Set(cortes[j])].sort((a, b) => proyectar(t, a).a - proyectar(t, b).a);
      const { dn: diametros, pendiente } =
        t.color === "saneamiento" ? evidencia(pl, t) : { dn: new Set<number>(), pendiente: 0 };
      for (let k = 1; k < ns.length; k++) {
        const a = ns[k - 1],
          b = ns[k],
          p = { ...t, x: a.x, y: a.y, u: b.x, v: b.y };
        if (distancia(a, b) < 0.002) continue;
        const dn = new Set(diametros);
        for (const r of pl.rotulos) {
          if (r.rol !== t.doc.rol || proyectar(p, r).d > 0.18) continue;
          const m = r.texto.match(/(?:PPR|PVC|DN)\s*[Øø]?\s*(\d{2,3})(?=mm|\b)/i);
          if (m && +m[1] >= 15 && +m[1] <= 315) dn.add(+m[1]);
        }
        if (dn.size === 1) {
          p.ancho = [...dn][0] / 1000;
          p.criterio = "Diámetro inferido por rótulo cercano. Cota estimada, pendiente sin verificar.";
        }
        if (pl.rotulos.some((r) => r.rol === t.doc.rol && r.texto.includes("%") && proyectar(p, r).d <= 0.35))
          pendienteIndicada.add(a);
        unir(p, i, a, b, pendiente);
      }
    }
  }
  // Resolver diferencias de cota en cada componente antes de orientar puertos y bajantes.
  const vecinos = new Map<Nodo, { n: Nodo; dz: number }[]>();
  for (const { a, b, dz } of aristas) {
    if (!vecinos.has(a)) vecinos.set(a, []);
    if (!vecinos.has(b)) vecinos.set(b, []);
    vecinos.get(a)!.push({ n: b, dz });
    vecinos.get(b)!.push({ n: a, dz: -dz });
  }
  // Solo cotas de eje explícitamente relativas al NPT local y con un único nodo candidato.
  const cotas = new Map<Nodo, number[]>();
  for (const [i, pl] of plantas.entries())
    for (const r of pl.rotulos) {
      const dato = r.texto.match(
        /^\s*cota\s+(?:de\s+)?eje\s*[:=]\s*([+-]?\d+(?:[.,]\d+)?)\s*(mm|cm|m)\s*(?:s\/|sobre\s+|respecto\s+(?:al?\s+)?)?N\.?P\.?T\.?\s*$/i,
      );
      if (!dato) continue;
      const h = Number(dato[1].replace(",", ".")) / { mm: 1000, cm: 100, m: 1 }[dato[2].toLowerCase()]!;
      if (Math.abs(h) > altura) continue;
      const opciones = [...vecinos.keys()].filter(
        (q) => distancia(q, r) < 0.08 && q.extremos.some((e) => e.nivel === i && e.p.doc.rol === r.rol),
      );
      if (opciones.length !== 1) continue;
      const q = opciones[0];
      if (!cotas.has(q)) cotas.set(q, []);
      cotas.get(q)!.push(h + i * altura);
    }
  const anclados = new Set<Nodo>();
  const interpolados = new Set<Nodo>();
  const vistos = new Set<Nodo>(),
    conflictos = new Set<Nodo>();
  for (const raiz of vecinos.keys()) {
    if (vistos.has(raiz)) continue;
    const offsets = new Map([[raiz, 0]]);
    let conflicto = false;
    for (const [q, h] of offsets) {
      vistos.add(q);
      for (const { n, dz } of vecinos.get(q)!) {
        if (!offsets.has(n)) offsets.set(n, h + dz);
        else if (Math.abs(offsets.get(n)! - h - dz) > 0.001) conflicto = true;
      }
    }
    // Una alineación recta sin derivaciones admite una pendiente entre cotas de eje.
    // No sobrescribir pendientes de proyecto ni extrapolar fuera de las dos cotas.
    const nodosRed = [...offsets.keys()];
    const extremos = nodosRed.filter((n) => vecinos.get(n)!.length === 1);
    if (
      !conflicto &&
      extremos.length === 2 &&
      extremos.every((n) => cotas.get(n)?.length === 1) &&
      nodosRed.every(
        (n) => vecinos.get(n)!.length <= 2 && offsets.get(n) === 0 && !n.marca && !pendienteIndicada.has(n),
      )
    ) {
      const [a, b] = extremos,
        z = cotas.get(a)![0],
        dz = cotas.get(b)![0] - z;
      const l = distancia(a, b),
        eje = { x: a.x, y: a.y, u: b.x, v: b.y };
      if (
        Math.abs(dz) > 0.002 &&
        Math.abs(dz) <= 0.15 * l &&
        nodosRed.every((n) => {
          const q = proyectar(eje, n);
          return q.d < 0.001 && (cotas.get(n) ?? []).every((h) => Math.abs(h - z - q.a * dz) <= 0.002);
        })
      ) {
        for (const n of nodosRed) {
          n.z = z + proyectar(eje, n).a * dz;
          anclados.add(n);
          interpolados.add(n);
        }
        continue;
      }
    }
    const max = Math.max(...offsets.values());
    const bases = [...offsets].flatMap(([q, h]) => (cotas.get(q) ?? []).map((z) => z - h));
    if (bases.length && Math.max(...bases) - Math.min(...bases) > 0.002) conflicto = true;
    for (const [n, h] of offsets) {
      if (conflicto) conflictos.add(n);
      else if (bases.length) {
        n.z = bases[0] + h;
        anclados.add(n);
      } else n.z += h - max;
    }
  }
  // Una pendiente documentada propaga la referencia. Un tramo sin pendiente
  // conocida no transmite certeza a las ramas que dependen de él.
  const respaldados = new Set([...cotas.keys()].filter((n) => anclados.has(n)));
  for (const n of respaldados) for (const e of vecinos.get(n)!) if (e.dz) respaldados.add(e.n);
  for (const { a, b, p, dz } of aristas) {
    p.cotaEstimada = !interpolados.has(a) && !(respaldados.has(a) && respaldados.has(b));
    if (conflictos.has(a)) p.criterio += " Desniveles incompatibles. Verificar.";
    else if (dz)
      p.criterio =
        "Pendiente " +
        Number(((100 * Math.abs(dz)) / distancia(a, b)).toFixed(4)) +
        "% por rótulo y longitud. Sentido hacia cámara inferido. Cota base estimada.";
    if (interpolados.has(a))
      p.criterio = "Pendiente interpolada entre dos cotas de eje NPT en alineación recta. Verificar continuidad.";
    else if (anclados.has(a))
      p.criterio =
        "Elevación propagada desde cota de eje respecto al NPT. " +
        (dz
          ? "Pendiente " + Number(((100 * Math.abs(dz)) / distancia(a, b)).toFixed(4)) + "% hacia cámara inferida."
          : "Pendiente sin verificar.");
  }
  const fuente = listas[0].find((t) => t.color === "saneamiento");
  if (fuente)
    for (const [a, b] of pares) {
      const p: Pieza = {
        ...fuente,
        h: a.h,
        capa: a.capa,
        ancho: a.diametro!,
        criterio: "Bajante inferida por círculos coincidentes entre plantas. Símbolo superior " + b.h,
      };
      unir(p, 0, buscar(p.color, a, -0.18), buscar(p.color, b, altura - 0.18));
    }
  for (const { a, b, p } of aristas) {
    const v = [b.x - a.x, b.y - a.y, b.z - a.z];
    p.alto = Math.hypot(...v);
    if (p.alto < 0.002) throw new ErrorPlanoIfc("Cotas incompatibles en bajante.");
    a.extremos.find((e) => e.p === p)!.dir = v.map((d) => d / p.alto);
    b.extremos.find((e) => e.p === p)!.dir = v.map((d) => -d / p.alto);
  }
  for (const grupo of nodos.values())
    for (const n of grupo) {
      const es = n.extremos;
      if (!es.length) continue;
      const { nivel, p } = es[0],
        marca = n.marca;
      const diam = Math.max(...es.map((e) => e.p.ancho));
      const recta = es.length === 2 && es[0].dir.reduce((s, d, k) => s + d * es[1].dir[k], 0) < -0.999;
      const tipo =
        marca?.tipo === "valvula"
          ? "ISOLATING"
          : es.length >= 3
            ? "JUNCTION"
            : marca?.tipo === "reduccion"
              ? "TRANSITION"
              : es.length === 1
                ? null
                : !recta
                  ? "BEND"
                  : es.some((e) => e.p.ancho !== diam)
                    ? "TRANSITION"
                    : null;
      // Un tramo corto limita el recorte de su boca, no el diámetro de toda la pieza.
      const sanitario = p.color === "saneamiento" && !!tipo && tipo !== "ISOLATING";
      const nominal = tipo ? Math.min(diam * 0.8, ...es.map((e) => e.p.alto * 0.28)) : 0;
      const radio = sanitario ? Math.max(diam / 2, nominal) : nominal;
      // Incluso con un accesorio en cada extremo se conserva el 10 % del tramo.
      const recorte = (longitud: number) => (sanitario ? Math.min(radio, longitud * 0.45) : radio);
      const corto = sanitario && es.some((e) => recorte(e.p.alto) < radio);
      const acc: Pieza | undefined = tipo
        ? {
            ...p,
            x: n.x,
            y: n.y,
            u: n.x,
            v: n.y,
            z: n.z - nivel * altura - radio,
            alto: 2 * radio,
            ancho: 2 * radio,
            clase: tipo === "ISOLATING" ? "IFCVALVE" : "IFCPIPEFITTING",
            tipo,
            h: marca?.h ?? p.h,
            capa: marca?.capa ?? p.capa,
            criterio:
              (marca ? "Símbolo CAD" : n.cruz ? "Cruz por rótulo CAD y cuatro ramales" : "Unión inferida de extremos") +
              " con envolvente estimada." +
              (sanitario && radio > nominal ? " Diámetro mínimo según el mayor tubo conectado." : "") +
              (corto ? " Boca interior por tramo corto. Verificar longitud de montaje." : ""),
            puertos: [],
          }
        : undefined;
      if (acc) listas[nivel].push(acc);
      for (const e of es) {
        const corte = recorte(e.p.alto);
        const x = n.x + corte * e.dir[0],
          y = n.y + corte * e.dir[1],
          z = n.z + corte * e.dir[2];
        if (e.fin) {
          e.p.u = x;
          e.p.v = y;
          e.p.zFin = z - e.nivel * altura;
        } else {
          e.p.x = x;
          e.p.y = y;
          e.p.z = z - e.nivel * altura;
        }
        e.p.puertos!.push([x, y, z - e.nivel * altura]);
        acc?.puertos!.push([x, y, z - nivel * altura]);
      }
      if (acc && es.length === 1)
        acc.puertos!.push([
          n.x - radio * es[0].dir[0],
          n.y - radio * es[0].dir[1],
          n.z - radio * es[0].dir[2] - nivel * altura,
        ]);
    }
  // Las cámaras pueden recibir tuberías a distintas cotas. Conservar cada boca.
  for (const [i, pl] of plantas.entries()) {
    const camaras: Marca[] = [];
    for (const m of pl.marcas.filter((m) => m.tipo === "camara").sort((a, b) => b.diametro! - a.diametro!)) {
      if (!camaras.some((c) => distancia(c, m) < 0.005)) camaras.push(m);
    }
    const bocas = new Map<Marca, [number, number, number][]>();
    for (const grupo of nodos.values())
      for (const n of grupo) {
        if (n.extremos.length !== 1) continue;
        const e = n.extremos[0];
        if (e.nivel !== i || e.p.color !== "saneamiento" || n.marca) continue;
        const cerca = camaras.filter((m) => distancia(n, m) <= m.diametro! / 2 + 0.005);
        if (cerca.length !== 1) continue;
        const m = cerca[0];
        if (!bocas.has(m)) bocas.set(m, []);
        bocas.get(m)!.push([n.x, n.y, n.z - i * altura]);
      }
    const base = listas[i].find((t) => t.color === "saneamiento");
    if (base)
      for (const [m, puertos] of bocas) {
        const z = Math.min(...puertos.map((q) => q[2])) - 0.1;
        if (z >= 0) continue;
        listas[i].push({
          ...base,
          clase: "IFCDISTRIBUTIONCHAMBERELEMENT",
          tipo: "INSPECTIONCHAMBER",
          capa: m.capa,
          h: m.h,
          x: m.x,
          y: m.y,
          u: m.x,
          v: m.y,
          z,
          alto: -z,
          ancho: m.diametro!,
          puertos,
          criterio:
            "Cámara inferida por contorno y extremos. Tapa y fondo estimados. Verificar cotas de emplazamiento.",
        });
      }
  }
  for (const lista of listas)
    for (const p of lista) if (p.clase === "IFCPIPESEGMENT") p.alto = Math.hypot(p.u - p.x, p.v - p.y, p.zFin! - p.z);
}
