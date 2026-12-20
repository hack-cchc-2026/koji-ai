import { comprobarPaso } from "./paso-muro";
import { categoria, paraMesa, prioritario, type controlInterno } from "../../../frontend/web/src/lib/control-3d";
import type { Observacion, Revision } from "./tipos";
import type { Resultado } from "../../../frontend/web/src/lib/clasificar-3d";
import { ErrorPlanoIfc } from "./ifc";
import { LIMITES, ROLES } from "./config";

export function revisionGeometrica(
  proyecto: string,
  usuario: string | null,
  modelo: NonNullable<Revision["modelo3d"]>,
  unidad: string | undefined,
  resultados: Resultado[],
  control: ReturnType<typeof controlInterno> = { pendientes: [], avisos: [] },
  recalculo = false,
): Revision {
  const abiertos = resultados.filter(paraMesa);
  const observaciones = abiertos.map(({ a, b, posicion, motivo, regla }, i): Observacion => {
    if (!posicion || !posicion.every(Number.isFinite))
      throw new ErrorPlanoIfc("Falta la posición IFC de una observación.");
    return {
      id: "bim-" + (i + 1),
      rol: [a, b].some(
        (p) => p.doc.rol === "agua" || p.doc.rol === "alcantarillado" || p.clase === "IFCSANITARYTERMINAL",
      )
        ? "sanitario"
        : "arquitecto",
      ronda: 1,
      categoria3d: categoria(abiertos[i]),
      titulo:
        (categoria(abiertos[i]) === "Conflictos 3D"
          ? "Conflicto 3D"
          : prioritario(abiertos[i])
            ? "Prioritario · verificar elevación"
            : "Requiere verificación") +
        " · " +
        regla +
        " · " +
        a.capa +
        " / " +
        b.capa,
      detalle: [
        abiertos[i].soloPlanta
          ? "Solo proyección en planta."
          : "Profundidad de separación de los sólidos de " + abiertos[i].mm.toFixed(1) + " mm.",
        comprobarPaso(a,b),
        motivo,
        a.doc.rol + " · " + a.h + " · nivel " + (a.nivel + 1) + ". " + a.criterio,
        b.doc.rol + " · " + b.h + " · nivel " + (b.nivel + 1) + ". " + b.criterio,
        "Regla " + regla + ". Verificar cotas y geometría estimada.",
      ].join(" "),
      severidad: "media",
      norma: null,
      ubicacion: null,
      respuestas: [],
      posicion,
      elementos: [a, b].map((p) => ({ guid: p.guid, clase: p.clase, handle: p.h })),
    };
  });
  for (const p of control.pendientes) {
    if (p.categoria === "Descartados") continue;
    const { a, b, punto } = p.grupo;
    observaciones.push({
      controlCAD: { doc: p.version, handles: [...a.handles, ...b.handles] },
      id: "cad-" + (observaciones.length + 1),
      rol: [a, b].some((l) => l.disciplina === "sanitaria") ? "sanitario" : "arquitecto",
      ronda: 1,
      categoria3d: "Requieren verificación",
      titulo: "Control CAD · " + a.capa + " / " + b.capa,
      detalle: [
        p.motivo,
        modelo.docs.find((d) => d.id === p.version)?.rol ?? "Plano",
        "Referencias CAD",
        a.handles.join(", "),
        "/",
        b.handles.join(", "),
        "Punto en coordenadas del dibujo",
        punto.join(", "),
      ].join(" "),
      severidad: "media",
      norma: null,
      ubicacion: null,
      respuestas: [],
    });
  }
  if (!observaciones.length && !recalculo)
    throw new ErrorPlanoIfc("No hay hallazgos abiertos para la mesa. " + control.avisos.join(" "));
  const ahora = new Date().toISOString();
  const conflictos = observaciones.filter((o) => o.categoria3d === "Conflictos 3D").length;
  const resumen =
    "Revisión geométrica 3D · " +
    conflictos +
    " conflictos 3D y " +
    (observaciones.length - conflictos) +
    " hallazgos por verificar. Inventario preliminar. Consulta a los especialistas por hallazgo antes de decidir. " +
    control.avisos.join(" ");
  return {
    id: "rev-" + crypto.randomUUID(),
    proyecto_id: proyecto,
    version_id: modelo.docs[0].id,
    version_ids: modelo.docs.map((d) => d.id),
    archivos: modelo.docs.map((d) => d.nombre),
    plano: "Coordinación 3D",
    modelo3d: modelo,
    unidad_ifc: unidad,
    estado: "terminada",
    ronda: 1,
    max_rondas: 1,
    agentes: ROLES.map((rol) => ({
      rol,
      estado: "esperando",
      llamadas: 0,
      tokens: 0,
    })),
    mensajes: [
      ...observaciones.map((o, i) => ({
        n: i + 1,
        t: ahora,
        de: "orquestador" as const,
        para: "todos" as const,
        tipo: "observacion" as const,
        texto: o.titulo,
        ref: o.id,
      })),
      {
        n: observaciones.length + 1,
        t: ahora,
        de: "orquestador",
        para: "todos",
        tipo: "resumen",
        texto: resumen,
        ref: null,
      },
    ],
    observaciones,
    resumen,
    tokens: 0,
    max_tokens: LIMITES.max_tokens_revision,
    creado_por: usuario,
    iniciado_en: ahora,
    terminado_en: ahora,
    vence_en: null,
  };
}
