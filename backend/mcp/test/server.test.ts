// Un cliente MCP real contra el servidor, en memoria. koji-ai-files se reemplaza por un FILES falso
// que responde como su API (docs/archivos/contrato.md). `bun test`.
import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import type { EntidadPlano, NormaExtraccion, PlanoExtraccion, Version } from "../src/archivos";
import { crearServidor } from "../src/server";

const TOOLS = [
  "cargar_conocimiento_agente",
  "comparar_versiones",
  "cubicacion",
  "detect_choques",
  "estudio_avance",
  "estudio_concluir",
  "estudio_iniciar",
  "estudio_registrar_casos",
  "estudio_registrar_proyecto",
  "estudio_rutina",
  "geometria_plano",
  "read_articulo",
  "read_decisiones",
  "read_entidades",
  "read_files",
  "read_normas",
  "registrar_decision",
  "ver_plano",
];
const ESCRIBEN = ["cargar_conocimiento_agente", "registrar_decision", "estudio_iniciar", "estudio_avance", "estudio_registrar_proyecto", "estudio_registrar_casos", "estudio_concluir"];

const usuario = { id: "u-nicolas", nombre: "Nicolás", rol: "Diseño" };
const version = (id: string, documento_id: string, numero: number, estado: Version["estado"] = "listo"): Version => ({
  id, documento_id, numero, archivo: "x", tamano: 1, sha256: "x", mensaje: `Versión ${numero}`,
  subido_por: usuario, subido_en: "2026-12-19T10:00:00Z", version_base: null, conflicto: false,
  estado, error: null, procesado_en: null, resumen: null,
});

// 300 entidades: 200 en MUROS (x de 0 a 199) y 100 en EJES.
const entidades: EntidadPlano[] = Array.from({ length: 300 }, (_, i) => ({
  h: `h${i}`, t: i % 2 ? "LINE" : "LWPOLYLINE", c: i < 200 ? "MUROS" : "EJES", g: "g",
  b: [i, 0, i + 0.5, 1], geo: { k: "l", p: [i, 0, i + 0.5, 1] },
}));
const plano: PlanoExtraccion = {
  tipo: "plano", formato: "dwg", version_cad: "AC1032", unidades: "m", limites: [0, 0, 300, 1],
  capas: [{ nombre: "EJES", entidades: 100, color: 1, apagada: false }, { nombre: "MUROS", entidades: 200, color: 2, apagada: false }],
  conteo_por_tipo: { LINE: 150, LWPOLYLINE: 150 },
  textos: Array.from({ length: 100 }, (_, i) => ({ texto: `T${i}`, capa: "TEXTOS", x: i, y: 0, altura: 0.2 })),
  cotas: [], bloques: [],
  recintos: [{ capa: "RECINTOS", area: 12.3456, perimetro: 14, vertices: 4, centro: [1.234, 5.678], etiqueta: "Living" }],
  entidades, resumen_md: "# Planta primer piso", advertencias: [],
};
const norma: NormaExtraccion = {
  tipo: "norma", alcance: "general", markdown: "...", metodo: "texto", advertencias: [],
  fragmentos: [{ orden: 0, titulo: "Artículo 2.6.3", texto: "Rasantes y distanciamientos...", pagina: 12 }],
};
const doc = (id: string, tipo: "plano" | "norma", versiones: Version[]) => ({
  id, proyecto_id: "p1", tipo, nombre: tipo === "plano" ? "Planta" : "OGUC", alcance: tipo === "norma" ? "general" : null,
  creado_en: "x", n_versiones: versiones.length, ultima_version: versiones[0], versiones,
});

