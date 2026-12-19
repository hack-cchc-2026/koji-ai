// Estudio de proyectos de una empresa (migración 0006_estudios.sql): el agente recorre las carpetas
// de proyectos de una persona (las lee el cliente MCP, p. ej. Claude Code en su computador),
// evalúa la calidad de los datos, junta casos de interferencias resueltas y concluye cómo revisa
// cada disciplina y cómo decide el coordinador. Cada paso queda en la bitácora para mostrar en la
// web (/estudios/<id>) qué se revisó, con qué métricas y con qué evidencia.
//
// Lo usan el MCP (tools estudio_*) y koji-ai-agentes (lectura para la web). La confianza de cada
// criterio la calcula el servidor desde los casos que lo respaldan, no el modelo.
import { ErrorParaModelo, type Env } from "./tools/comun";

type Base = NonNullable<Env["DB"]>;

export const FASES = ["inventario", "calidad", "evidencia", "sintesis", "resultado"] as const;
export type Fase = (typeof FASES)[number];
export type Confianza = "alta" | "media" | "baja";

/** Calidad de los datos de un proyecto, de 0 a 3 por dimensión (rúbrica en el prompt estudiar_proyectos). */
export interface Calidad {
  versiones: number;
  actas: number;
  especificaciones: number;
  trazabilidad: number;
}

export interface ProyectoEstudio {
  nombre: string;
  carpeta: string | null;
  archivos: { planos: number; pdf: number; word: number; planillas: number; otros: number };
  documentos: { versiones_planos: number; actas: number; rdis: number; especificaciones: number; memorias: number };
  disciplinas: string[];
  periodo: string | null;
  calidad: Calidad;
  /** Suma de las cuatro dimensiones (0 a 12). */
  puntaje: number;
  apto: boolean;
  nota: string;
  revisado_en: string;
}

export interface Caso {
  id: string;
  proyecto: string;
  interferencia: string;
  disciplinas: string[];
  cede: string | null;
  como: string;
  motivo: string;
  decidido_por: string | null;
  fuente: string;
  cita: string | null;
  confianza: Confianza;
  registrado_en: string;
}

export type TipoCriterio = "prioridad" | "holgura" | "maniobra_preferida" | "prohibicion" | "otro";

export interface Criterio {
  enunciado: string;
  tipo: TipoCriterio;
  /** Ids de los casos que lo respaldan (solo los que existen). */
  evidencia: string[];
  /** Documentos que lo dicen por escrito (EETT, memorias), sin caso que lo muestre. */
  fuentes: string[];
  soporte_casos: number;
  proyectos: number;
  confianza: Confianza;
}

export interface Perfil {
  disciplina: string;
  resumen: string;
  criterios: Criterio[];
}

export interface Resultado {
  calidad_global: { nivel: "alta" | "media" | "baja" | "insuficiente"; explicacion: string };
  perfiles: Perfil[];
  coordinador: { resumen: string; criterios: Criterio[] };
  patrones: { interferencia: string; resolucion: string; casos: string[] }[];
  limitaciones: string[];
  /** Ids de casos citados en la conclusión que no existían: se descartaron. */
  evidencia_descartada: string[];
}

export interface Evento {
  n: number;
  t: string;
  fase: Fase;
  tipo: "inicio" | "avance" | "proyecto" | "casos" | "conclusion";
  mensaje: string;
  archivos_leidos: number;
}

export interface Estudio {
  id: string;
  nombre: string;
  carpeta: string;
  estado: "en_curso" | "terminado";
  fase: Fase;
  proyectos: ProyectoEstudio[];
  resultado: Resultado | null;
  creado_por: string;
  creado_en: string;
  actualizado_en: string;
  terminado_en: string | null;
}

export interface Metricas {
  proyectos: number;
  aptos: number;
  archivos: number;
  por_tipo: ProyectoEstudio["archivos"];
  documentos: ProyectoEstudio["documentos"];
  archivos_leidos: number;
  casos: number;
  casos_por_disciplina: Record<string, number>;
  cesiones: { cede: string; ante: string; veces: number }[];
  calidad_promedio: Calidad | null;
  criterios: number;
  criterios_por_confianza: Record<Confianza, number>;
  duracion_s: number | null;
}

export interface EstudioDetalle extends Estudio {
  eventos: Evento[];
  casos: Caso[];
  metricas: Metricas;
}

// ─── Entradas (lo que manda el agente) ─────────────────────────────────────────

