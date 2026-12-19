// Panel MCP App de ver_plano: recibe el resumen de la tool, pide la geometría con geometria_plano
// (tool que solo ve la app) y arma la maqueta con Three.js. Eje Z hacia arriba: el plano queda en
// XY como en el CAD. Se dibuja solo cuando algo cambia (sin bucle de animación).
import { App, applyDocumentTheme, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type CapaMaqueta, type DisciplinaMaqueta, type Maqueta, NIVELES, type NivelChoque } from "../src/maqueta-tipos";

interface Resumen {
  documento: { id: string; nombre: string };
  version: number;
  unidades: string;
}

const COLOR: Record<DisciplinaMaqueta, string> = {
  estructura: "#8b929e",
  arquitectura: "#c49a5a",
  otra: "#7d8796",
  sanitaria: "#2f8fd8",
  electrica: "#d9a514",
  clima: "#2fae94",
  gas: "#e0702f",
};
const NOMBRE: Record<DisciplinaMaqueta, string> = {
  estructura: "Estructura",
  arquitectura: "Arquitectura",
  otra: "Otras capas",
  sanitaria: "Sanitaria",
  electrica: "Eléctrica",
  clima: "Clima",
  gas: "Gas",
};
const COLOR_CHOQUE: Record<NivelChoque, string> = { grave: "#e5484d", medio: "#f5a524", agudo: "#8e7cf0" };
/** Las que se levantan como muros; el resto se dibuja como líneas sobre su nivel. */
const LEVANTADAS = new Set<DisciplinaMaqueta>(["estructura", "arquitectura"]);
/** Sobre la base (estructura, arquitectura y otras) va un nivel por instalación. */
const BASE = new Set<DisciplinaMaqueta>(["estructura", "arquitectura", "otra"]);
/** Cuerpos cerrados que se extruyen como sólidos; los demás quedan como contorno. */
const MAX_SOLIDOS = 3000;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fmt = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 });

const app = new App({ name: "koji-plano", version: "0.1.0" }, {}, { autoResize: true });

// ---------- escena ----------
const lienzo = $("lienzo");
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
lienzo.prepend(renderer.domElement);
const escena = new THREE.Scene();
const camara = new THREE.PerspectiveCamera(40, 1, 0.1, 1000);
camara.up.set(0, 0, 1);
const controles = new OrbitControls(camara, renderer.domElement);
controles.screenSpacePanning = true;
escena.add(new THREE.HemisphereLight(0xffffff, 0x8a8f98, 2.2));
const sol = new THREE.DirectionalLight(0xffffff, 1.4);
sol.position.set(0.6, -0.8, 1.2);
escena.add(sol);

const dibujar = () => renderer.render(escena, camara);
controles.addEventListener("change", dibujar);
new ResizeObserver(() => {
  const { clientWidth: w, clientHeight: h } = lienzo;
  if (!w || !h) return;
  renderer.setSize(w, h, false);
  camara.aspect = w / h;
  camara.updateProjectionMatrix();
  dibujar();
}).observe(lienzo);

// ---------- estado ----------
let maqueta: Maqueta | null = null;
let resumen: Resumen | null = null;
let separacion = 0;
let explotada = true;
let en2d = false;
/** Un grupo por disciplina: se sube o baja de nivel y se prende o apaga entero. */
const grupos = new Map<DisciplinaMaqueta, THREE.Group>();
const ocultas = new Set<DisciplinaMaqueta>();
const marcadores: THREE.Mesh[] = [];
let pines: THREE.Group | null = null;

/** Altura de cada disciplina en la vista explotada. */
function nivelDe(d: DisciplinaMaqueta, presentes: DisciplinaMaqueta[]): number {
  if (BASE.has(d)) return 0;
  return presentes.filter((p) => !BASE.has(p)).indexOf(d) + 1;
}