const RUTAS: Record<string, unknown> = {
  "/proyectos": [{ id: "p1", nombre: "Edificio A", descripcion: "", creado_en: "x", creado_por: usuario, n_planos: 1, n_normas: 1, actualizado_en: "x" }],
  "/proyectos/p1": { id: "p1", nombre: "Edificio A", descripcion: "", documentos: [doc("d-plano", "plano", [version("v2", "d-plano", 2)]), doc("d-norma", "norma", [version("v9", "d-norma", 1)])] },
  // La versión 3 aún se procesa: sin número, hay que usar la 2.
  "/documentos/d-plano": doc("d-plano", "plano", [version("v3", "d-plano", 3, "en_cola"), version("v2", "d-plano", 2)]),
  "/documentos/d-norma": doc("d-norma", "norma", [version("v9", "d-norma", 1)]),
  "/versiones/v2/extraccion": plano,
  "/versiones/v9/extraccion": norma,
  "/proyectos/p1/normas/buscar?q=rasante": [
    { documento: { id: "d-norma", nombre: "OGUC", alcance: "general" }, version: 1, fragmento: norma.fragmentos[0], extracto: "las <mark>rasantes</mark> &amp; más" },
  ],
  "/documentos/d-plano/comparar?a=1&b=2": {
    tipo: "plano", a: version("v1", "d-plano", 1), b: version("v2", "d-plano", 2), svg: "<svg>enorme</svg>", metodo: "handle",
    resumen: { agregadas: 3, eliminadas: 1, modificadas: 2, sin_cambio: 10 }, por_capa: [], textos: [],
  },
};

const pedidas: string[] = [];
const FILES = {
  async fetch(req: Request) {
    const url = new URL(req.url);
    const ruta = url.pathname.replace(/^\/api\/archivos/, "") + url.search;
    pedidas.push(ruta);
    if (ruta in RUTAS) return Response.json(RUTAS[ruta]);
    return Response.json({ error: "El documento no existe." }, { status: 404 });
  },
} as unknown as Fetcher;

/** D1 falsa: SQLite en memoria con las migraciones reales y la forma mínima de D1 (prepare/bind/first/all/run). */
function d1Falsa() {
  const sqlite = new Database(":memory:");
  const dir = join(import.meta.dir, "../../orchestrator/migrations");
  for (const f of readdirSync(dir).sort()) sqlite.exec(readFileSync(join(dir, f), "utf8"));
  sqlite.exec("INSERT INTO proyectos (id, nombre, creado_en, creado_por) VALUES ('p1', 'Edificio A', 'x', 'u-nicolas')");
  sqlite.exec("INSERT INTO documentos (id, proyecto_id, tipo, nombre, creado_en) VALUES ('d-plano', 'p1', 'plano', 'Planta', 'x')");
  return {
    prepare: (sql: string) => ({
      bind: (...v: unknown[]) => {
        const q = sqlite.query(sql);
        const valores = v as never[];
        return {
          first: async <T>() => (q.get(...valores) as T) ?? null,
          all: async <T>() => ({ results: q.all(...valores) as T[] }),
          run: async () => q.run(...valores),
        };
      },
    }),
  };
}

async function conectar(env: Record<string, unknown> = { FILES }, correo: string | null = null) {
  const [lado_cliente, lado_servidor] = InMemoryTransport.createLinkedPair();
  await crearServidor(env, correo).connect(lado_servidor);
  const cliente = new Client({ name: "test", version: "0" });
  await cliente.connect(lado_cliente);
  return cliente;
}

async function llamar(name: string, args: Record<string, unknown> = {}) {
  const r = await (await conectar()).callTool({ name, arguments: args });
  return { error: r.isError === true, texto: JSON.stringify(r.content), datos: r.structuredContent as any };
}

describe("catálogo", () => {
  test("expone las tools con nombres ASCII", async () => {
    const { tools } = await (await conectar()).listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(TOOLS);
    for (const t of tools) expect(t.name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
  });

  test("solo las tools de conocimiento, decisiones y estudios escriben, sin borrar nada, y todas tienen descripción", async () => {
    const { tools } = await (await conectar()).listTools();
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint).toBe(!ESCRIBEN.includes(t.name));
      expect(t.annotations?.destructiveHint ?? false).toBe(false);
      expect(t.description?.length).toBeGreaterThan(0);
    }
  });
});

