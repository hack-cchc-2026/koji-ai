import { revisarCAD } from "../relectura-cad";
import { leerControlCAD } from "../expediente";
import { sinHistorial } from "../lenguaje-cad";
// OrquestadorAgent: conduce una revisión. Nombre del Durable Object = id de la revisión.
//
// 1. preparar: lee el plano (koji-ai-files), asegura el contexto .md de cada rol (lo genera desde
//    las normas si falta) y arma el encargo de cada especialista.
// 2. Ronda 1: cada especialista revisa y entrega observaciones.
// 3. Ronda 2: cada uno lee lo que dijeron los demás y responde (de acuerdo, objeta, interferencia).
// 4. consolidar: el LLM del orquestador escribe el resumen y sugiere una decisión por observación
//    (el coordinador la acepta, la ajusta o no). La salida descargable es el IFC.
//
// Decisiones del coordinador (tabla decisiones): las vigentes van en el encargo de cada especialista
// y en el resumen, para no reabrir lo decidido. El coordinador decide sobre una observación con
// POST /revisiones/:rid/decisiones, y marcarDecision la anota en la revisión.
//
// Límites (config.LIMITES): rondas, tokens de la revisión y por agente, y un plazo. Al vencer el
// plazo (schedule) o agotar los tokens se cierra con lo entregado y se detiene a los especialistas:
// ningún Durable Object queda trabajando.
import { Agent, getAgentByName } from "agents";
import { z } from "zod";
import { DEF_ROL, LIMITES, nombreEspecialista, ROLES } from "../config";
import { generarContexto, leerContexto } from "../contextos";
import { aplicarSugerencias, decisionesMd, esReabierta, RegistroDecisiones, SUGERENCIA, type Decision } from "../decisiones";
import { candidatos, compararPlanos } from "../coordinacion";
import { aMetros, capasDeRol, leerExtraccion, leerVersion, normasParaRol, planoDeRevision } from "../expediente";
import { fusionar } from "../fusion";
import { pedirJson, type Uso } from "../llm";
import { configLLM } from "../modelos";
import { bloqueoPlanV2, contextoV2, materialV2, PLAN, planoConjuntoV2, type PlanV2, SISTEMA_V2, validarPlanV2 } from "../planificador-v2";
import type { Autor, Encargo, Entrega, Env, Mensaje, Observacion, Revision, Rol } from "../tipos";
import { lineaObservacion, quedaPresupuesto } from "./prompts";

const MAX_MENSAJES = 300;
const TERMINALES = new Set(["terminada", "vencida", "detenida", "error"]);

export interface Inicio {
  revision_id: string;
  proyecto_id: string;
  version_id: string;
  version_ids?: string[];
  puntos?: number[];
  unidad_ifc?: string;
  creado_por: string | null;
}

/** Lo que cada especialista recibe igual en todas las rondas. Vive en el SQL del DO, no en el state. */
interface Material {
  contexto_md: string;
  plano_md: string;
  normas_md: string;
  /** Decisiones vigentes para el rol. Opcional: las revisiones anteriores a las decisiones no lo traen. */
  decisiones_md?: string;
  /** El plano trae capas de su disciplina. Si no, no abre la ronda 1 (modo demo: ahorra tokens). */
  con_capas?: boolean;
}

export class OrquestadorAgent extends Agent<Env, Revision> {
  initialState: Revision = {
    id: "",
    proyecto_id: "",
    version_id: "",
    plano: "",
    estado: "preparando",
    ronda: 0,
    max_rondas: LIMITES.max_rondas,
    agentes: ROLES.map((rol) => ({ rol, estado: "esperando", tokens: 0, llamadas: 0 })),
    mensajes: [],
    observaciones: [],
    resumen: null,
    tokens: 0,
    max_tokens: LIMITES.max_tokens_revision,
    creado_por: null,
    iniciado_en: null,
    vence_en: null,
    terminado_en: null,
  };

