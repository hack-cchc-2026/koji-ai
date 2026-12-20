import { registros, type Registro } from "./coordinacion";
import { aMetros } from "./expediente";
import { ErrorPlanoIfc, federar, geometria } from "./federacion";
import { cabecera, estructura, num, texto } from "./ifc";
import type { PlanoExtraccion } from "./tipos";

type Documento = { id: string; nombre: string };
type Plano = Documento & { x: PlanoExtraccion };

// La retícula fija escalas relativas. Para estimar la unidad física exigimos
// varias puertas independientes y consenso entre sus radios de apertura.
export function unidadProyecto(x: PlanoExtraccion, manual?: string) {
  if (manual) return { unidad: manual, motivo: "Selección manual" };
  const radios = new Map<string, number>();
  for (const e of x.entidades) {
    if (!/puerta|door/i.test(e.c)) continue;
    for (const g of e.partes?.length ? e.partes : e.geo ? [e.geo] : []) {
      if (g.k !== "a" || !(g.r > 0)) continue;
      const giro = (g.a1 - g.a0 + 2 * Math.PI) % (2 * Math.PI);
      if (Math.abs(giro - Math.PI / 2) <= Math.PI / 6) radios.set(g.c.join(","), g.r);
    }
  }
  if (radios.size >= 6 && ["mm", "cm", "m"].includes(x.unidades)) {
    for (const unidad of ["mm", "cm", "m"]) {
      const f = aMetros(unidad)!;
      const votos = [...radios.values()].filter(r => r * f >= 0.55 && r * f <= 1.35).length;
      if (votos >= radios.size * 0.9)
        return { unidad, motivo: `Estimación por radios de puertas (${votos}/${radios.size})` };
    }
  }
  return { unidad: x.unidades, motivo: "Unidad declarada sin evidencia suficiente para corregirla" };
}
function* trazos(x: PlanoExtraccion) {
  for (const e of x.entidades) {
    for (const g of e.partes?.length ? e.partes : e.geo ? [e.geo] : []) {
      const p = geometria(g, (x, y) => [x, y]);
      if (p?.k === "p" && p.p.length >= 4 && p.p.every(Number.isFinite)) yield { e, p };
    }
  }
}