describe("read_files", () => {
  test("sin argumentos lista proyectos", async () => {
    const { datos } = await llamar("read_files");
    expect(datos.proyectos).toEqual([{ id: "p1", nombre: "Edificio A", descripcion: "", planos: 1, normas: 1 }]);
  });

  test("con proyecto separa planos y normas", async () => {
    const { datos } = await llamar("read_files", { proyecto: "p1" });
    expect(datos.proyecto.planos.map((d: any) => d.id)).toEqual(["d-plano"]);
    expect(datos.proyecto.normas.map((d: any) => d.id)).toEqual(["d-norma"]);
  });

  test("un plano sale resumido: sin entidades y con topes", async () => {
    const { datos, texto } = await llamar("read_files", { documento: "d-plano" });
    expect(datos.version.numero).toBe(2); // la 3 no está procesada
    expect(datos.contenido.total_entidades).toBe(300);
    expect(texto).not.toContain('"geo"');
    expect(datos.contenido.capas.items[0].nombre).toBe("MUROS"); // la de más entidades primero
    expect(datos.contenido.textos).toMatchObject({ total: 100, truncado: true });
    expect(datos.contenido.textos.items).toHaveLength(80);
    expect(datos.contenido.recintos.items[0]).toMatchObject({ etiqueta: "Living", area: 12.35 });
  });

  test("una norma sale como índice, sin el texto", async () => {
    const { datos, texto } = await llamar("read_files", { documento: "d-norma" });
    expect(datos.contenido.articulos.items).toEqual([{ orden: 0, titulo: "Artículo 2.6.3", pagina: 12, caracteres: 30 }]);
    expect(texto).not.toContain("Rasantes y distanciamientos");
  });

  test("una versión que no existe se explica al modelo", async () => {
    const r = await llamar("read_files", { documento: "d-plano", version: 7 });
    expect(r.error).toBe(true);
    expect(r.texto).toContain("no tiene versión 7");
  });

  test("un 404 de koji-ai-files llega con su mensaje", async () => {
    const r = await llamar("read_files", { documento: "no-existe" });
    expect(r.error).toBe(true);
    expect(r.texto).toContain("El documento no existe.");
  });
});

describe("read_entidades", () => {
  test("filtra por capa y pagina", async () => {
    const { datos } = await llamar("read_entidades", { documento: "d-plano", capa: "muros", limite: 50 });
    expect(datos).toMatchObject({ total: 200, desde: 0, siguiente_desde: 50 });
    expect(datos.entidades).toHaveLength(50);
    expect(datos.entidades[0]).toMatchObject({ handle: "h0", capa: "MUROS", geo: { k: "l" } });
  });

  test("filtra por zona", async () => {
    const { datos } = await llamar("read_entidades", { documento: "d-plano", zona: [10, 0, 12, 1] });
    // h9 ocupa x 9–9,5: no toca la zona, que parte en 10.
    expect(datos.entidades.map((e: any) => e.handle)).toEqual(["h10", "h11", "h12"]);
    expect(datos.siguiente_desde).toBeUndefined();
  });

  test("rechaza una norma", async () => {
    const r = await llamar("read_entidades", { documento: "d-norma" });
    expect(r.error).toBe(true);
    expect(r.texto).toContain("es una norma");
  });
});

describe("normas", () => {
  test("read_normas devuelve el extracto en Markdown y no el texto completo", async () => {
    const { datos, texto } = await llamar("read_normas", { proyecto: "p1", consulta: "rasante" });
    expect(datos.resultados.items[0]).toMatchObject({ articulo: { orden: 0, titulo: "Artículo 2.6.3" }, extracto: "las **rasantes** & más" });
    expect(texto).not.toContain("Rasantes y distanciamientos");
  });

  test("read_articulo trae el texto del artículo", async () => {
    const { datos } = await llamar("read_articulo", { documento: "d-norma", orden: 0 });
    expect(datos).toMatchObject({ norma: "OGUC", titulo: "Artículo 2.6.3", texto: "Rasantes y distanciamientos...", pagina: 12 });
  });

  test("read_articulo avisa si el orden no existe", async () => {
    const r = await llamar("read_articulo", { documento: "d-norma", orden: 5 });
    expect(r.error).toBe(true);
    expect(r.texto).toContain("no tiene un artículo con orden 5");
  });
});