  /** Crea la revisión. Vuelve enseguida: el trabajo sigue en la cola del DO. */
  async iniciar(p: Inicio): Promise<Revision> {
    if (this.state.iniciado_en) return this.state;
    const ahora = new Date();
    this.setState({
      ...this.initialState,
      id: p.revision_id,
      proyecto_id: p.proyecto_id,
      version_id: p.version_id,
      version_ids: p.version_ids ?? [p.version_id],
      puntos: p.puntos,
      unidad_ifc: p.unidad_ifc,
      creado_por: p.creado_por,
      iniciado_en: ahora.toISOString(),
      vence_en: new Date(ahora.getTime() + LIMITES.plazo_s * 1000).toISOString(),
    });
    this.sql`CREATE TABLE IF NOT EXISTS material (rol TEXT PRIMARY KEY, json TEXT NOT NULL)`;
    await this.schedule(LIMITES.plazo_s, "vencer");
    await this.queue("preparar", {});
    return this.state;
  }

  /** Revisión geométrica bajo demanda. No ejecuta rondas ni consume tokens. */
  async registrarModelo(rev:Revision):Promise<Revision>{
    if(this.state.iniciado_en)throw new Error("La revisión ya existe");
    if(!rev.modelo3d||rev.estado!=="terminada")throw new Error("Revisión geométrica inválida");
    this.setState(rev);
    return this.state;
  }

  private consultandoModelo = false;
  private planificando = false;

  /**
   * "Generar v2 con IA": el planificador propone un paso por decisión y el código lo valida. Una
   * llamada al LLM más un reintento; como máximo LIMITES.max_planes_v2 planes por revisión. No
   * escribe el plano ni toca las observaciones: guarda el plan para que la web lo dibuje.
   */
  async planificarV2(usuario: string): Promise<PlanV2 | string> {
    const s = this.state;
    const bloqueo = bloqueoPlanV2(s, this.planificando);
    if (bloqueo) return bloqueo;
    this.planificando = true;
    try {
      const primero = await leerExtraccion(this.env.FILES, s.version_id);
      // Con dos planos (estructura + agua, p. ej.), el planificador ve también las entidades del segundo.
      const segundo = s.version_ids?.[1];
      const ex = segundo ? planoConjuntoV2(s, primero, await leerExtraccion(this.env.FILES, segundo)) : primero;
      // La misma unidad con que se genera el IFC (ifc.ts): la corregida a mano, si la hay.
      const ctx = contextoV2(s.observaciones, await this.decisiones(), ex, aMetros((s.unidad_ifc ?? ex.unidades).trim().toLowerCase()) ?? 1);
      if (!ctx.decisiones.length) return "Las observaciones a aplicar no tienen ubicación en el plano: no hay dónde dibujar.";
      const cfg = configLLM(this.env, "orquestador");
      const uso: Uso = { tokens: 0, llamadas: 0 };
      // El intento cuenta aunque falle: el tope protege el gasto, no solo los planes guardados.
      this.setState({ ...this.state, planesV2: (this.state.planesV2 ?? 0) + 1 });
      try {
        const plan = await this.keepAliveWhile(() =>
          pedirJson(cfg, { sistema: SISTEMA_V2, usuario: materialV2(ctx), esquema: PLAN, max_llamadas: LIMITES.max_llamadas_v2 }, uso));
        const planV2: PlanV2 = {
          n: this.state.planesV2 ?? 1, origen: ctx.origen, fecha: new Date().toISOString(), usuario, modelo: cfg.modelo, tokens: uso.tokens, pasos: validarPlanV2(plan, ctx),
        };
        this.setState({ ...this.state, planV2 });
        return planV2;
      } catch (e) {
        return `El planificador no respondió un plan válido (${mensajeDe(e)}).`;
      }
    } finally {
      this.planificando = false;
    }
  }

  async aprobarDesvio(propuesta:import("../desvio").Propuesta,usuario:string,estado:string):Promise<Revision|string>{
    if(this.consultandoModelo||this.state.desvio||JSON.stringify(this.state)!==estado)
      return "La revisión cambió o ya tiene un desvío aprobado. Vuelve a revisar."
    const desvio={...propuesta,usuario,fecha:new Date().toISOString()}
    this.setState({...this.state,desvio})
    this.agregarMensajes([{de:"orquestador",para:"todos",tipo:"nota",ref:propuesta.observacion,texto:"Desvío aprobado para exportación IFC independiente. El modelo de origen se conserva."}])
    return this.state
  }

