import { ejeRectangular } from "./paso-muro";
import { redAgua, redDesague, capaArtefactos } from "./capas-sanitarias";
import { alturaNpt, pisos } from "./losas-3d";
import { leerArtefactos, registrarContorno } from "./terminales-3d";
import { aMetros } from "./expediente";
import { ErrorPlanoIfc, federar } from "./federacion";
import { BasesProyecto, unidadProyecto } from "./proyecto-ifc";
import { escribirSolidos } from "./solidos-ifc";
import type { PlanoExtraccion } from "./tipos";

export const disciplinas = ["arquitectura", "estructura", "agua", "alcantarillado"] as const;
export type Disciplina = (typeof disciplinas)[number];
export type Documento3d = { id: string; nombre: string; rol: Disciplina };
export type Tramo = {
  anchoCAD?: number;
  doc: Documento3d;
  capa: string;
  h: string;
  x: number;
  y: number;
  u: number;
  v: number;
};
import { contornos, recoger, type Planta } from "./evidencia-3d";
const muro = /muro|wall|tabiq|partition/i;

// El título puede quedar fuera de la huella. Solo aplica a una vista federada única.
export function rangoTipo(textos: PlanoExtraccion["textos"]): number[] {
  const titulos = textos.map((t) => t.texto.trim()).filter((t) => /^(?:planta|piso)\s+tipo\b/i.test(t));
  if (titulos.length !== 1) return [];
  const rango = titulos[0].match(
    /^(?:planta|piso)\s+tipo\s+(?:pisos|niveles)\s+(\d{1,2})\s*(?:al?|hasta|[-–])\s*(\d{1,2})(?:\s*[·•\-–]?\s*esc(?:ala)?\.?\s*1\s*:\s*\d+)?$/i,
  );
  if (!rango) return [];
  const desde = Number(rango[1]),
    hasta = Number(rango[2]);
  if (!desde || hasta <= desde || hasta - desde >= 20 || pisos(textos).size) return [];
  return Array.from({ length: hasta - desde + 1 }, (_, i) => desde + i);
}

export function entrepiso(textos: PlanoExtraccion["textos"], manual?: number) {
  if (manual !== undefined) {
    if (!Number.isFinite(manual) || manual < 2 || manual > 6)
      throw new ErrorPlanoIfc("La altura entre pisos debe estar entre 2 y 6 m.");
    return { altura: manual, criterio: "Altura ingresada por el usuario" };
  }
  return alturaNpt(textos);
}

function admite(rol: Disciplina, c: string) {
  if (rol === "alcantarillado" && /^T[-_](alcant|sanit|sewer|desag)/i.test(c)) return false;
  if (/cota|texto|text|simbolog|detalle|isom[eé]tr|refuer|\bref\b|eje|elect|enchuf|cable|canaliz/i.test(c))
    return false;
  if (rol === "arquitectura") return muro.test(c);
  if (rol === "estructura") return /muro|wall|viga|beam/i.test(c);
  if (capaArtefactos.test(c)) return false;
  if (rol === "agua") return /agua|water|tuber|\b[AC]F\b|\bACS?\b/i.test(c) || redAgua.test(c);
  return redDesague.test(c) || /sanit|tuber|dren/i.test(c);
}