function armar(m: Maqueta) {
  maqueta = m;
  separacion = Math.max(m.altura * 1.6, m.tamano * 0.05);
  const presentes = NIVELES.filter((d) => m.capas.some((c) => c.disciplina === d));
  for (const d of presentes) {
    const grupo = new THREE.Group();
    grupo.userData.nivel = nivelDe(d, presentes);
    for (const capa of m.capas.filter((c) => c.disciplina === d)) grupo.add(...objetosDe(capa, m.altura));
    grupos.set(d, grupo);
    escena.add(grupo);
  }
  armarPines(m);
  const piso = new THREE.GridHelper(m.tamano * 1.2, 24, 0x9aa1ad, 0x9aa1ad);
  piso.rotation.x = Math.PI / 2;
  (piso.material as THREE.Material).opacity = 0.18;
  (piso.material as THREE.Material).transparent = true;
  escena.add(piso);
  camara.near = m.tamano / 2000;
  camara.far = m.tamano * 30;
  armarLeyenda(presentes);
  armarChoques(m);
  ubicar();
  centrar();
  $("aviso").hidden = true;
}

function objetosDe(capa: CapaMaqueta, altura: number): THREE.Object3D[] {
  const color = new THREE.Color(COLOR[capa.disciplina]);
  const objetos: THREE.Object3D[] = [];
  const levantada = LEVANTADAS.has(capa.disciplina);
  const alto = capa.disciplina === "arquitectura" ? altura * 0.85 : altura;

  // Contornos: siempre como líneas (arriba si la capa se levanta).
  const segs: number[] = [];
  const z = levantada ? alto : 0;
  for (let i = 0; i < capa.lineas.length; i += 4) {
    segs.push(capa.lineas[i], capa.lineas[i + 1], z, capa.lineas[i + 2], capa.lineas[i + 3], z);
  }
  for (const c of capa.cuerpos) {
    const n = c.length / 2;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      segs.push(c[2 * i], c[2 * i + 1], z, c[2 * j], c[2 * j + 1], z);
    }
  }
  if (segs.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(segs, 3));
    objetos.push(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color })));
  }

  if (levantada) {
    // Cada línea suelta se levanta como un paño de muro.
    const paños: number[] = [];
    for (let i = 0; i < capa.lineas.length; i += 4) {
      const [x1, y1, x2, y2] = [capa.lineas[i], capa.lineas[i + 1], capa.lineas[i + 2], capa.lineas[i + 3]];
      paños.push(x1, y1, 0, x2, y2, 0, x2, y2, alto, x1, y1, 0, x2, y2, alto, x1, y1, alto);
    }
    if (paños.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(paños, 3));
      g.computeVertexNormals();
      objetos.push(new THREE.Mesh(g, material(color, 0.55)));
    }
  }

  // Cuerpos cerrados: sólidos (altos si la capa se levanta, delgados si es instalación).
  const solidos: THREE.BufferGeometry[] = [];
  for (const c of capa.cuerpos.slice(0, MAX_SOLIDOS)) {
    const forma = new THREE.Shape();
    forma.moveTo(c[0], c[1]);
    for (let i = 2; i < c.length; i += 2) forma.lineTo(c[i], c[i + 1]);
    try {
      solidos.push(new THREE.ExtrudeGeometry(forma, { depth: levantada ? alto : altura * 0.12, bevelEnabled: false }));
    } catch {
      // Un contorno que se cruza a sí mismo no se puede triangular: queda solo la línea.
    }
  }
  if (solidos.length) {
    const g = mergeGeometries(solidos);
    for (const s of solidos) s.dispose();
    if (g) objetos.push(new THREE.Mesh(g, material(color, levantada ? 0.35 : 0.6)));
  }
  return objetos;
}

function material(color: THREE.Color, opacidad: number) {
  return new THREE.MeshLambertMaterial({ color, transparent: true, opacity: opacidad, side: THREE.DoubleSide, depthWrite: false });
}

/** Choques: una esfera sobre la maqueta unida al piso por un palito. */
function armarPines(m: Maqueta) {
  pines = new THREE.Group();
  const radio = m.tamano * 0.007;
  const esfera = new THREE.SphereGeometry(radio, 16, 12);
  for (const c of m.choques) {
    const color = new THREE.Color(COLOR_CHOQUE[c.nivel]);
    const pin = new THREE.Mesh(esfera, new THREE.MeshBasicMaterial({ color }));
    pin.userData.choque = c;
    marcadores.push(pin);
    const palo = new THREE.BufferGeometry();
    palo.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 1], 3));
    const linea = new THREE.Line(palo, new THREE.LineBasicMaterial({ color }));
    const grupo = new THREE.Group();
    grupo.position.set(c.punto[0], c.punto[1], 0);
    grupo.add(pin, linea);
    pines.add(grupo);
  }
  escena.add(pines);
}