  // El inventario ya está completo. Cada consulta se limita al caso que abrió el coordinador.
  async consultarModelo(id:string,soloCAD=false):Promise<Revision|string>{
    const s=this.state;
    const o=s.observaciones.find(x=>x.id===id);
    if(!s.modelo3d || !o?.categoria3d || o.categoria3d==="Descartados" || o.decision)
      return "Selecciona un hallazgo pendiente del modelo.";
    if(this.consultandoModelo) return "Hay una consulta en curso en esta mesa.";
    this.consultandoModelo=true;
    try {
      const verificar=async()=>{
        const inicio=this.state;
        const revisada=await revisarCAD(inicio,id,vid=>leerExtraccion(this.env.FILES,vid),async()=>Promise.all(
          inicio.modelo3d!.docs.map(async ({id,nombre})=>({id,nombre,datos:await leerControlCAD(this.env.FILES,id)}))));
        if(this.state.mensajes.length!==inicio.mensajes.length || this.state.observaciones.some((x,i)=>x.decision!==inicio.observaciones[i]?.decision))throw Error("La mesa cambió. Repite la comprobación del plano.");
        this.setState(revisada);
        await this.env.DB.prepare("UPDATE revisiones SET n_observaciones = ? WHERE id = ?").bind(revisada.observaciones.length,s.id).run();
        return revisada;
      };
      if(soloCAD)return await verificar();
      const vigentes=new Set(s.observaciones.map(x=>x.decision).filter(Boolean));
      const decisiones=(await this.decisiones()).filter(d=>vigentes.has(d.id)||d.restriccion);
      const limpiar=(texto:string)=>sinHistorial(texto,s.modelo3d!.docs);
      for(const rol of ["arquitecto","sanitario"] as const){
        const actual=this.state.observaciones.find(x=>x.id===id)!;
        if(actual.decision) break;
        if(actual.respuestas.some(r=>r.rol===rol)) continue;
        const agente=this.state.agentes.find(a=>a.rol===rol)!;
        if(this.state.tokens>=s.max_tokens || !quedaPresupuesto(agente.tokens,agente.llamadas))
          return actual.respuestas.length>o.respuestas.length ? this.state : "Presupuesto de agentes agotado. Las respuestas recibidas quedan guardadas.";
        const contexto=await leerContexto(this.env.DB,s.proyecto_id,rol);
        const normas=await normasParaRol(this.env.FILES,s.proyecto_id,rol);
        const material=JSON.stringify({
          informeCAD:this.state.auditoriaCAD?.filter(x=>x.hallazgo===id).at(-1)?.informe,
          hallazgo:actual,criterios:contexto?.markdown.slice(0,LIMITES.max_contexto_md),
          decisiones:decisionesMd(decisiones,rol),normas:normas.md
        },(_clave,valor)=>typeof valor==="string"?limpiar(valor):valor);
        const stub=await getAgentByName(this.env.EspecialistaAgent,nombreEspecialista(s.id,rol));
        const {respuesta,uso}=await stub.contrastarModelo(rol,material);
        if(respuesta){
          respuesta.texto=limpiar(respuesta.texto);
          if(!respuesta.texto){
            respuesta.texto="Falta evidencia del plano vigente para emitir una opinión sobre el hallazgo.";
          }
        }

        this.setState({...this.state,tokens:this.state.tokens+uso.tokens,
          agentes:this.state.agentes.map(a=>a.rol!==rol?a:{...a,estado:respuesta?"entregó":"error",tokens:a.tokens+uso.tokens,llamadas:a.llamadas+uso.llamadas}),
          observaciones:this.state.observaciones.map(x=>x.id!==id || !respuesta?x:{...x,respuestas:[...x.respuestas,{rol,...respuesta}]})
        });
        this.agregarMensajes([{de:rol,para:"todos",tipo:respuesta?"respuesta":"error",ref:id,
          texto:respuesta?respuesta.texto:"Consulta incompleta. El hallazgo sigue abierto."}]);
        await this.env.DB.prepare("UPDATE revisiones SET tokens = ? WHERE id = ?").bind(this.state.tokens,s.id).run();
        if(respuesta?.revisarCAD && !this.state.observaciones.find(x=>x.id===id)?.decision){
          const revisada=await verificar();
          if(!revisada.observaciones.some(x=>x.id===id))return revisada;
        }
      }
      return this.state;
    } finally {
      this.consultandoModelo=false;
    }
  }