describe("comparar_versiones", () => {
  test("devuelve el resumen sin el SVG", async () => {
    const { datos, texto } = await llamar("comparar_versiones", { documento: "d-plano", a: 1, b: 2 });
    expect(datos.resumen).toEqual({ agregadas: 3, eliminadas: 1, modificadas: 2, sin_cambio: 10 });
    expect(texto).not.toContain("svg");
  });
});

describe("detect_choques", () => {
  test("revisa la última versión procesada y devuelve choques, no geometría", async () => {
    const { datos, texto } = await llamar("detect_choques", { documento: "d-plano" });
    expect(datos.version).toBe(2);
    expect(datos.revisados).toEqual({ cuerpos: 0, fierros: 0, tuberias: 0 });
    expect(datos.choques).toBe(0);
    expect(datos.resumen).toEqual({ grave: 0, medio: 0, agudo: 0 });
    expect(datos.grupos).toEqual({ total: 0, truncado: false, items: [] });
    expect(texto).not.toContain("geo");
  });

  test("una norma o una expresión inválida se explican al modelo", async () => {
    expect((await llamar("detect_choques", { documento: "d-norma" })).texto).toContain("no un plano");
    const r = await llamar("detect_choques", { documento: "d-plano", capas_fierro: "(" });
    expect(r.error).toBe(true);
    expect(r.texto).toContain("expresión regular");
  });
});

describe("ver_plano", () => {
  test("al modelo le llega un resumen; la geometría va aparte, solo para el panel", async () => {
    const cliente = await conectar();
    const { tools } = await cliente.listTools();
    const ver = tools.find((t) => t.name === "ver_plano")!;
    const geo = tools.find((t) => t.name === "geometria_plano")!;
    const uri = (ver._meta as any).ui.resourceUri as string;
    expect(uri).toMatch(/^ui:\/\/koji\/plano-[0-9a-f]{8}\.html$/);
    expect((geo._meta as any).ui.visibility).toEqual(["app"]);

    const { datos, texto } = await llamar("ver_plano", { documento: "d-plano" });
    expect(datos.version).toBe(2);
    expect(datos.documento).toEqual({ id: "d-plano", nombre: "Planta" });
    expect(texto).not.toContain('"lineas"');

    const g = await llamar("geometria_plano", { documento: "d-plano" });
    expect(g.datos.capas.map((c: any) => c.nombre).sort()).toEqual(["EJES", "MUROS"]);
    expect(g.datos.centro[1]).toBe(0.5);
    expect(g.texto).not.toContain("lineas"); // la geometría no se repite como texto
  });

  test("el panel se sirve como MCP App, también en una huella vieja", async () => {
    const cliente = await conectar();
    const { tools } = await cliente.listTools();
    const uri = ((tools.find((t) => t.name === "ver_plano")!._meta as any).ui.resourceUri) as string;
    for (const u of [uri, "ui://koji/plano-00000000.html"]) {
      const { contents } = await cliente.readResource({ uri: u });
      expect(contents[0].mimeType).toBe("text/html;profile=mcp-app");
      expect((contents[0] as { text: string }).text).toContain("<html");
    }
  });

  test("una norma se explica al modelo", async () => {
    const r = await llamar("ver_plano", { documento: "d-norma" });
    expect(r.error).toBe(true);
    expect(r.texto).toContain("norma");
  });
});