export type ProyectoEntrada = Omit<ProyectoEstudio, "puntaje" | "revisado_en" | "carpeta" | "periodo"> & {
  carpeta?: string;
  periodo?: string;
};
export type CasoEntrada = Omit<Caso, "id" | "registrado_en" | "decidido_por" | "cita" | "cede"> & {
  cede?: string;
  decidido_por?: string;
  cita?: string;
};
export interface CriterioEntrada {
  enunciado: string;
  tipo: TipoCriterio;
  evidencia?: string[];
  fuentes?: string[];
}
export interface ConclusionEntrada {
  calidad_global: Resultado["calidad_global"];
  perfiles: { disciplina: string; resumen: string; criterios: CriterioEntrada[] }[];
  coordinador: { resumen: string; criterios: CriterioEntrada[] };
  patrones: { interferencia: string; resolucion: string; casos: string[] }[];
  limitaciones: string[];
}

// ─── Cálculos puros ─────────────────────────────────────────────────────────────

/** Alta: 3 o más casos en 2 o más proyectos. Media: 2 casos. Baja: 1 caso o solo documentos. */
export function confianzaDe(casos: number, proyectos: number): Confianza {
  if (casos >= 3 && proyectos >= 2) return "alta";
  if (casos >= 2) return "media";
  return "baja";
}

/** Criterio con su soporte calculado desde los casos registrados. */
export function respaldar(c: CriterioEntrada, casos: Map<string, Caso>, descartada: Set<string>): Criterio {
  const ids = [...new Set(c.evidencia ?? [])];
  const evidencia = ids.filter((id) => casos.has(id));
  for (const id of ids) if (!casos.has(id)) descartada.add(id);
  const proyectos = new Set(evidencia.map((id) => casos.get(id)!.proyecto)).size;
  return {
    enunciado: c.enunciado,
    tipo: c.tipo,
    evidencia,
    fuentes: c.fuentes ?? [],
    soporte_casos: evidencia.length,
    proyectos,
    confianza: confianzaDe(evidencia.length, proyectos),
  };
}

export function metricasDe(e: Estudio, eventos: Evento[], casos: Caso[]): Metricas {
  const sumar = <K extends string>(claves: readonly K[], de: (p: ProyectoEstudio) => Record<K, number>) =>
    Object.fromEntries(claves.map((k) => [k, e.proyectos.reduce((s, p) => s + (de(p)[k] ?? 0), 0)])) as Record<K, number>;
  const por_tipo = sumar(["planos", "pdf", "word", "planillas", "otros"] as const, (p) => p.archivos);
  const documentos = sumar(["versiones_planos", "actas", "rdis", "especificaciones", "memorias"] as const, (p) => p.documentos);

  const casos_por_disciplina: Record<string, number> = {};
  const cesiones = new Map<string, number>();
  for (const c of casos) {
    for (const d of c.disciplinas) casos_por_disciplina[d] = (casos_por_disciplina[d] ?? 0) + 1;
    if (!c.cede) continue;
    for (const ante of c.disciplinas.filter((d) => d !== c.cede)) {
      const k = `${c.cede}|${ante}`;
      cesiones.set(k, (cesiones.get(k) ?? 0) + 1);
    }
  }

  const n = e.proyectos.length;
  const calidad_promedio = n
    ? (Object.fromEntries(
        (["versiones", "actas", "especificaciones", "trazabilidad"] as const).map((k) => [k, Math.round((e.proyectos.reduce((s, p) => s + p.calidad[k], 0) / n) * 10) / 10]),
      ) as unknown as Calidad)
    : null;

  const criterios = e.resultado ? [...e.resultado.perfiles.flatMap((p) => p.criterios), ...e.resultado.coordinador.criterios] : [];
  const criterios_por_confianza = { alta: 0, media: 0, baja: 0 };
  for (const c of criterios) criterios_por_confianza[c.confianza]++;

  return {
    proyectos: n,
    aptos: e.proyectos.filter((p) => p.apto).length,
    archivos: Object.values(por_tipo).reduce((a, b) => a + b, 0),
    por_tipo,
    documentos,
    archivos_leidos: eventos.reduce((s, ev) => s + ev.archivos_leidos, 0),
    casos: casos.length,
    casos_por_disciplina,
    cesiones: [...cesiones].map(([k, veces]) => ({ cede: k.split("|")[0], ante: k.split("|")[1], veces })).sort((a, b) => b.veces - a.veces),
    calidad_promedio,
    criterios: criterios.length,
    criterios_por_confianza,
    duracion_s: e.terminado_en ? Math.round((Date.parse(e.terminado_en) - Date.parse(e.creado_en)) / 1000) : null,
  };
}

// ─── D1 ──────────────────────────────────────────────────────────────────────────