  async materialPlano() {
    if(this.state.modelo3d)return [];
    return this.sql<{ rol: Rol; json: string }>`SELECT rol, json FROM material ORDER BY rol`
      .map(f => ({ rol: f.rol, texto: (JSON.parse(f.json) as Material).plano_md }));
  }

  async ver(): Promise<Revision> {
    return this.state;
  }

  /** Lo llama un especialista para dejar un mensaje en la conversación. */
  async anotar(de: Autor, para: Autor[] | "todos", tipo: Mensaje["tipo"], texto: string, ref: string | null = null): Promise<void> {
    if (TERMINALES.has(this.state.estado)) return;
    this.agregarMensajes([{ de, para, tipo, texto, ref }]);
  }

  /** El coordinador decidió sobre una observación: queda marcada y anotada en la conversación. */
  async marcarDecision(observacion: string, decision: string, texto: string): Promise<Revision> {
    this.setState({
      ...this.state,
      ...(this.state.desvio?.observacion === observacion ? { desvio: undefined } : {}),
      observaciones: this.state.observaciones.map((o) => (o.id === observacion ? { ...o, decision, reabierta: null } : o)),
    });
    this.agregarMensajes([{ de: "orquestador", para: "todos", tipo: "nota", texto: `Decisión ${decision} sobre ${observacion}: ${texto}`, ref: observacion }]);
    return this.state;
  }

  /**
   * El coordinador reabrió la observación: vuelve a estar sin decidir. La decisión anterior y la fila
   * de reapertura (`reabierta`) quedan en la tabla decisiones; aquí solo se desmarca.
   */
  async reabrirDecision(observacion: string, anterior: string, reabierta: string): Promise<Revision> {
    this.setState({
      ...this.state,
      observaciones: this.state.observaciones.map((o) => (o.id === observacion ? { ...o, decision: null, reabierta } : o)),
    });
    this.agregarMensajes([{ de: "orquestador", para: "todos", tipo: "nota", texto: `Se reabrió ${observacion}: la decisión ${anterior} deja de estar vigente.`, ref: observacion }]);
    return this.state;
  }

  async detener(motivo = "Detenida por el usuario"): Promise<Revision> {
    if (!TERMINALES.has(this.state.estado)) await this.cerrar("detenida", motivo);
    return this.state;
  }

  // ─── Pasos (callbacks de queue/schedule) ──────────────────────────────────────