describe("decisiones", () => {
  const base = { proyecto: "p1", asunto: "Colector cruza viga V-12", decision: "Se desvía la canalización eléctrica", motivo: "El colector va por gravedad" };

  test("se registran firmadas y se leen con sus restricciones", async () => {
    const cliente = await conectar({ FILES, DB: d1Falsa() }, "coordinador@koji.cl");
    const r = await cliente.callTool({
      name: "registrar_decision",
      arguments: { ...base, documento: "d-plano", version: 2, handles: ["h1", "h2"], disciplinas: ["sanitaria", "electrica"],
        cede: "electrica", restriccion: "La viga V-12 no se perfora",
        propuestas: [{ disciplina: "sanitaria", propuesta: "Mover la eléctrica" }, { disciplina: "electrica", propuesta: "Perforar la viga" }] },
    });
    const d = (r.structuredContent as any).decision;
    expect(d).toMatchObject({ decidido_por: "coordinador@koji.cl", cede: "electrica", handles: ["h1", "h2"], version: 2 });
    expect(d.id).toMatch(/^dec-/);

    const l = (await cliente.callTool({ name: "read_decisiones", arguments: { proyecto: "p1", handle: "h2" } })).structuredContent as any;
    expect(l.restricciones).toEqual([{ decision: d.id, restriccion: "La viga V-12 no se perfora" }]);
    expect(l.decisiones.items.map((x: any) => x.id)).toEqual([d.id]);
    const otra = (await cliente.callTool({ name: "read_decisiones", arguments: { proyecto: "p1", disciplina: "gas" } })).structuredContent as any;
    expect(otra.decisiones.total).toBe(0);
  });

  test("reemplazar deja vigente solo la nueva y conserva el historial", async () => {
    const cliente = await conectar({ FILES, DB: d1Falsa() });
    const llamarD = async (name: string, args: Record<string, unknown>) => (await cliente.callTool({ name, arguments: args }));
    const a = ((await llamarD("registrar_decision", { ...base, restriccion: "No perforar V-12" })).structuredContent as any).decision;
    const b = ((await llamarD("registrar_decision", { ...base, decision: "Pasada con camisa en V-12", reemplaza: a.id })).structuredContent as any).decision;
    expect(b.decidido_por).toBe("local");

    const vigentes = (await llamarD("read_decisiones", { proyecto: "p1" })).structuredContent as any;
    expect(vigentes.decisiones.items.map((x: any) => x.id)).toEqual([b.id]);
    expect(vigentes.restricciones).toEqual([]); // la restricción era de la reemplazada
    const todas = (await llamarD("read_decisiones", { proyecto: "p1", incluir_reemplazadas: true })).structuredContent as any;
    expect(todas.decisiones.items.find((x: any) => x.id === a.id).reemplazada_por).toBe(b.id);

    const otraVez = await llamarD("registrar_decision", { ...base, reemplaza: a.id });
    expect(otraVez.isError).toBe(true);
    expect((otraVez.content as { text: string }[])[0].text).toContain(`reemplazada por "${b.id}"`);
  });

  test("un proyecto o documento ajeno, o sin DB, se explican al modelo", async () => {
    const cliente = await conectar({ FILES, DB: d1Falsa() });
    const r1 = await cliente.callTool({ name: "registrar_decision", arguments: { ...base, proyecto: "p9" } });
    expect(JSON.stringify(r1.content)).toContain("No existe el proyecto");
    const r2 = await cliente.callTool({ name: "registrar_decision", arguments: { ...base, documento: "d-otro" } });
    expect(JSON.stringify(r2.content)).toContain("no es de este proyecto");
    const r3 = await llamar("read_decisiones", { proyecto: "p1" });
    expect(r3.error).toBe(true);
    expect(r3.texto).toContain("falta el binding DB");
  });
});