interface FilaEstudio extends Omit<Estudio, "proyectos" | "resultado"> {
  proyectos: string;
  resultado: string | null;
}
interface FilaCaso extends Omit<Caso, "disciplinas"> {
  disciplinas: string;
}

const aEstudio = (f: FilaEstudio): Estudio => ({ ...f, proyectos: JSON.parse(f.proyectos), resultado: f.resultado ? JSON.parse(f.resultado) : null });
const aCaso = (f: FilaCaso): Caso => ({ ...f, disciplinas: JSON.parse(f.disciplinas) });
const ahora = () => new Date().toISOString();
const corto = () => crypto.randomUUID().slice(0, 8);

export class RegistroEstudios {
  constructor(private readonly db?: Base) {}

  private base(): Base {
    if (!this.db) throw new ErrorParaModelo("El MCP no está conectado a la base de datos (falta el binding DB).");
    return this.db;
  }

  async listar(): Promise<Estudio[]> {
    const { results } = await this.base().prepare(`SELECT * FROM estudios ORDER BY creado_en DESC LIMIT 50`).bind().all<FilaEstudio>();
    return results.map(aEstudio);
  }

  async leer(id: string): Promise<Estudio> {
    const f = await this.base().prepare(`SELECT * FROM estudios WHERE id = ?`).bind(id).first<FilaEstudio>();
    if (!f) throw new ErrorParaModelo(`No existe el estudio "${id}". Empieza uno con estudio_iniciar.`);
    return aEstudio(f);
  }

  async detalle(id: string): Promise<EstudioDetalle> {
    const e = await this.leer(id);
    const db = this.base();
    const [{ results: eventos }, { results: casos }] = await Promise.all([
      db.prepare(`SELECT n, t, fase, tipo, mensaje, archivos_leidos FROM estudio_eventos WHERE estudio_id = ? ORDER BY n`).bind(id).all<Evento>(),
      db.prepare(`SELECT * FROM estudio_casos WHERE estudio_id = ? ORDER BY rowid`).bind(id).all<FilaCaso>(),
    ]);
    const lista = casos.map(aCaso);
    return { ...e, eventos, casos: lista, metricas: metricasDe(e, eventos, lista) };
  }

  async iniciar(nombre: string, carpeta: string, creadoPor: string): Promise<Estudio> {
    const id = `est-${corto()}`;
    const t = ahora();
    await this.base()
      .prepare(`INSERT INTO estudios (id, nombre, carpeta, estado, fase, proyectos, creado_por, creado_en, actualizado_en) VALUES (?, ?, ?, 'en_curso', 'inventario', '[]', ?, ?, ?)`)
      .bind(id, nombre, carpeta, creadoPor, t, t)
      .run();
    await this.evento(id, "inventario", "inicio", `Empieza el estudio de "${carpeta}".`, 0);
    return this.leer(id);
  }

  /** Bitácora: un paso del agente. Cambia la fase del estudio si se indica otra. */
  async avance(id: string, fase: Fase, mensaje: string, archivosLeidos: number): Promise<Estudio> {
    const e = await this.abierto(id);
    if (fase !== e.fase) await this.base().prepare(`UPDATE estudios SET fase = ?, actualizado_en = ? WHERE id = ?`).bind(fase, ahora(), id).run();
    await this.evento(id, fase, "avance", mensaje, archivosLeidos);
    return this.leer(id);
  }

  /** Agrega o reemplaza (por nombre) un proyecto con su inventario y su calidad de datos. */
  async proyecto(id: string, p: ProyectoEntrada): Promise<ProyectoEstudio> {
    const e = await this.abierto(id);
    const calidad = Object.fromEntries(
      (["versiones", "actas", "especificaciones", "trazabilidad"] as const).map((k) => [k, Math.max(0, Math.min(3, Math.round(p.calidad[k])))]),
    ) as unknown as Calidad;
    const nuevo: ProyectoEstudio = {
      ...p,
      carpeta: p.carpeta ?? null,
      periodo: p.periodo ?? null,
      calidad,
      puntaje: calidad.versiones + calidad.actas + calidad.especificaciones + calidad.trazabilidad,
      revisado_en: ahora(),
    };
    const proyectos = [...e.proyectos.filter((x) => x.nombre !== p.nombre), nuevo];
    await this.base().prepare(`UPDATE estudios SET proyectos = ?, actualizado_en = ? WHERE id = ?`).bind(JSON.stringify(proyectos), ahora(), id).run();
    const total = Object.values(p.archivos).reduce((a, b) => a + b, 0);
    await this.evento(
      id,
      e.fase,
      "proyecto",
      `${p.nombre}: ${total} archivos, calidad ${nuevo.puntaje}/12, ${p.apto ? "apto para concluir" : "no apto"}. ${p.nota}`.trim(),
      0,
    );
    return nuevo;
  }

