import type { Resultado } from "./clasificar-3d";
import type { Pieza } from "./solapes-3d";
import type { ChoquesPlano, GrupoChoque } from "../api/archivos-tipos";

export const categorias = ["Conflictos 3D", "Requieren verificación", "Descartados"] as const;
export function estimada(p: Pieza) {
  return (
    p.cotaEstimada === true ||
    (p.cotaEstimada === undefined &&
      (["IFCPIPESEGMENT", "IFCSANITARYTERMINAL", "IFCVALVE"].includes(p.clase) ||
        /(?:altura|cota|elevación) estimada/i.test(p.criterio)))
  );
}
export const volumetrico = (r: Resultado) => !r.soloPlanta && Number.isFinite(r.mm) && r.mm > 0;
export function categoria(p: Resultado) {
  if (!volumetrico(p)) return categorias[2];
  if (p.estado === "Revisar" || p.estado === "Falso positivo probable") return categorias[1];
  if (p.estado === "Conexión directa") {
    // Una boca coincidente no explica dos tuberías superpuestas en todo su recorrido.
    if (
      ![p.a, p.b].some((q) =>
        ["IFCPIPEFITTING", "IFCVALVE", "IFCSANITARYTERMINAL", "IFCDISTRIBUTIONCHAMBERELEMENT"].includes(q.clase),
      )
    )
      return categorias[1];
    return p.mm <= 500 * Math.min(p.a.ancho, p.b.ancho) + 1 ? categorias[2] : categorias[1];
  }
  return p.mm > 0 && !estimada(p.a) && !estimada(p.b) ? categorias[0] : categorias[1];
}
export const paraMesa = (r: Resultado) => categoria(r) !== categorias[2];
export const prioritario = (r: Resultado) => r.estado === "Conflicto probable" && !r.soloPlanta && r.mm > 0;

export type Control = { id: string; nombre: string; datos?: ChoquesPlano };
export type Pendiente = {
  archivo: string;
  version: string;
  grupo: GrupoChoque;
  motivo: string;
  categoria: (typeof categorias)[1] | (typeof categorias)[2];
};
const origen = (id: string, h: string) => JSON.stringify([id, h]);
const par = (a: string, b: string) => JSON.stringify([a, b].sort());
// El detector CAD agrupa varios handles. No inferir una pareja a partir de dos grupos.
export function controlInterno(piezas: Pieza[], resultados: Resultado[], fuentes: Control[]) {
  const avisos: string[] = [],
    pendientes: Pendiente[] = [];
  const indice = new Map<string, Pieza[]>();
  for (const p of piezas) {
    const k = origen(p.doc.id, p.h);
    if (!indice.has(k)) indice.set(k, []);
    indice.get(k)!.push(p);
  }
  const vistos = new Set(resultados.map(({ a, b }) => par(origen(a.doc.id, a.h), origen(b.doc.id, b.h))));
  for (const { id, nombre, datos } of fuentes) {
    if (!datos) {
      avisos.push(nombre + " · Control CAD no disponible.");
      continue;
    }
    if (datos.total > datos.grupos.length)
      avisos.push(nombre + " · Control parcial, " + datos.grupos.length + " de " + datos.total + " grupos.");
    for (const nota of datos.advertencias) avisos.push(nombre + " · " + nota);
    for (const grupo of datos.grupos) {
      const { a, b } = grupo;
      // Excluir referencias gráficas, conservando capas de marcos de puertas y ventanas.
      if (
        [a, b].some((l) =>
          /^(?:[a-z]+[-_ ])?(?:marco|ejes?|grid|title[-_ ]?block|car[aá]tula|formato|vi[nñ]eta)$/i.test(l.capa.trim()),
        )
      )
        continue;
      const unico = [a, b].every((l) => l.elementos === 1 && l.handles.length === 1);
      const x = origen(id, a.handles[0]),
        y = origen(id, b.handles[0]);
      if (unico && vistos.has(par(x, y))) continue;
      const pa = indice.get(x),
        pb = indice.get(y);
      const separado = unico && pa?.length === 1 && pb?.length === 1 && separados(pa[0], pb[0]);
      pendientes.push({
        archivo: nombre,
        version: id,
        grupo,
        categoria: separado ? categorias[2] : categorias[1],
        motivo: separado
          ? "Los intervalos verticales documentados están separados."
          : !unico
            ? "Grupo CAD sin correspondencia individual."
            : !pa || !pb
              ? "Falta representar al menos un elemento en el modelo."
              : "Cruce en planta sin solape 3D acreditado. Verificar cotas y geometría.",
      });
    }
  }
  return { avisos, pendientes };
}
function separados(a: Pieza, b: Pieza) {
  if (
    ![a, b].every(
      (p) => p.clase === "IFCPIPESEGMENT" && p.cotaEstimada === false && p.documentado && p.zFin !== undefined,
    )
  )
    return false;
  const rango = (p: Pieza) => [
    p.base + Math.min(p.z, p.zFin!) - p.ancho / 2,
    p.base + Math.max(p.z, p.zFin!) + p.ancho / 2,
  ];
  const [min, max] = rango(a),
    [lo, hi] = rango(b);
  return max < lo || hi < min;
}
