import { categoria, paraMesa, volumetrico } from "../../../frontend/web/src/lib/control-3d";
// Reutilizar el mismo motor geométrico puro y las reglas de la revisión interactiva.
import { revisar, type Resultado } from "../../../frontend/web/src/lib/clasificar-3d";
import type { Pieza } from "../../../frontend/web/src/lib/solapes-3d";
import { ErrorPlanoIfc, guidIfc } from "./ifc";

const mm = (v: number) => Math.round(v * 1000);
const porPar = (r: Resultado) => [r.a.guid, r.b.guid].sort().join("/");
const abierto = paraMesa;

// Las coordenadas Z son locales a la planta. No agrupar por mera semejanza de
// nombres o por coincidencia de handles, que cambian entre copias de una planta.
function firma(p: Pieza) {
  return JSON.stringify([
    p.doc.id,
    p.doc.rol,
    p.clase,
    p.tipo,
    p.color,
    p.capa,
    ...[p.x, p.y, p.u, p.v, p.z, p.zFin ?? p.z, p.ancho, p.alto].map(mm),
    p.perfil?.flat().map(mm),
    p.puertos?.flat().map(mm),
    p.redes,
    p.reservas?.map((r) => [r.x, r.y, r.radio ?? 0, r.ancho ?? 0, r.fondo ?? 0].map(mm)),
  ]);
}

export function agruparPatrones(datos: Resultado[]) {
  const resultados = datos.filter(volumetrico);
  const conjuntos = new Map<string, Resultado[]>(),
    firmas = new Map<Pieza, string>();
  const de = (p: Pieza) => {
    if (!firmas.has(p)) firmas.set(p, firma(p));
    return firmas.get(p)!;
  };
  const abiertos = resultados.filter(abierto);
  for (const r of abiertos) {
    if (r.a.nivel !== r.b.nivel) continue;
    const k = JSON.stringify([r.estado, r.regla, Math.round(r.mm), [de(r.a), de(r.b)].sort()]);
    if (!conjuntos.has(k)) conjuntos.set(k, []);
    conjuntos.get(k)!.push(r);
  }
  const asignacion = new Map<Resultado, string>();
  const patrones = [];
  for (const [k, miembros] of conjuntos) {
    if (miembros.length < 2 || new Set(miembros.map((r) => r.a.nivel)).size !== miembros.length) continue;
    miembros.sort((a, b) => a.a.nivel - b.a.nivel);
    const id = guidIfc("patron-v1/" + k);
    for (const r of miembros) asignacion.set(r, id);
    patrones.push({
      id,
      estado: miembros[0].estado,
      regla: miembros[0].regla,
      miembros: miembros.map((r) => ({ nivel: r.a.nivel, par: porPar(r) })),
    });
  }
  patrones.sort((a, b) => a.id.localeCompare(b.id));
  return {
    resumen: {
      pares: resultados.length,
      abiertos: abiertos.length,
      patrones: patrones.length,
      agrupados: asignacion.size,
      individuales: abiertos.length - asignacion.size,
      casos: abiertos.length - asignacion.size + patrones.length,
    },
    patrones,
    pares: resultados.map(({ a, b, ...resto }, i) => ({
      ...resto,
      categoria: categoria(resultados[i]),
      par: porPar(resultados[i]),
      patron: asignacion.get(resultados[i]) ?? null,
      handleA: a.h,
      handleB: b.h,
      versionA: a.doc.id,
      versionB: b.doc.id,
      a: a.guid,
      b: b.guid,
      nivelA: a.nivel,
      nivelB: b.nivel,
    })),
  };
}

export async function analizarSolidos(datos: AsyncIterable<string>) {
  let json = "";
  for await (const parte of datos) {
    json += parte;
    if (json.length > 12_000_000)
      throw new ErrorPlanoIfc("El modelo supera el límite de revisión agrupada. Divide por sectores.");
  }
  const piezas: Pieza[] = JSON.parse(json);
  try {
    return { piezas, elementos: piezas.length, resultados: revisar(piezas).filter(volumetrico) };
  } catch (e) {
    throw new ErrorPlanoIfc(e instanceof Error ? e.message : "No se pudo revisar el modelo.");
  }
}

export async function revisarPatrones(datos: AsyncIterable<string>) {
  const { elementos, resultados } = await analizarSolidos(datos);
  return { elementos, ...agruparPatrones(resultados) };
}