  /** Registra casos de interferencias resueltas. El proyecto tiene que estar registrado. */
  async casos(id: string, casos: CasoEntrada[]): Promise<Caso[]> {
    const e = await this.abierto(id);
    const nombres = new Set(e.proyectos.map((p) => p.nombre));
    const ajenos = [...new Set(casos.map((c) => c.proyecto).filter((p) => !nombres.has(p)))];
    if (ajenos.length) {
      throw new ErrorParaModelo(`Registra primero estos proyectos con estudio_registrar_proyecto: ${ajenos.join(", ")}. Usa el mismo nombre.`);
    }
    const t = ahora();
    const nuevos: Caso[] = casos.map((c) => ({
      ...c,
      id: `caso-${corto()}`,
      cede: c.cede ?? null,
      decidido_por: c.decidido_por ?? null,
      cita: c.cita ? c.cita.slice(0, 400) : null,
      registrado_en: t,
    }));
    const db = this.base();
    for (const c of nuevos) {
      await db
        .prepare(
          `INSERT INTO estudio_casos (id, estudio_id, proyecto, interferencia, disciplinas, cede, como, motivo, decidido_por, fuente, cita, confianza, registrado_en)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(c.id, id, c.proyecto, c.interferencia, JSON.stringify(c.disciplinas), c.cede, c.como, c.motivo, c.decidido_por, c.fuente, c.cita, c.confianza, c.registrado_en)
        .run();
    }
    const porProyecto = [...new Set(nuevos.map((c) => c.proyecto))].join(", ");
    await this.evento(id, e.fase === "inventario" || e.fase === "calidad" ? "evidencia" : e.fase, "casos", `${nuevos.length} casos nuevos (${porProyecto}).`, 0);
    return nuevos;
  }

  /** Cierra el estudio con las conclusiones; el soporte y la confianza salen de los casos. */
  async concluir(id: string, c: ConclusionEntrada): Promise<EstudioDetalle> {
    await this.abierto(id);
    const { results } = await this.base().prepare(`SELECT * FROM estudio_casos WHERE estudio_id = ?`).bind(id).all<FilaCaso>();
    const casos = new Map(results.map((f) => [f.id, aCaso(f)]));
    const descartada = new Set<string>();
    const resultado: Resultado = {
      calidad_global: c.calidad_global,
      perfiles: c.perfiles.map((p) => ({ disciplina: p.disciplina, resumen: p.resumen, criterios: p.criterios.map((x) => respaldar(x, casos, descartada)) })),
      coordinador: { resumen: c.coordinador.resumen, criterios: c.coordinador.criterios.map((x) => respaldar(x, casos, descartada)) },
      patrones: c.patrones.map((p) => {
        for (const id of p.casos) if (!casos.has(id)) descartada.add(id);
        return { ...p, casos: p.casos.filter((id) => casos.has(id)) };
      }),
      limitaciones: c.limitaciones,
      evidencia_descartada: [],
    };
    resultado.evidencia_descartada = [...descartada];
    const t = ahora();
    await this.base()
      .prepare(`UPDATE estudios SET resultado = ?, estado = 'terminado', fase = 'resultado', actualizado_en = ?, terminado_en = ? WHERE id = ?`)
      .bind(JSON.stringify(resultado), t, t, id)
      .run();
    const n = resultado.perfiles.reduce((s, p) => s + p.criterios.length, 0) + resultado.coordinador.criterios.length;
    await this.evento(id, "resultado", "conclusion", `Conclusiones: ${resultado.perfiles.length} perfiles de disciplina y ${n} criterios.`, 0);
    return this.detalle(id);
  }

  private async abierto(id: string): Promise<Estudio> {
    const e = await this.leer(id);
    if (e.estado !== "en_curso") throw new ErrorParaModelo(`El estudio "${id}" ya terminó. Empieza otro con estudio_iniciar.`);
    return e;
  }

  private async evento(id: string, fase: Fase, tipo: Evento["tipo"], mensaje: string, archivosLeidos: number): Promise<void> {
    await this.base()
      .prepare(`INSERT INTO estudio_eventos (estudio_id, t, fase, tipo, mensaje, archivos_leidos) VALUES (?, ?, ?, ?, ?, ?)`)
      .bind(id, ahora(), fase, tipo, mensaje, archivosLeidos)
      .run();
  }
}