describe("estudio de proyectos", () => {
  const proyecto = (nombre: string, apto = true) => ({
    nombre, archivos: { planos: 10, pdf: 20, word: 5, planillas: 2, otros: 1 },
    documentos: { versiones_planos: 4, actas: 6, rdis: 3, especificaciones: 2, memorias: 1 },
    disciplinas: ["sanitaria", "electrica", "estructura"],
    calidad: { versiones: 2, actas: 3, especificaciones: 2, trazabilidad: 2 }, apto, nota: "Actas con acuerdos",
  });
  const caso = (p: string) => ({
    proyecto: p, interferencia: "Colector cruza canalización", disciplinas: ["sanitaria", "electrica"], cede: "electrica",
    como: "Desvío de la canalización", motivo: "El colector va por gravedad", fuente: "Actas/acta-03.pdf p. 2", confianza: "alta",
  });

  test("la rutina está como prompt y nombra las tools", async () => {
    const cliente = await conectar();
    const { prompts } = await cliente.listPrompts();
    expect(prompts.map((p) => p.name)).toEqual(["estudiar_proyectos"]);
    const r = await cliente.getPrompt({ name: "estudiar_proyectos", arguments: { carpeta: "~/Proyectos" } });
    const texto = (r.messages[0].content as { text: string }).text;
    expect(texto).toContain('propuesta: "~/Proyectos"');
    for (const t of ["estudio_iniciar", "estudio_avance", "estudio_registrar_proyecto", "estudio_registrar_casos", "estudio_concluir"]) expect(texto).toContain(t);
  });

  test("la misma rutina está como tool, para clientes sin prompts", async () => {
    const cliente = await conectar();
    const prompt = await cliente.getPrompt({ name: "estudiar_proyectos", arguments: { carpeta: "~/Proyectos", nombre: "Empresa" } });
    const r = await cliente.callTool({ name: "estudio_rutina", arguments: { carpeta: "~/Proyectos", nombre: "Empresa" } });
    expect(r.isError).toBeFalsy();
    expect((r.structuredContent as { rutina: string }).rutina).toBe((prompt.messages[0].content as { text: string }).text);
  });

  test("de principio a fin: métricas, soporte calculado y evidencia inventada descartada", async () => {
    const cliente = await conectar({ FILES, DB: d1Falsa(), WEB_URL: "https://koji.test" }, "clau@empresa.cl");
    const llamarE = async (name: string, args: Record<string, unknown>) => {
      const r = await cliente.callTool({ name, arguments: args });
      if (r.isError) throw new Error(JSON.stringify(r.content));
      return r.structuredContent as any;
    };
    const ini = await llamarE("estudio_iniciar", { nombre: "Empresa", carpeta: "~/Proyectos" });
    expect(ini.pagina).toBe(`https://koji.test/estudios/${ini.estudio}`);
    const id = ini.estudio;

    await llamarE("estudio_avance", { estudio: id, fase: "inventario", mensaje: "3 proyectos", archivos_leidos: 0 });
    await llamarE("estudio_registrar_proyecto", { estudio: id, ...proyecto("Edificio A") });
    await llamarE("estudio_registrar_proyecto", { estudio: id, ...proyecto("Edificio B") });
    await llamarE("estudio_registrar_proyecto", { estudio: id, ...proyecto("Casa C", false), calidad: { versiones: 3, actas: 0, especificaciones: 0, trazabilidad: 0 } });
    await llamarE("estudio_avance", { estudio: id, fase: "evidencia", mensaje: "Leí las actas", archivos_leidos: 7 });

    const sinProyecto = await cliente.callTool({ name: "estudio_registrar_casos", arguments: { estudio: id, casos: [caso("Otro")] } });
    expect(sinProyecto.isError).toBe(true);
    const { casos } = await llamarE("estudio_registrar_casos", { estudio: id, casos: [caso("Edificio A"), caso("Edificio A"), caso("Edificio B")] });
    expect(casos).toHaveLength(3);

    const fin = await llamarE("estudio_concluir", {
      estudio: id,
      calidad_global: { nivel: "media", explicacion: "Dos proyectos con actas" },
      perfiles: [{ disciplina: "sanitaria", resumen: "Defiende la pendiente", criterios: [
        { enunciado: "El colector no cambia de cota", tipo: "prioridad", evidencia: casos.map((c: any) => c.id) },
        { enunciado: "Solo en un caso", tipo: "otro", evidencia: [casos[0].id, "caso-inventado"] },
      ] }],
      coordinador: { resumen: "Cede lo flexible", criterios: [{ enunciado: "Cede eléctrica", tipo: "prioridad", fuentes: ["EETT.pdf"] }] },
      patrones: [{ interferencia: "AS contra eléctrica", resolucion: "Se desvía la eléctrica", casos: [casos[0].id] }],
      limitaciones: ["Sin casos de gas"],
    });
    expect(fin.criterios.map((c: any) => [c.confianza, c.soporte_casos, c.proyectos])).toEqual([["alta", 3, 2], ["baja", 1, 1], ["baja", 0, 0]]);
    expect(fin.evidencia_descartada).toEqual(["caso-inventado"]);
    expect(fin.metricas).toMatchObject({
      proyectos: 3, aptos: 2, archivos: 114, archivos_leidos: 7, casos: 3, criterios: 3,
      casos_por_disciplina: { sanitaria: 3, electrica: 3 },
      cesiones: [{ cede: "electrica", ante: "sanitaria", veces: 3 }],
      criterios_por_confianza: { alta: 1, media: 0, baja: 2 },
    });
    expect(fin.metricas.calidad_promedio).toEqual({ versiones: 2.3, actas: 2, especificaciones: 1.3, trazabilidad: 1.3 });

    const cerrado = await cliente.callTool({ name: "estudio_avance", arguments: { estudio: id, fase: "resultado", mensaje: "x" } });
    expect((cerrado.content as { text: string }[])[0].text).toContain("ya terminó");
  });
});