  async preparar(): Promise<void> {
    if (this.state.estado !== "preparando") return;
    try {
      await this.keepAliveWhile(async () => {
        const s = this.state;
        const ids = s.version_ids ?? [s.version_id];
        const versiones = await Promise.all(ids.map(id => leerVersion(this.env.FILES, id)));
        const version = { archivo: versiones.map(v => v.archivo).join(" + "), estado: versiones.every(v => v.estado === "listo") ? "listo" : "error" };
        if (version.estado !== "listo") throw new Error("El plano todavía no está procesado.");
        this.setState({ ...this.state, plano: version.archivo, archivos: versiones.map(v=>v.archivo) });
        await this.env.DB.prepare(`UPDATE revisiones SET plano = ? WHERE id = ?`).bind(version.archivo, s.id).run();
        this.decir("todos", "nota", `Empiezo la revisión del plano vigente con ${ROLES.length} especialistas, hasta ${LIMITES.max_rondas} rondas.`);
        const planos: { nombre: string; x: Awaited<ReturnType<typeof leerExtraccion>> }[] = [];
        for (const v of versiones) {
          const x = await leerExtraccion(this.env.FILES, v.id);
          if (x.tipo !== "plano") throw new Error("Solo se pueden comparar planos.");
          planos.push({ nombre: v.archivo, x });
        }
        const evidencia = planos.length === 2 ? compararPlanos(planos[0], planos[1], s.puntos) : "";
        if (evidencia) this.decir("todos", "nota", sinHistorial(evidencia,planos.map(p=>({nombre:p.nombre,id:"",rol:"plano"}))));
        const metro = planos[0] && aMetros(planos[0].x.unidades);
        this.setState({
          ...this.state,
          cruces: [...candidatos(evidencia).values()].map(({ id, x, y }) => ({ id, x, y })),
          radio_cruce: metro ? 1 / metro : null,
        });
        const decisiones = await this.decisiones();
        if (decisiones.length) this.decir("todos", "nota", `Hay ${decisiones.length} decisiones vigentes del coordinador en este proyecto: van en el encargo de cada uno.`);
        const uso: Uso = { tokens: 0, llamadas: 0 };

        // Los cuatro en paralelo: generar un contexto con el LLM toma cerca de un minuto.
        const materiales = await Promise.all(
          ROLES.map(async (rol): Promise<[Rol, Material]> => {
            let contexto = await leerContexto(this.env.DB, s.proyecto_id, rol);
            if (!contexto) {
              this.decir([rol], "nota", `No hay contexto para ${DEF_ROL[rol].nombre} en este proyecto: lo genero desde las normas cargadas.`);
              try {
                contexto = await generarContexto(this.env, s.proyecto_id, rol, s.creado_por, uso);
              } catch (e) {
                this.decir([rol], "error", `No pude generar el contexto (${mensajeDe(e)}); sigue con el rol base.`);
              }
            }
            const normas = await normasParaRol(this.env.FILES, s.proyecto_id, rol);
            return [rol, {
              contexto_md: contexto?.markdown ?? `# ${DEF_ROL[rol].nombre}\nRevisas ${DEF_ROL[rol].foco}.`,
              plano_md: planoDeRevision(planos, evidencia, rol),
              normas_md: normas.md,
              decisiones_md: decisionesMd(decisiones, rol),
              con_capas: planos.some(p => capasDeRol(p.x, rol).size > 0),
            }];
          }),
        );
        for (const [rol, m] of materiales) this.sql`INSERT OR REPLACE INTO material (rol, json) VALUES (${rol}, ${JSON.stringify(m)})`;
        this.sumarTokens(uso.tokens);
      });
    } catch (e) {
      await this.cerrar("error", `No pude preparar la revisión: ${mensajeDe(e)}`);
      return;
    }
    await this.lanzarRonda(1);
  }