// Comparar vectores relativos al origen de cada bloque. Así se distinguen niveles
// repetidos cuando otro DWG sí trae una base identificada para cada planta.
function firma(r: Registro) {
  const lineas = new Set<string>();
  for (const g of r.bloque.partes ?? []) {
    if (g.k !== "l") continue;
    lineas.add(g.p.map((v, i) => Math.round((v - (i % 2 ? r.ymin : r.xmin)) * r.escala * 10)).join(","));
  }
  return lineas;
}
function destino(r: Registro) {
  if(r.red)return "reticula-"+r.red.j;
  return r.directo ? "directo" : [r.xmin * r.escala + r.tx, r.ymin * r.escala + r.ty].map(Math.round).join(",");
}
type Patron = { lineas: Set<string>; x: number; y: number; destino: string };
function porPatron(r: Registro, patrones: Patron[]) {
  const lineas = firma(r);
  const candidatos = patrones.filter((p) => {
    const total = Math.min(lineas.size, p.lineas.size);
    if (total < 30) return false;
    let comunes = 0;
    for (const l of p.lineas) if (lineas.has(l)) comunes++;
    return comunes >= total * 0.95;
  });
  if (new Set(candidatos.map((c) => c.destino)).size !== 1) return;
  const p = candidatos[0];
  return { ...r, tx: p.x - r.xmin * r.escala, ty: p.y - r.ymin * r.escala };
}
// Ambos exportadores usan los mismos destinos. Un resultado pendiente se
// reevalúa después de registrar las demás vistas, sin retener sus DWG.
export class BasesProyecto {
  private patrones: Patron[] = [];
  resolver(a: Plano, b: Plano, segunda = false) {
    const bases = [...registros(a, b)];
    if (segunda)
      return bases.map(r => porPatron(r, this.patrones)).filter((r): r is Registro => !!r);
    if (new Set(bases.map(destino)).size !== bases.length) return;
    for (const r of bases)
      if (!r.directo && !r.red)
        this.patrones.push({
          lineas: firma(r),
          x: r.xmin * r.escala + r.tx,
          y: r.ymin * r.escala + r.ty,
          destino: destino(r),
        });
    return bases;
  }
}
// Se escribe por lotes para no retener el STEP ni todas las extracciones en el Worker.
export async function* proyectoIfc(
  id: string,
  nombre: string,
  docs: Documento[],
  leer: (id: string) => Promise<PlanoExtraccion>,
  unidad?: string,
  anclas = new Map<string, number[]>(),
) {
  if (!docs.length || new Set(docs.map((d) => d.id)).size !== docs.length)
    throw new ErrorPlanoIfc("Se requieren versiones distintas.");
  const a = { ...docs[0], x: await leer(docs[0].id) };
  const seleccion = unidadProyecto(a.x, unidad);
  const f = aMetros(seleccion.unidad) ?? 0;
  if (!f) throw new ErrorPlanoIfc("Indica la unidad del plano principal.");
  const { w, g, contexto, piso, lPiso, colocar, pset, textoLargo } = estructura(
    { id, plano: "Referencias CAD 2D" },
    nombre,
  );
  const add = (s: string) => w.agregar(s);
  const vaciar = () => w.lineas.splice(0).join("\n") + "\n";
  yield cabecera({ id }).join("\n") + "\n" + vaciar();
  let serie = 0;
  function* vista(
    d: Documento,
    x: PlanoExtraccion,
    titulo: string,
    escala: number,
    ox: number,
    oy: number,
    dx: number,
    dy: number,
    grupo: string,
    capa = (c: string) => c,
  ) {
    const ids: string[] = [];
    let curvas: string[] = [],
      handles: string[] = [],
      actual = "";
    function lote() {
      if (!curvas.length) return;
      const clave = "cad-" + ++serie;
      const forma = add("IFCSHAPEREPRESENTATION(" + contexto + ",'Annotation','Curve3D',(" + curvas.join(",") + "))");
      const rep = add("IFCPRODUCTDEFINITIONSHAPE($,$,(" + forma + "))");
      const ref = add(
        "IFCANNOTATION(" +
          g(clave) +
          ",$," +
          texto((titulo + " / " + d.nombre + " / " + actual).slice(0, 255)) +
          ",$,$," +
          colocar(lPiso) +
          "," +
          rep +
          ")",
      );
      ids.push(ref);
      pset(
        clave,
        "Koji_ReferenciaCAD",
        [ref],
        [
          ["Archivo", textoLargo(d.nombre)],
          ["Version", textoLargo(d.id)],
          ["Capa", textoLargo(actual)],
          ["Vista", textoLargo(titulo)],
          ["Handles", textoLargo(handles.join(","))],
        ],
      );
      curvas = [];
      handles = [];
    }
    const capas = new Map<string, PlanoExtraccion["entidades"]>();
    for (const e of x.entidades) {
      const c = capa(e.c);
      if (!capas.has(c)) capas.set(c, []);
      capas.get(c)!.push(e);
    }
    for (const [c, entidades] of capas) {
      actual = c;
      for (const { e, p } of trazos({ ...x, entidades })) {
        const pts: string[] = [];
        for (let i = 0; i < p.p.length; i += 2) {
          const pt = "(" + num((p.p[i] - ox) * escala + dx) + "," + num((p.p[i + 1] - oy) * escala + dy) + ",0.)";
          if (pt !== pts.at(-1)) pts.push(pt);
        }
        if (pts.length < 2) continue;
        if (p.cerrada && pts.at(-1) !== pts[0]) pts.push(pts[0]);
        const lista = add("IFCCARTESIANPOINTLIST3D((" + pts.join(",") + "))");
        curvas.push(add("IFCINDEXEDPOLYCURVE(" + lista + ",$,$)"));
        handles.push(e.h);
        if (curvas.length >= 256) {
          lote();
          yield vaciar();
        }
      }
      lote();
      yield vaciar();
    }
    if (!ids.length) throw new ErrorPlanoIfc("Sin trazos válidos en " + d.nombre);
    const k = "vista-" + serie;
    add("IFCRELASSIGNSTOGROUP(" + g(k) + ",$,$,$,(" + ids.join(",") + "),$," + grupo + ")");
    add("IFCRELCONTAINEDINSPATIALSTRUCTURE(" + g("p-" + k) + ",$,$,$,(" + ids.join(",") + ")," + piso + ")");
    pset(
      k,
      "Koji_Vista",
      [...ids],
      [
        ["OrigenCAD", textoLargo(JSON.stringify([ox, oy]))],
        ["Factor", "IFCREAL(" + escala.toExponential(14).replace("e", "E") + ")"],
        ["Desplazamiento", textoLargo(JSON.stringify([dx, dy]))],
        ["UnidadDeclarada", textoLargo(x.unidades)],
      ],
    );
    yield vaciar();
  }
  const grupos = docs.map((d) => add("IFCGROUP(" + g("doc-" + d.id) + ",$," + texto(d.nombre) + ",$,$)"));
  const decisiones: string[] = docs.map((_, i) => i ? "Referencia independiente por evidencia insuficiente o ambigua" : "Base del proyecto");
  const registro = new BasesProyecto(),
    pendientes: number[] = [];
  const dibujadas = new Set<string>();
  let origen: number[] | undefined;
  function* superponer(i: number, b: Plano, bases: Registro[]) {
    if (!bases.length && !anclas.has(b.id)) return;
    let par;
    try {
      par = federar({ unidad_ifc: seleccion.unidad, puntos: anclas.get(b.id) }, a, b, anclas.has(b.id) ? undefined : bases);
    } catch (e) {
      if (e instanceof ErrorPlanoIfc && !anclas.has(b.id)) return;
      throw e;
    }
    decisiones[i] = anclas.has(b.id) ? "Dos puntos manuales" : bases.map(r => {
      const metodo = r.red ? `Retícula con ${r.red.nx + r.red.ny} ejes y ${r.red.muros} muros`
        : `${r.directo ? r.bloque.h : "Bloque"} con ${r.puntos.size} puntos`;
      return `${metodo}, escala relativa ${Number(r.escala.toPrecision(10))}`;
    }).join(" / ");
    origen ??= par.x.limites!;
    const [ox, oy] = origen;
    for (const n of [0, i]) {
      const entidades = par.x.entidades.filter((e) => {
        if (par.fuentes.get(e.c)?.version !== docs[n].id) return false;
        if (n !== 0) return true;
        const k = e.h + JSON.stringify(e.geo);
        if (dibujadas.has(k)) return false;
        dibujadas.add(k);
        return true;
      });
      if (!entidades.length) continue;
      yield* vista(
        docs[n],
        { ...par.x, entidades },
        "Plantas alineadas",
        f,
        ox,
        oy,
        140,
        0,
        grupos[n],
        (c) => par.fuentes.get(c)!.base + " / " + par.fuentes.get(c)!.capa,
      );
    }
  }

  for (const [i, d] of docs.entries()) {
    const b = i ? { ...d, x: await leer(d.id) } : a;
    let xmin = Infinity,
      ymin = Infinity,
      xmax = -Infinity,
      ymax = -Infinity;
    for (const { p } of trazos(b.x))
      for (let j = 0; j < p.p.length; j += 2) {
        xmin = Math.min(xmin, p.p[j]);
        ymin = Math.min(ymin, p.p[j + 1]);
        xmax = Math.max(xmax, p.p[j]);
        ymax = Math.max(ymax, p.p[j + 1]);
      }
    const tam = Math.max(xmax - xmin, ymax - ymin);
    if (!(tam > 0)) throw new ErrorPlanoIfc("Sin geometría en " + d.nombre);
    yield* vista(
      d,
      b.x,
      "Lámina sin escala de obra",
      40 / tam,
      xmin,
      ymin,
      45 * (i % 3),
      45 * Math.floor(i / 3),
      grupos[i],
    );
    if (!i) continue;
    if (anclas.has(d.id)) {
      yield* superponer(i, b, []);
      continue;
    }
    const bases = registro.resolver(a, b);
    if (!bases) {
      pendientes.push(i);
      continue;
    }
    yield* superponer(i, b, bases);
  }
  // Segunda pasada solo para los planos ambiguos, independiente del orden de subida.
  for (const i of pendientes) {
    const b = { ...docs[i], x: await leer(docs[i].id) };
    const bases = registro.resolver(a, b, true) ?? [];
    yield* superponer(i, b, bases);
  }
  grupos.forEach((grupo, i) => pset("decision-" + i, "Muzubi_Coordinacion", [grupo], [
    ["AlineacionXY", textoLargo(decisiones[i])],
    ["UnidadBaseDeclarada", textoLargo(a.x.unidades)],
    ["UnidadBaseAplicada", textoLargo(seleccion.unidad)],
    ["CriterioUnidad", textoLargo(seleccion.motivo)],
  ]));
  yield vaciar() + "ENDSEC;\nEND-ISO-10303-21;\n";
}