export async function* modelo3d(
  id: string,
  nombre: string,
  docs: Documento3d[],
  leer: (v: string) => Promise<PlanoExtraccion>,
  unidad?: string,
  altura?: number,
  anclas = new Map<string, number[]>(),
  geometria = false,
  contornosEstructurales = true,
  ruta?: import("./ruta-agua").Ruta | import("./ruta-agua").Ruta[],
  cambios?: import("./actualizar-ifc").Cambio[],
  trazos?: Tramo[][],
) {
  if (
    docs.length !== 4 ||
    docs[0].rol !== "arquitectura" ||
    new Set(docs.map((d) => d.id)).size !== 4 ||
    !disciplinas.every((rol) => docs.some((d) => d.rol === rol)) ||
    docs.some((d) => /el[eé]ctri|alumbrado|empalme|canalizaci[oó]n/i.test(d.nombre))
  )
    throw new ErrorPlanoIfc("Selecciona cuatro planos distintos de arquitectura, estructura, agua y alcantarillado.");
  const a = { ...docs[0], x: await leer(docs[0].id) };
  const seleccion = unidadProyecto(a.x, unidad),
    f = aMetros(seleccion.unidad);
  if (!f) throw new ErrorPlanoIfc("Indica la unidad de arquitectura.");
  const alto = entrepiso(a.x.textos, altura);
  if (altura === undefined) alto.criterio += " · " + a.nombre + " (" + a.id + ")";
  const registro = new BasesProyecto(),
    plantas: Planta[] = [],
    pendientes: Documento3d[] = [];
  const perfiles = contornos(docs[0], a.x, f);
  let total = 0;
  for (const segunda of [false, true]) {
    for (const doc of segunda ? pendientes : docs.slice(1)) {
      const b = { ...doc, x: await leer(doc.id) },
        puntos = anclas.get(doc.id);
      const ajustes = puntos ? [undefined] : registro.resolver(a, b, segunda);
      if (!ajustes) {
        pendientes.push(doc);
        continue;
      }
      if (!ajustes.length || ajustes.length > 12)
        throw new ErrorPlanoIfc("Sin ajuste inequívoco para " + doc.nombre + ". Revisa los puntos comunes.");
      const originales = new Map(b.x.entidades.map((e) => [e.h, e]));

      for (const r of ajustes) {
        const par = federar({ unidad_ifc: seleccion.unidad, puntos }, a, b, r ? [r] : undefined);
        const elementos = par.x.entidades.filter((e) => {
          const fuente = par.fuentes.get(e.c)!;
          return fuente.version === a.id && admite("arquitectura", fuente.capa) && e.b;
        });
        if (!elementos.length)
          throw new ErrorPlanoIfc("No se encontraron muros de arquitectura en la vista de " + doc.nombre);
        const x = Math.min(...elementos.map((e) => e.b![0])),
          y = Math.min(...elementos.map((e) => e.b![1]));
        const u = Math.max(...elementos.map((e) => e.b![2])),
          v = Math.max(...elementos.map((e) => e.b![3]));
        const ancho = (u - x) * f,
          fondo = (v - y) * f;
        if (Math.max(ancho, fondo) > 500 || Math.max(ancho, fondo) < 1)
          throw new ErrorPlanoIfc("Extensión de planta incompatible. Revisa la unidad de arquitectura.");
        let planta = plantas.find(
          (p) =>
            Math.hypot(p.x - x, p.y - y) * f < 0.05 &&
            Math.abs(p.ancho - ancho) < 0.05 &&
            Math.abs(p.fondo - fondo) < 0.05,
        );
        const nueva = !planta;
        if (!planta) {
          const tipo = a.x.textos.some(
            (t) => /^(?:PISO|PLANTA)\s+TIPO\b/i.test(t.texto.trim()) && t.x >= x && t.x <= u && t.y >= y && t.y <= v,
          );
          planta = { x, y, ancho, fondo, tipo, tramos: [], marcas: [], rotulos: [] };
          const numeros = pisos(a.x.textos.filter((t) => t.x >= x && t.x <= u && t.y >= y && t.y <= v));
          if (tipo) planta.nivelesTipo = [...numeros].filter(([, cotas]) => cotas.size === 1).map(([n]) => n);
          if (numeros.size === 1) {
            const [numero, cotas] = Array.from(numeros.entries())[0];
            if (cotas.size === 1) {
              planta.numero = numero;
              const fuera = a.x.textos.filter((t) => t.x < x || t.x > u || t.y < y || t.y > v);
              planta.numeroUnico = !pisos(fuera).has(numero);
            }
          }
          planta.artefactos = leerArtefactos(planta, a.x, docs[0], f);
          plantas.push(planta);
        }
        if (doc.rol === "estructura") {
          if (r) perfiles.push(...contornos(doc, b.x, r.escala * f));
        }
        recoger(planta, b.x, doc, r, puntos, f, alto.altura);
        for (const e of par.x.entidades) {
          const fuente = par.fuentes.get(e.c)!,
            base = fuente.version === a.id;
          if (base && !nueva) continue;
          const d = base ? docs[0] : doc,
            g = e.geo;
          if (g?.k !== "p") continue;
          if (
            (d.rol === "agua" || d.rol === "alcantarillado") &&
            g.cerrada &&
            /^(LWPOLYLINE|POLYLINE(?:2D|3D)?)$/.test(originales.get(e.h)?.t ?? "")
          )
            registrarContorno(planta, d, fuente.capa, e.h, g.p, f);
          if (!admite(d.rol, fuente.capa)) continue;
          // Los símbolos de válvulas, cotas y accesorios no son ejes de tubería.
          if (!base && !/^(LINE|LWPOLYLINE|POLYLINE(?:2D|3D)?)$/.test(originales.get(e.h)?.t ?? "")) continue;
          const tubo = d.rol === "agua" || d.rol === "alcantarillado";
          if (tubo && g.cerrada) continue;
          const original = originales.get(e.h)?.geo;
          if (
            contornosEstructurales &&
            d.rol === "estructura" &&
            muro.test(fuente.capa) &&
            !/beam|viga/i.test(fuente.capa) &&
            g.cerrada &&
            original?.k === "p" &&
            original.cerrada
          ) {
            const eje = ejeRectangular(g.p.map((q, i) => (q - (i % 2 ? planta.y : planta.x)) * f));
            if (eje) {
              if (++total > 10000)
                throw new ErrorPlanoIfc("Demasiados segmentos para el modelo 3D. Divide por sectores.");
              planta.tramos.push({ ...eje, doc: d, capa: fuente.capa, h: e.h });
              continue;
            }
          }
          for (let j = 2; j < g.p.length + (g.cerrada ? 2 : 0); j += 2) {
            const k = j % g.p.length;
            const t = {
              doc: d,
              capa: fuente.capa,
              h: e.h,
              x: (g.p[j - 2] - planta.x) * f,
              y: (g.p[j - 1] - planta.y) * f,
              u: (g.p[k] - planta.x) * f,
              v: (g.p[k + 1] - planta.y) * f,
            };
            if (Math.hypot(t.x - t.u, t.y - t.v) < (tubo ? 0.02 : 0.25)) continue;
            if (++total > 10000)
              throw new ErrorPlanoIfc("Demasiados segmentos para el modelo 3D. Divide por sectores.");
            planta.tramos.push(t);
          }
        }
      }
    }
  }
  // Solo apilar vistas equivalentes cuando se distingue una planta tipo.
  plantas.sort((a, b) => Number(a.tipo) - Number(b.tipo));
  if (plantas.length > 1) {
    const [p, q] = plantas;
    if (
      plantas.length !== 2 ||
      p.tipo === q.tipo ||
      Math.abs(p.ancho - q.ancho) > 0.1 ||
      Math.abs(p.fondo - q.fondo) > 0.1
    )
      throw new ErrorPlanoIfc(
        "Las vistas no definen una base y una planta tipo compatibles. Separa las plantas antes de exportar.",
      );
    const firma = (t: Tramo) => [t.x, t.y, t.u, t.v].map((n) => Math.round(n * 100)).join(",");
    const arq = (t: Tramo) => t.doc.rol === "arquitectura";
    const ref = new Set(p.tramos.filter(arq).map(firma));
    const comunes = new Set(
      q.tramos
        .filter(arq)
        .map(firma)
        .filter((k) => ref.has(k)),
    );
    if (comunes.size < 12 || comunes.size < ref.size * 0.35)
      throw new ErrorPlanoIfc("Sin suficientes muros comunes para apilar las plantas.");
  }
  if (plantas.length === 1) {
    const numeros = rangoTipo(a.x.textos);
    if (numeros.length) {
      const original = plantas[0];
      alto.criterio +=
        " · Repetición inferida del título de arquitectura, pisos " +
        numeros.join(", ") +
        ". Especialidades repetidas por hipótesis.";
      plantas.length = 0;
      for (const numero of numeros)
        plantas.push({ ...structuredClone(original), tipo: true, numero, numeroUnico: true });
    }
  }
  if (trazos) for (const p of plantas) trazos.push(p.tramos.map(t => ({...t})));
  yield* escribirSolidos(id, nombre, docs, plantas, alto, seleccion, perfiles, geometria, ruta, cambios);
}