  /** Lo llama cada especialista al terminar su ronda. */
  async entregar(e: Entrega): Promise<void> {
    const s = this.state;
    if (TERMINALES.has(s.estado) || e.ronda !== s.ronda) return;

    const limpiar = (t:string)=>sinHistorial(t,(s.archivos??[]).map(nombre=>({nombre,id:"",rol:"plano"})));
    e = {...e,
      respuestas: e.respuestas.map(r=>({...r,texto:limpiar(r.texto)})).filter(r=>r.texto),
      observaciones: e.observaciones.map(o=>({...o,titulo:limpiar(o.titulo)||"Verificación del plano",detalle:limpiar(o.detalle)||"Verificar la evidencia del hallazgo en el plano vigente."}))
    };
    const conRespuestas = s.observaciones.map((o) => {
      const rs = e.respuestas.filter((r) => r.observacion === o.id).map((r) => ({ rol: e.rol, postura: r.postura, texto: r.texto }));
      return rs.length ? { ...o, respuestas: [...o.respuestas, ...rs] } : o;
    });
    // Lo que repite un cruce o la falta de información pasa a ser respuesta de la observación que ya existe.
    let n = s.observaciones.filter((o) => o.rol === e.rol).length;
    const { observaciones, agregadas: nuevas, fundidas } = fusionar(
      conRespuestas,
      e.observaciones.map((o) => ({ ...o, rol: e.rol, ronda: e.ronda, respuestas: [] })),
      s.cruces ?? [],
      s.radio_cruce ?? null,
      () => `${DEF_ROL[e.rol].prefijo}-${++n}`,
    );

    this.setState({
      ...s,
      observaciones,
      agentes: s.agentes.map((a) =>
        a.rol === e.rol
          ? { ...a, estado: e.error ? "error" : e.sin_presupuesto ? "sin_presupuesto" : "entregó", tokens: a.tokens + e.tokens, llamadas: a.llamadas + e.llamadas }
          : a,
      ),
    });
    this.sumarTokens(e.tokens);

    const porNombre = (id: string) => observaciones.find((o) => o.id === id);
    this.agregarMensajes([
      ...e.respuestas.map((r) => ({
        de: e.rol as Autor,
        para: [porNombre(r.observacion)?.rol ?? "orquestador"] as Autor[],
        tipo: "respuesta" as const,
        texto: `${etiquetaPostura[r.postura]}: ${r.texto}`,
        ref: r.observacion,
      })),
      ...nuevas.map((o) => ({ de: e.rol as Autor, para: "todos" as const, tipo: "observacion" as const, texto: `${o.titulo}. ${o.detalle}`, ref: o.id })),
      ...fundidas.map((f) => ({
        de: e.rol as Autor,
        para: [porNombre(f.en)?.rol ?? "orquestador"] as Autor[],
        tipo: "respuesta" as const,
        texto: `Se junta con ${f.en} (lo mismo): ${f.respuesta.texto}`,
        ref: f.en,
      })),
      ...(e.error ? [{ de: e.rol as Autor, para: ["orquestador"] as Autor[], tipo: "error" as const, texto: e.error, ref: null }] : []),
      ...(e.sin_presupuesto ? [{ de: e.rol as Autor, para: ["orquestador"] as Autor[], tipo: "nota" as const, texto: "Agoté mi presupuesto de tokens: no reviso más.", ref: null }] : []),
      ...(!e.error && !e.sin_presupuesto && !nuevas.length && !fundidas.length && !e.respuestas.length
        ? [{ de: e.rol as Autor, para: "todos" as const, tipo: "nota" as const, texto: "Nada que agregar en esta ronda.", ref: null }]
        : []),
    ]);

    if (this.state.agentes.every((a) => a.estado !== "trabajando")) await this.queue("avanzar", { ronda: e.ronda });
  }

  async avanzar(p: { ronda: number }): Promise<void> {
    const s = this.state;
    if (TERMINALES.has(s.estado) || s.ronda !== p.ronda || s.estado === "consolidando") return;
    if (s.tokens >= s.max_tokens) {
      this.decir("todos", "nota", `Se alcanzó el tope de ${s.max_tokens.toLocaleString("es-CL")} tokens de la revisión: cierro con lo que hay.`);
    } else if (p.ronda < s.max_rondas && s.observaciones.length) {
      await this.lanzarRonda(p.ronda + 1);
      return;
    }
    await this.consolidar();
  }

