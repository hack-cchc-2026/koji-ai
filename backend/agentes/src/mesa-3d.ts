import { categoria, paraMesa } from "../../../frontend/web/src/lib/control-3d";
import type { Observacion, Revision } from "./tipos";
import type { Resultado } from "../../../frontend/web/src/lib/clasificar-3d";
import { ErrorPlanoIfc } from "./ifc";
import { ROLES } from "./config";

export function revisionGeometrica(
  proyecto: string,
  usuario: string | null,
  modelo: NonNullable<Revision["modelo3d"]>,
  unidad: string | undefined,
  resultados: Resultado[],
): Revision {
  const probables = resultados.filter(paraMesa);
  if (!probables.length) throw new ErrorPlanoIfc("No hay conflictos probables para la mesa.");
  if (probables.length > 250) throw new ErrorPlanoIfc("Más de 250 conflictos probables. Revisa por sectores.");
  const observaciones = probables.map(({ a, b, posicion, motivo, regla }, i): Observacion => {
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
      categoria3d: categoria(probables[i]),
      titulo:
        (categoria(probables[i]) === "Conflictos 3D" ? "Conflicto 3D" : "Requiere verificación") +
        " · " +
        a.capa +
        " / " +
        b.capa,
      detalle: [
        motivo,
        a.doc.nombre + " · " + a.h,
        b.doc.nombre + " · " + b.h,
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
  const ahora = new Date().toISOString();
  const conflictos = observaciones.filter((o) => o.categoria3d === "Conflictos 3D").length;
  const resumen =
    "Revisión geométrica 3D · " +
    conflictos +
    " conflictos 3D y " +
    (observaciones.length - conflictos) +
    " solapes por verificar. Los candidatos en planta quedan pendientes de cotas. Sin validación normativa.";
  return {
    id: "rev-" + crypto.randomUUID(),
    proyecto_id: proyecto,
    version_id: modelo.docs[0].id,
    version_ids: modelo.docs.map((d) => d.id),
    archivos: modelo.docs.map((d) => d.nombre),
    plano: "Coordinación 3D · " + modelo.docs[0].nombre,
    modelo3d: modelo,
    unidad_ifc: unidad,
    estado: "terminada",
    ronda: 1,
    max_rondas: 1,
    agentes: ROLES.map((rol) => ({
      rol,
      estado: observaciones.some((o) => o.rol === rol) ? "entregó" : "esperando",
      llamadas: 0,
      tokens: 0,
    })),
    mensajes: [
      ...observaciones.map((o, i) => ({
        n: i + 1,
        t: ahora,
        de: o.rol,
        para: "todos" as const,
        tipo: "observacion" as const,
        texto: o.titulo + " · " + o.detalle,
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
    max_tokens: 0,
    creado_por: usuario,
    iniciado_en: ahora,
    terminado_en: ahora,
    vence_en: null,
  };
}