describe("sin construir y sin conexión", () => {
  test("cubicacion avisa que no está implementada", async () => {
    const r = await llamar("cubicacion", { documento: "d-plano" });
    expect(r.error).toBe(true);
    expect(r.texto).toContain("no está implementada");
  });

  test("sin el binding FILES, las tools de lectura lo dicen", async () => {
    const r = await (await conectar({} as { FILES: Fetcher })).callTool({ name: "read_files", arguments: {} });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r.content)).toContain("falta el binding FILES");
  });

  test("las rutas pedidas son las del contrato", () => {
    for (const r of pedidas) expect(r).toMatch(/^\/(proyectos|documentos|versiones)/);
  });
});

describe("cargar_conocimiento_agente", () => {
  const recibidas: { url: string; usuario: string | null; cuerpo: any }[] = [];
  const AGENTES = {
    async fetch(req: Request) {
      const cuerpo = await req.json();
      recibidas.push({ url: new URL(req.url).pathname, usuario: req.headers.get("X-Koji-Usuario"), cuerpo });
      if (new URL(req.url).pathname.includes("/p-no/")) return Response.json({ error: "El proyecto no existe." }, { status: 404 });
      return Response.json({ contexto: { markdown: "# Especialista en gas\n## Conocimiento del profesional", fuentes: ["local: criterios.md"], actualizado_en: "x" }, tokens: 10 });
    },
  } as unknown as Fetcher;
  const args = (proyecto: string) => ({ proyecto, rol: "gas", archivos: [{ nombre: "criterios.md", contenido: "Calefont fuera del baño." }] });

  test("manda los archivos al rol con el correo de la cuenta y devuelve el contexto", async () => {
    const r = await (await conectar({ FILES, AGENTES }, "ana@koji.cl")).callTool({ name: "cargar_conocimiento_agente", arguments: args("p1") });
    expect(r.isError).toBeFalsy();
    expect(recibidas.at(-1)).toEqual({
      url: "/api/agentes/proyectos/p1/contextos/gas/conocimiento",
      usuario: "ana@koji.cl",
      cuerpo: { archivos: [{ nombre: "criterios.md", contenido: "Calefont fuera del baño." }] },
    });
    expect((r.structuredContent as any).fuentes).toEqual(["local: criterios.md"]);
  });

  test("los errores del Worker llegan al modelo", async () => {
    const r = await (await conectar({ FILES, AGENTES })).callTool({ name: "cargar_conocimiento_agente", arguments: args("p-no") });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r.content)).toContain("El proyecto no existe.");
  });

  test("rechaza un rol que no existe", async () => {
    const r = await (await conectar({ FILES, AGENTES })).callTool({ name: "cargar_conocimiento_agente", arguments: { ...args("p1"), rol: "estructural" } });
    expect(r.isError).toBe(true);
  });

  test("sin el binding AGENTES lo dice", async () => {
    const r = await (await conectar({ FILES })).callTool({ name: "cargar_conocimiento_agente", arguments: args("p1") });
    expect(r.isError).toBe(true);
    expect(JSON.stringify(r.content)).toContain("falta el binding AGENTES");
  });
});