  async consolidar(): Promise<void> {
    if (TERMINALES.has(this.state.estado)) return;
    this.setState({ ...this.state, estado: "consolidando" });
    this.decir("todos", "nota", "Consolido las observaciones de todos.");
    let resumen = resumenSinLLM(this.state.observaciones);
    let sugerencias: z.infer<typeof SUGERENCIA>[] = [];
    if (this.state.tokens < this.state.max_tokens && this.state.observaciones.length) {
      // Se leen de nuevo: pudo haber decisiones durante la revisión.
      const md = decisionesMd(await this.decisiones());
      const decisionesCoordinador = md ? `\n\n# Decisiones del coordinador\n\n${md}` : "";
      const uso: Uso = { tokens: 0, llamadas: 0 };
      try {
        const r = await this.keepAliveWhile(() =>
          pedirJson(
            configLLM(this.env, "orquestador"),
            {
              sistema:
                `Eres el orquestador de una revisión de un proyecto de construcción en Chile. Con las observaciones ` +
                `de los especialistas y sus respuestas, habla solo del plano vigente sin mencionar archivos ni versiones. Escribe un resumen ejecutivo en Markdown (español): ` +
                `"## Prioridades" (lo que hay que corregir primero, citando los ids), "## Interferencias entre ` +
                `especialidades" y "## Puntos en discusión" (donde hubo objeciones). Si te paso decisiones del ` +
                `coordinador, agrega "## Decisiones vigentes": qué observaciones ya están resueltas por ` +
                `una decisión o la contradicen (con sus ids). No inventes nada que no esté en las observaciones.\n\n` +
                `Además, en "sugerencias", propón al coordinador una decisión por cada observación que no esté ya ` +
                `resuelta por una decisión vigente: qué queda (la solución concreta, apoyada en lo que propusieron los ` +
                `especialistas), qué disciplina cede si alguna y el motivo en una frase. El coordinador decide: tú solo sugieres.`,
              usuario: this.state.observaciones.map(lineaConRespuestas).join("\n") + decisionesCoordinador,
              esquema: z.object({ markdown: z.string().min(20), sugerencias: z.array(SUGERENCIA).default([]) }),
              max_llamadas: 2,
            },
            uso,
          ),
        );
        const limpiar = (texto:string)=>sinHistorial(texto,(this.state.archivos??[]).map(nombre=>({nombre,id:"",rol:"plano"})));
        resumen = limpiar(r.markdown) || resumen;
        sugerencias = r.sugerencias.map(s=>({...s,decision:limpiar(s.decision),motivo:limpiar(s.motivo)})).filter(s=>s.decision && s.motivo);
      } catch (e) {
        this.decir("todos", "error", `No pude escribir el resumen con el LLM (${mensajeDe(e)}); queda el resumen simple.`);
      }
      this.sumarTokens(uso.tokens);
    }
    // Sobre las observaciones de ahora: pudo haber decisiones mientras el LLM escribía.
    this.setState({ ...this.state, resumen, observaciones: aplicarSugerencias(this.state.observaciones, sugerencias) });
    this.decir("todos", "resumen", resumen);
    await this.cerrar("terminada", null);
  }

  /** Respaldo del plazo: si la revisión sigue abierta, se cierra con lo entregado. */
  async vencer(): Promise<void> {
    if (TERMINALES.has(this.state.estado)) return;
    if (!this.state.resumen) this.setState({ ...this.state, resumen: resumenSinLLM(this.state.observaciones) });
    await this.cerrar("vencida", `Venció el plazo de ${LIMITES.plazo_s / 60} minutos: cierro con lo entregado.`);
  }

  // ─── Internos ────────────────────────────────────────────────────────────────

  private async lanzarRonda(ronda: number): Promise<void> {
    const materiales = new Map(this.sql<{ rol: Rol; json: string }>`SELECT rol, json FROM material`.map((f) => [f.rol, JSON.parse(f.json) as Material]));
    // Ronda 1: solo abren los que tienen capas propias en el plano (si ninguno, todos, para no quedar sin revisión).
    // Los demás entran en la ronda 2, a responder lo que dijeron los otros.
    const conCapas = ROLES.filter((r) => materiales.get(r)?.con_capas !== false);
    const activos = ronda === 1 && conCapas.length ? conCapas : ROLES;
    this.setState({
      ...this.state,
      estado: "en_curso",
      ronda,
      agentes: this.state.agentes.map((a) => ({ ...a, estado: activos.includes(a.rol) ? "trabajando" : "esperando" })),
    });
    this.decir(
      "todos",
      "nota",
      ronda === 1 ? "Ronda 1: cada uno revisa el plano desde su especialidad." : `Ronda ${ronda}: lean lo que observaron los demás y respondan donde les toque.`,
    );
    const omitidos = ROLES.filter((r) => !activos.includes(r));
    if (omitidos.length) {
      this.decir(omitidos, "nota", `Este plano no trae capas de ${omitidos.map((r) => DEF_ROL[r].nombre.toLowerCase()).join(", ")}: espero a la ronda 2 para responder a los demás.`);
    }
    if (ronda === 1) await this.env.DB.prepare(`UPDATE revisiones SET estado = 'en_curso' WHERE id = ?`).bind(this.state.id).run();
    await Promise.all(
      activos.map(async (rol) => {
        const { con_capas, decisiones_md, ...m } = materiales.get(rol)!;
        const encargo: Encargo = {
          revision_id: this.state.id,
          version_ids: this.state.version_ids ?? [this.state.version_id],
          rol,
          ronda,
          ...m,
          decisiones_md: decisiones_md ?? "",
          con_capas: con_capas !== false,
          otras: ronda === 1 ? [] : this.state.observaciones.filter((o) => o.rol !== rol),
        };
        const stub = await getAgentByName(this.env.EspecialistaAgent, nombreEspecialista(this.state.id, rol));
        await stub.encargar(encargo);
      }),
    );
  }