/** Sube cada disciplina a su nivel y pone los pines sobre lo más alto. */
function ubicar() {
  if (!maqueta) return;
  let tope = maqueta.altura;
  for (const [d, g] of grupos) {
    g.position.z = explotada && !en2d ? g.userData.nivel * separacion : 0;
    g.visible = !ocultas.has(d);
    if (g.visible) tope = Math.max(tope, g.position.z + (LEVANTADAS.has(d) ? maqueta.altura : maqueta.altura * 0.12));
  }
  const alto = tope + maqueta.altura * 0.8;
  for (const grupo of pines?.children ?? []) {
    const [pin, linea] = grupo.children;
    grupo.visible = !nivelesOcultos.has(pin.userData.choque.nivel);
    pin.position.z = alto;
    linea.scale.z = alto;
  }
  dibujar();
}

function centrar() {
  if (!maqueta) return;
  const t = maqueta.tamano;
  controles.enableRotate = !en2d;
  if (en2d) {
    camara.position.set(0, 0, t * 1.25);
    controles.target.set(0, 0, 0);
  } else {
    const niveles = Math.max(0, ...[...grupos.values()].map((g) => g.userData.nivel as number));
    const medio = explotada ? (niveles * separacion) / 2 : 0;
    camara.position.set(t * 0.55, -t * 0.75, t * 0.55 + medio);
    controles.target.set(0, 0, medio);
  }
  controles.update();
  dibujar();
}

// ---------- leyenda y choques ----------
function armarLeyenda(presentes: DisciplinaMaqueta[]) {
  const lista = $("disciplinas");
  lista.replaceChildren(
    ...presentes.map((d) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("aria-pressed", "true");
      const muestra = document.createElement("span");
      muestra.className = "muestra";
      muestra.style.background = COLOR[d];
      b.append(muestra, NOMBRE[d]);
      b.addEventListener("click", () => {
        if (ocultas.has(d)) ocultas.delete(d);
        else ocultas.add(d);
        b.setAttribute("aria-pressed", String(!ocultas.has(d)));
        ubicar();
      });
      li.append(b);
      return li;
    }),
  );
}

/** Niveles de choque apagados. Con muchos choques, los agudos parten apagados para no tapar la maqueta. */
const nivelesOcultos = new Set<NivelChoque>();

function armarChoques(m: Maqueta) {
  const p = $("choques");
  if (!m.choques.length) {
    p.textContent = "Sin choques detectados.";
    return;
  }
  const cuenta = { grave: 0, medio: 0, agudo: 0 };
  for (const c of m.choques) cuenta[c.nivel]++;
  if (m.choques.length > 40 && cuenta.agudo < m.choques.length) nivelesOcultos.add("agudo");
  p.replaceChildren("Choques:");
  for (const n of (["grave", "medio", "agudo"] as const).filter((n) => cuenta[n])) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "nivel";
    b.style.color = COLOR_CHOQUE[n];
    b.textContent = `${cuenta[n]} ${n}${cuenta[n] > 1 ? "s" : ""}`;
    b.setAttribute("aria-pressed", String(!nivelesOcultos.has(n)));
    b.addEventListener("click", () => {
      if (nivelesOcultos.has(n)) nivelesOcultos.delete(n);
      else nivelesOcultos.add(n);
      b.setAttribute("aria-pressed", String(!nivelesOcultos.has(n)));
      ubicar();
    });
    p.append(" ", b);
  }
  p.append(" · toca uno en la maqueta para preguntar por él");
}

// ---------- puntero sobre los choques ----------
const rayo = new THREE.Raycaster();
const puntero = new THREE.Vector2();
const etiqueta = $("etiqueta");

function choqueBajo(e: PointerEvent) {
  const caja = renderer.domElement.getBoundingClientRect();
  puntero.set(((e.clientX - caja.left) / caja.width) * 2 - 1, -((e.clientY - caja.top) / caja.height) * 2 + 1);
  rayo.setFromCamera(puntero, camara);
  return rayo.intersectObjects(marcadores.filter((m) => m.parent?.visible), false)[0]?.object.userData.choque as Maqueta["choques"][number] | undefined;
}