  private async cerrar(estado: "terminada" | "vencida" | "detenida" | "error", motivo: string | null): Promise<void> {
    if (motivo) this.decir("todos", estado === "error" ? "error" : "nota", motivo);
    const terminado_en = new Date().toISOString();
    this.setState({
      ...this.state,
      estado,
      terminado_en,
      agentes: this.state.agentes.map((a) => (a.estado === "trabajando" ? { ...a, estado: "esperando" } : a)),
    });
    await this.dequeueAll();
    for (const s of this.getSchedules()) await this.cancelSchedule(s.id);
    await Promise.all(
      ROLES.map(async (rol) => (await getAgentByName(this.env.EspecialistaAgent, nombreEspecialista(this.state.id, rol))).detener().catch(() => undefined)),
    );
    const s = this.state;
    await this.env.DB.prepare(
      `UPDATE revisiones SET estado = ?, terminado_en = ?, n_observaciones = ?, tokens = ?, plano = ? WHERE id = ?`,
    )
      .bind(estado, terminado_en, s.observaciones.length, s.tokens, s.plano, s.id)
      .run();
  }

  /** Decisiones vigentes del proyecto. Si no se pueden leer, la revisión sigue sin ellas. */
  private async decisiones(): Promise<Decision[]> {
    try {
      const vigentes = (await new RegistroDecisiones(this.env.DB).listar({ proyecto: this.state.proyecto_id })) as unknown as Decision[];
      return vigentes.filter((d) => !esReabierta(d));
    } catch (e) {
      this.decir("todos", "error", `No pude leer las decisiones del coordinador (${mensajeDe(e)}); sigo sin ellas.`);
      return [];
    }
  }

  private sumarTokens(n: number): void {
    if (n) this.setState({ ...this.state, tokens: this.state.tokens + n });
  }

  private decir(para: Autor[] | "todos", tipo: Mensaje["tipo"], texto: string): void {
    this.agregarMensajes([{ de: "orquestador", para, tipo, texto, ref: null }]);
  }

  private agregarMensajes(nuevos: Omit<Mensaje, "n" | "t">[]): void {
    if (!nuevos.length) return;
    const t = new Date().toISOString();
    let n = this.state.mensajes.at(-1)?.n ?? 0;
    const mensajes = [...this.state.mensajes, ...nuevos.map((m) => ({ ...m, n: ++n, t }))];
    this.setState({ ...this.state, mensajes: this.state.modelo3d ? mensajes : mensajes.slice(-MAX_MENSAJES) });
  }
}

const etiquetaPostura = { de_acuerdo: "De acuerdo", objeta: "Objeta", interferencia: "Interferencia" } as const;

function lineaConRespuestas(o: Observacion): string {
  const rs = o.respuestas.map((r) => `\n  - ${DEF_ROL[r.rol].nombre} (${etiquetaPostura[r.postura]}): ${r.texto}`).join("");
  return lineaObservacion(o) + rs;
}

/** Resumen sin LLM: conteo por especialista y severidad. Se usa si el LLM falla o se acaba el plazo. */
export function resumenSinLLM(obs: Observacion[]): string {
  if (!obs.length) return "No hubo observaciones.";
  const l = ["## Observaciones por especialidad"];
  for (const rol of ROLES) {
    const de = obs.filter((o) => o.rol === rol);
    if (!de.length) continue;
    const altas = de.filter((o) => o.severidad === "alta").length;
    l.push(`- ${DEF_ROL[rol].nombre}: ${de.length} (${altas} de severidad alta)`);
  }
  const objetadas = obs.filter((o) => o.respuestas.some((r) => r.postura === "objeta"));
  if (objetadas.length) l.push("", "## Puntos en discusión", ...objetadas.map((o) => `- ${o.id}: ${o.titulo}`));
  return l.join("\n");
}

const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : String(e));