renderer.domElement.addEventListener("pointermove", (e) => {
  const c = choqueBajo(e);
  renderer.domElement.style.cursor = c ? "pointer" : "";
  etiqueta.hidden = !c;
  if (!c) return;
  const caja = lienzo.getBoundingClientRect();
  etiqueta.style.left = `${e.clientX - caja.left}px`;
  etiqueta.style.top = `${e.clientY - caja.top}px`;
  etiqueta.textContent = `${c.nivel[0].toUpperCase()}${c.nivel.slice(1)}: ${c.a} ↔ ${c.b}${c.area !== undefined ? ` · ${fmt.format(c.area)} ${maqueta?.unidades ?? ""}²` : ""}`;
});

let abajo: { x: number; y: number } | null = null;
renderer.domElement.addEventListener("pointerdown", (e) => (abajo = { x: e.clientX, y: e.clientY }));
renderer.domElement.addEventListener("pointerup", async (e) => {
  // Un arrastre (girar la maqueta) no es un clic.
  if (!abajo || Math.hypot(e.clientX - abajo.x, e.clientY - abajo.y) > 5) return;
  const c = choqueBajo(e);
  if (!c || !maqueta || !resumen) return;
  const x = fmt.format(c.punto[0] + maqueta.centro[0]);
  const y = fmt.format(c.punto[1] + maqueta.centro[1]);
  const texto =
    `En el plano "${resumen.documento.nombre}" (versión ${resumen.version}), explícame el choque ${c.nivel} ` +
    `entre las capas ${c.a} y ${c.b} cerca de (${x}; ${y}). ¿Qué es y cómo se resuelve?`;
  try {
    await app.sendMessage({ role: "user", content: [{ type: "text", text: texto }] });
  } catch (error) {
    console.error("sendMessage:", error);
  }
});

// ---------- barra ----------
const boton2d = $("vista-2d");
const botonNiveles = $("explotar");
boton2d.addEventListener("click", () => {
  en2d = !en2d;
  boton2d.setAttribute("aria-pressed", String(en2d));
  botonNiveles.toggleAttribute("disabled", en2d);
  ubicar();
  centrar();
});
botonNiveles.addEventListener("click", () => {
  explotada = !explotada;
  botonNiveles.setAttribute("aria-pressed", String(explotada));
  ubicar();
  centrar();
});
$("centrar").addEventListener("click", centrar);
const completa = $("completa");
completa.addEventListener("click", async () => {
  const modo = app.getHostContext()?.displayMode === "fullscreen" ? "inline" : "fullscreen";
  try {
    await app.requestDisplayMode({ mode: modo });
  } catch (error) {
    console.error("requestDisplayMode:", error);
  }
});

// ---------- host ----------
function aplicarContexto(ctx: McpUiHostContext | undefined) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.availableDisplayModes) completa.hidden = !ctx.availableDisplayModes.includes("fullscreen");
  if (ctx.displayMode) document.documentElement.classList.toggle("llena", ctx.displayMode !== "inline");
  const dim = ctx.containerDimensions;
  if (dim && "height" in dim) document.documentElement.style.setProperty("--alto-host", `${Math.floor(dim.height)}px`);
}

function avisar(texto: string) {
  const a = $("aviso");
  a.textContent = texto;
  a.hidden = false;
}

const textoDe = (r: { content?: { type: string; text?: string }[] }) =>
  r.content?.find((c) => c.type === "text")?.text ?? "No se pudo cargar el plano.";

app.addEventListener("toolresult", async (r) => {
  if (r.isError || !r.structuredContent) return avisar(textoDe(r));
  resumen = r.structuredContent as unknown as Resumen;
  $("titulo").textContent = resumen.documento.nombre;
  $("subtitulo").textContent = `Versión ${resumen.version} · unidades: ${resumen.unidades} · alturas ilustrativas`;
  try {
    const g = await app.callServerTool({
      name: "geometria_plano",
      arguments: { documento: resumen.documento.id, version: resumen.version },
    });
    if (g.isError || !g.structuredContent) return avisar(textoDe(g));
    const m = g.structuredContent as unknown as Maqueta;
    if (!m.capas.length) return avisar("El plano no tiene geometría para dibujar.");
    armar(m);
    if (m.omitidas) $("subtitulo").textContent += ` · ${m.omitidas} elementos sin dibujar (lejos del resto o por tamaño)`;
  } catch (error) {
    console.error("geometria_plano:", error);
    avisar("No se pudo cargar la geometría del plano.");
  }
});
app.addEventListener("hostcontextchanged", aplicarContexto);

await app.connect();
aplicarContexto(app.getHostContext());
