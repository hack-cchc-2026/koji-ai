"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { IfcAPI } from "web-ifc";

import type { Observacion, Revision, Rol } from "@/api/agentes-tipos";
import { errorDeRespuesta } from "@/api/client";
import { IndicadorScroll } from "@/components/indicador-scroll";
import { cx, MensajeError } from "@/components/ui";
import type { Cambio3D } from "@/lib/generar-v2";
import { leerModelo } from "@/lib/ifc";
import { curva, EASE, movimientoReducido } from "@/lib/movimiento";
import { SelloDecision } from "./decision";

/**
 * Visor del IFC de una revisión: el mismo archivo que se descarga, así que muestra lo que recibe
 * Revit. Recintos en maqueta blanca, trazos CAD de referencia y un pin por observación,
 * del color de su agente. Clic en un pin = elegir esa observación.
 *
 * Se carga con next/dynamic (sin SSR): three y web-ifc no entran al resto de la app.
 */

type Estado = { fase: "cargando" } | { fase: "error"; error: Error } | { fase: "listo"; recintos: number; muros: number; trazos: number; tuberias: number };

/** Grupos de la leyenda: cada uno se puede ocultar, como los filtros de Navisworks. */
type Grupo = "muros" | "vigas" | "aguaFria" | "aguaCaliente" | "alcantarillado" | "recintos" | "estructura" | "sanitario" | "electrico" | "arquitectura" | "otros";
const GRUPOS: { id: Grupo; nombre: string; token: string }[] = [
  { id: "muros", nombre: "Muros", token: "borde-fuerte" },
  { id: "vigas", nombre: "Vigas", token: "texto-2" },
  { id: "aguaFria", nombre: "Agua fría", token: "agente-sanitario" },
  { id: "aguaCaliente", nombre: "Agua caliente", token: "agente-gas" },
  { id: "alcantarillado", nombre: "Alcantarillado", token: "agente-arquitecto" },
  { id: "recintos", nombre: "Recintos (piso)", token: "borde" },
  { id: "sanitario", nombre: "Sanitario · artefactos y cañerías", token: "agente-sanitario" },
  { id: "electrico", nombre: "Eléctrico · circuitos", token: "agente-electrico" },
  { id: "estructura", nombre: "Estructura · trazos", token: "texto" },
  { id: "arquitectura", nombre: "Arquitectura · trazos", token: "agente-arquitecto" },
  { id: "otros", nombre: "Otros trazos", token: "texto-2" },
];
/** A qué disciplina pertenece una capa CAD (prefijos chilenos S-, EL-, E-, A- y nombres comunes). */
/** Red de un tramo de tubería del modelo 3D, por su capa CAD. */
function redDeCapa(capa: string): "aguaFria" | "aguaCaliente" | "alcantarillado" {
  const c = capa.toLowerCase();
  if (/caliente|hot|\bacs?\b|s-ap-cal/.test(c)) return "aguaCaliente";
  if (/alcantar|desag|sewer|dren|^s-alc/.test(c)) return "alcantarillado";
  return "aguaFria";
}
function grupoDeCapa(capa: string): "estructura" | "sanitario" | "electrico" | "arquitectura" | "otros" {
  const c = capa.toLowerCase();
  if (/^s-|alcantar|agua|sanit|tuber|cañer|caner|desag/.test(c)) return "sanitario";
  if (/^el-|electr|circ|alumb|enchuf|lumin|tabler/.test(c)) return "electrico";
  if (/^e-|estruct|hormig|viga|losa|pilar|fierro|armad/.test(c)) return "estructura";
  if (/^a-|muro|arquit|tabiq|ventana|puerta/.test(c)) return "arquitectura";
  return "otros";
}
const NOMBRE_GRUPO: Record<string, string> = {
  aguaFria: "Tubería de agua fría", aguaCaliente: "Tubería de agua caliente", alcantarillado: "Tubería de alcantarillado",
  sanitario: "Cañería sanitaria", electrico: "Circuito eléctrico", estructura: "Elemento de estructura",
  arquitectura: "Trazo de arquitectura", otros: "Trazo CAD",
};
/** Nombre corto del rótulo 3D sobre cada elemento del choque. */
const NOMBRE_CORTO: Partial<Record<Grupo, string>> = {
  aguaFria: "Agua fría", aguaCaliente: "Agua caliente", alcantarillado: "Alcantarillado", sanitario: "Artefacto sanitario",
  electrico: "Circuito eléctrico", estructura: "Estructura", arquitectura: "Arquitectura", otros: "Trazo CAD",
};
/** Cómo se dice cada red en una frase simple. */
const RED_SIMPLE: Record<string, string> = {
  aguaFria: "la cañería de agua fría", aguaCaliente: "la cañería de agua caliente", alcantarillado: "la tubería de alcantarillado",
  sanitario: "la cañería sanitaria", electrico: "el circuito eléctrico",
};

/**
 * Primera línea de la ficha en palabras simples, armada solo con lo que se encontró en el punto
 * (redes y muros o vigas). La pasada se nombra solo si la observación habla de ella.
 */
function fraseSimple(h: Pick<Hallazgo, "capas" | "muros" | "vigas">, texto: string): string | null {
  const redes = [...new Set(h.capas.map((c) => RED_SIMPLE[c.grupo] ?? RED_SIMPLE[grupoDeCapa(c.capa)]).filter(Boolean))];
  const obstaculo = h.muros.length ? "el muro" : h.vigas.length ? "la viga" : null;
  const mayus = (t: string) => t[0].toUpperCase() + t.slice(1);
  if (redes.length && obstaculo) {
    const pasada = /pasada|abertura|perforaci|sin vano|sleeve/i.test(texto) ? " y no hay pasada (abertura) dibujada" : "";
    return `${mayus(redes.join(" y "))} ${redes.length > 1 ? "cruzan" : "cruza"} ${obstaculo}${pasada}.`;
  }
  if (redes.length > 1) return `${mayus(redes.slice(0, -1).join(", "))} y ${redes.at(-1)} se cruzan en el mismo punto.`;
  return null;
}
const SEVERIDAD: Record<string, string> = { alta: "Alta", media: "Media", baja: "Baja" };
/** Color del pin por gravedad: lo grave se reconoce sin hacer clic. */
const TOKEN_SEVERIDAD: Record<string, string> = { alta: "peligro", media: "aviso", baja: "texto-2" };
const ORDEN_SEVERIDAD = ["alta", "media", "baja"];
/** Cuántas observaciones caben como botones sobre el modelo sin taparlo. */
const MAX_BOTONES = 6;

/** Lo que se encontró en el punto de la interferencia elegida. */
interface Hallazgo { id: string; muros: string[]; vigas: string[]; capas: { capa: string; grupo: string }[]; porGuid: boolean; x: number; y: number; z: number }

interface Props {
  url: string;
  /** Las observaciones visibles (con el filtro aplicado). Las demás esconden su pin. */
  observaciones: Observacion[];
  seleccion: string | null;
  onSeleccion: (id: string | null) => void;
  /** Nombre del plano del que sale el modelo, para decir de dónde emerge el 3D. */
  plano?: string;
  /** Alto del visor: fijo en una tarjeta, o "h-full" dentro de la escena. */
  alto?: string;
  /**
   * Todas las observaciones de la revisión (sin filtro): así cada una tiene su pin aunque la
   * escena se arme con un filtro puesto. Sin esto, solo las de `observaciones`.
   */
  todas?: Observacion[];
  /** Avisa qué observaciones quedaron con pin en el modelo (las demás no tienen dónde ir en 3D). */
  alPines?: (ids: ReadonlySet<string>) => void;
  /**
   * Cambios de la v2 ya aplicados ("Generar v2 con IA"): cada uno aparece animado junto al pin de
   * su observación. Sin esta prop el visor no dibuja nada de la v2.
   */
  cambios?: Cambio3D[];
  /** La revisión, para el sello de decisión de la ficha. */
  rev?: Revision;
  /** Abre el mismo panel de decisión que la lista (`abrirDecision` de vista-revision). */
  alDecidir?: (id: string, desde?: HTMLElement | null) => void;
}

interface Escena {
  /** Muestra solo los pines visibles y agranda el elegido. */
  mostrar: (visibles: Set<string>, seleccion: string | null) => void;
  /** Muestra u oculta un grupo de la leyenda. */
  grupo: (g: Grupo, visible: boolean) => void;
  /** Vuelve la cámara a la vista inicial del modelo. */
  general: () => void;
  /** Muestra solo un piso (null = todos). */
  piso: (nombre: string | null) => void;
  /** Deja en la escena exactamente estos cambios de la v2: los nuevos entran animados. */
  cambios: (lista: Cambio3D[]) => void;
}

/**
 * La forma de algo agregado en la v2, en metros, con el origen en el piso: ducto vertical, pasada
 * (manga con su sello a media altura), cámara baja, tabique, tramo de cañería en el piso, artefacto o
 * una marca. `crece` dice por qué eje entra animado; `alto`, dónde va el rótulo.
 */
function formaAgregada(forma: Cambio3D["forma"] & string, material: (opacidad?: number) => THREE.Material) {
  const grupo = new THREE.Group();
  const malla = (g: THREE.BufferGeometry, x: number, y: number, z = 0, opacidad?: number) => {
    const m = new THREE.Mesh(g, material(opacidad));
    m.position.set(x, y, z);
    grupo.add(m);
    return m;
  };
  if (forma === "ducto") {
    malla(new THREE.CylinderGeometry(0.09, 0.09, 2.4, 24), 0, 1.2);
    return { grupo, alto: 2.4, crece: "y" as const };
  }
  if (forma === "pasada") {
    malla(new THREE.CylinderGeometry(0.06, 0.06, 0.6, 20), 0, 1, 0).rotation.z = Math.PI / 2;
    malla(new THREE.TorusGeometry(0.12, 0.025, 10, 32), 0, 1, 0).rotation.y = Math.PI / 2;
    return { grupo, alto: 1.2, crece: "todo" as const };
  }
  if (forma === "camara") {
    malla(new THREE.BoxGeometry(0.6, 0.3, 0.6), 0, 0.15);
    return { grupo, alto: 0.4, crece: "y" as const };
  }
  if (forma === "tabique") {
    malla(new THREE.BoxGeometry(1.2, 2.4, 0.1), 0, 1.2, 0, 0.5);
    return { grupo, alto: 2.4, crece: "y" as const };
  }
  if (forma === "trazado") {
    // Tramo de 1,5 m que sale del pin: crece a lo largo.
    malla(new THREE.CylinderGeometry(0.05, 0.05, 1.5, 16), 0.75, 0.15).rotation.z = Math.PI / 2;
    return { grupo, alto: 0.4, crece: "x" as const };
  }
  if (forma === "artefacto") {
    malla(new THREE.BoxGeometry(0.45, 0.8, 0.45), 0, 0.4);
    return { grupo, alto: 0.9, crece: "y" as const };
  }
  malla(new THREE.OctahedronGeometry(0.15), 0, 1.2);
  return { grupo, alto: 1.4, crece: "todo" as const };
}

/** Viaje de la cámara a un cruce: entre --dur-largo y --dur-escena, porque recorre la maqueta. */
const VIAJE_MS = 600;

/** Escalón de la ficha: cada línea entra 50 ms después de la anterior (DESIGN.md, "Movimiento"). */
const linea = (i: number) => ({ animationDelay: `${i * 50}ms` });

/** Nombres de capa CAD (EL-ALUMB, S-AP-CAL, A-MURO…): en la ficha van como chips, no como prosa. */
const CAPA = /\b[A-Z]{1,4}(?:-[A-Z0-9]+)+\b/;
/** Sobre este largo (≈ 4 líneas a 52 caracteres) el cuerpo se pliega con "Ver más". */
const LARGO_PLEGADO = 210;

/** Parte el detalle en 2–3 bloques de frases completas para que no se lea como ladrillo. */
function bloquesDetalle(texto: string): string[] {
  const lineas = texto.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  // Si ya trae viñetas o párrafos, se respetan.
  if (lineas.length > 1) return lineas.map((l) => l.replace(/^[-•·*]\s+/, ""));
  const frases = texto.trim().split(/(?<=[.;:])\s+(?=[A-ZÁÉÍÓÚÑ¿¡])/).filter(Boolean);
  if (frases.length <= 3) return frases;
  const por = Math.ceil(frases.length / 3);
  return Array.from({ length: Math.ceil(frases.length / por) }, (_, k) => frases.slice(k * por, k * por + por).join(" "));
}

/** Un bloque del cuerpo: los nombres de capa van como chips mono pequeños, el resto como prosa. */
function Bloque({ texto }: { texto: string }) {
  const partes = texto.split(new RegExp(`(${CAPA.source})`));
  return (
    <p>
      {partes.map((t, i) => i % 2
        ? <code key={i} className="mx-px whitespace-nowrap border border-borde bg-superficie-2 px-1 py-px font-mono text-rotulo text-texto">{t}</code>
        : t)}
    </p>
  );
}

/** Cuerpo de la ficha: bloques con aire, ancho de lectura de ~52 caracteres y "Ver más" si es largo. */
function CuerpoFicha({ texto }: { texto: string }) {
  const [abierto, setAbierto] = useState(false);
  const bloques = bloquesDetalle(texto);
  const largo = texto.length > LARGO_PLEGADO;
  const vistos = largo && !abierto ? bloques.slice(0, 1) : bloques;
  return (
    <div className="grid max-w-[52ch] gap-2 text-meta leading-normal text-texto-2">
      <div className={largo && !abierto ? "line-clamp-4" : "grid gap-2"}>
        {vistos.map((b, i) => <Bloque key={i} texto={b} />)}
      </div>
      {largo && (
        <button type="button" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto}
          className="justify-self-start text-meta font-medium text-acento hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento">
          {abierto ? "Ver menos" : "Ver más"}
        </button>
      )}
    </div>
  );
}

/** Mientras se descarga y se lee el IFC: rótulo y una barra que corre, para que el panel no quede vacío. */
function CargaModelo() {
  return (
    <div role="status" aria-live="polite" className="absolute inset-0 grid place-items-center">
      <div className="grid w-56 gap-2">
        <p className="rotulo text-texto-2">Cargando modelo 3D…</p>
        <div className="h-0.5 overflow-hidden bg-borde">
          <div className="h-full w-1/3 animate-[carga-modelo_1.1s_ease-in-out_infinite] bg-acento motion-reduce:w-full motion-reduce:animate-none" />
        </div>
        <p className="text-meta text-texto-3">Descargando el IFC y armando la maqueta.</p>
      </div>
      <style>{"@keyframes carga-modelo{from{transform:translateX(-100%)}to{transform:translateX(300%)}}"}</style>
    </div>
  );
}

export function VisorIfc({ url, observaciones, seleccion, onSeleccion, plano, alto = "h-140", todas, alPines, cambios, rev, alDecidir }: Props) {
  const caja = useRef<HTMLDivElement>(null);
  const escena = useRef<Escena | null>(null);
  const elegir = useRef(onSeleccion);
  const [estado, setEstado] = useState<Estado>({ fase: "cargando" });
  const [conteo, setConteo] = useState<Partial<Record<Grupo, number>>>({});
  const [ocultos, setOcultos] = useState<Set<Grupo>>(new Set());
  const [hallazgo, setHallazgo] = useState<Hallazgo | null>(null);
  const [pisos, setPisos] = useState<string[]>([]);
  const [piso, setPiso] = useState<string | null>(null);
  const [lista, setLista] = useState(false);
  // Qué observaciones tienen pin en el modelo (null: el modelo todavía no se arma).
  const [conPin, setConPin] = useState<ReadonlySet<string> | null>(null);
  const avisarPines = useRef(alPines);
  useEffect(() => {
    avisarPines.current = alPines;
  }, [alPines]);
  const panelLista = useRef<HTMLUListElement>(null);
  // Al abrir la lista, el foco entra en ella (en la elegida, si hay): se recorre con Tab y se cierra con Esc.
  useEffect(() => {
    if (!lista) return;
    const b = panelLista.current?.querySelector<HTMLButtonElement>("[aria-current]") ?? panelLista.current?.querySelector<HTMLButtonElement>("button");
    b?.focus({ preventScroll: true });
    b?.scrollIntoView({ block: "nearest" });
  }, [lista]);
  const obsPorId = new Map(observaciones.map((o) => [o.id, o]));
  const elegida = seleccion ? obsPorId.get(seleccion) : undefined;
  const tonoElegida = `var(--color-${TOKEN_SEVERIDAD[elegida?.severidad ?? ""] ?? "texto-2"})`;
  // Sobre el modelo van solo las más graves: con decenas de observaciones, los botones taparían
  // la maqueta. El resto sigue en la lista de observaciones de la escena.
  const ordenadas = [...observaciones].sort((a, b) => ORDEN_SEVERIDAD.indexOf(a.severidad) - ORDEN_SEVERIDAD.indexOf(b.severidad));
  const visibles = ordenadas.slice(0, MAX_BOTONES);
  if (elegida && !visibles.some((o) => o.id === elegida.id)) visibles.push(elegida);
  const ocultas = observaciones.length - visibles.length;
  // En el visor 3D todo lo que se lista son cruces del modelo: se nombran como interferencias.
  const nombreLista = "Interferencias";

  useEffect(() => {
    elegir.current = onSeleccion;
  }, [onSeleccion]);

  // Un rol por observación, para pintar los pines. Se lee al armar la escena.
  const roles = useRef(new Map<string, Rol>());
  const titulos = useRef(new Map<string, string>());
  const severidades = useRef(new Map<string, string>());
  const obsRef = useRef(new Map<string, Observacion>());
  useEffect(() => {
    for (const o of [...(todas ?? []), ...observaciones]) {
      roles.current.set(o.id, o.rol);
      obsRef.current.set(o.id, o);
      titulos.current.set(o.id, o.titulo);
      severidades.current.set(o.id, o.severidad);
    }
  }, [observaciones, todas]);

  useEffect(() => {
    const el = caja.current!;
    let cancelado = false;
    let limpiar = () => {};

    (async () => {
      const r = await fetch(url);
      if (!r.ok) throw await errorDeRespuesta(r);
      const api = new IfcAPI();
      api.SetWasmPath("/web-ifc/", true);
      await api.Init(undefined, true);
      const modelo = leerModelo(api, new Uint8Array(await r.arrayBuffer()));
      if (cancelado) return;

      const color = (token: string) => new THREE.Color(getComputedStyle(el).getPropertyValue(`--color-${token}`).trim());
      const scene = new THREE.Scene();
      const todo = new THREE.Box3();

      // Maqueta blanca: volúmenes opacos con luz (el techo más claro que los muros) y aristas finas.
      // Al elegir una observación, el resto pasa a fantasma y su recinto queda destacado.
      const cara = new THREE.MeshLambertMaterial({ color: color("borde"), transparent: true, opacity: 0.95, side: THREE.DoubleSide });
      const arista = new THREE.LineBasicMaterial({ color: color("texto-2"), transparent: true, opacity: 0.6 });
      const recintos: THREE.Mesh[] = [];
      const objetos: Record<Grupo, THREE.Object3D[]> = { muros: [], vigas: [], aguaFria: [], aguaCaliente: [], alcantarillado: [], recintos: [], estructura: [], sanitario: [], electrico: [], arquitectura: [], otros: [] };
      for (const rec of modelo.recintos) {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(rec.posiciones, 3));
        g.setIndex(new THREE.BufferAttribute(rec.indices, 1));
        g.applyMatrix4(new THREE.Matrix4().fromArray(rec.matriz));
        const malla = new THREE.Mesh(g, cara);
        recintos.push(malla);
        // Con muros, el recinto baja a una placa de piso: el volumen lo dan los muros.
        if (modelo.muros.length) g.scale(1, 0.04, 1);
        const ar = new THREE.LineSegments(new THREE.EdgesGeometry(g), arista);
        objetos.recintos.push(malla, ar);
        scene.add(malla, ar);
        g.computeBoundingBox();
        todo.union(g.boundingBox!);
      }

      // Muros de estructura: el volumen sólido de la maqueta.
      const muros: THREE.Mesh[] = [];
      // Índice GlobalId → malla: una interferencia puede nombrar exactamente sus dos elementos.
      const porGuid = new Map<string, { malla: THREE.Mesh; clase: "muro" | "viga" | "tuberia" | "aparato"; capa: string; grupo: Grupo; eje?: { a: THREE.Vector3; b: THREE.Vector3 } }>();
      const porPiso = new Map<string, THREE.Object3D[]>();
      const enPiso = (piso: string, ...o: THREE.Object3D[]) => { if (piso) porPiso.set(piso, [...(porPiso.get(piso) ?? []), ...o]); };
      const muro = new THREE.MeshLambertMaterial({ color: color("borde-fuerte"), transparent: true, opacity: 1 });
      const aristaMuro = new THREE.LineBasicMaterial({ color: color("texto"), transparent: true, opacity: 0.85 });
      for (const mu of modelo.muros) {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(mu.posiciones, 3));
        g.setIndex(new THREE.BufferAttribute(mu.indices, 1));
        g.applyMatrix4(new THREE.Matrix4().fromArray(mu.matriz));
        g.computeVertexNormals();
        const mm = new THREE.Mesh(g, muro);
        const am = new THREE.LineSegments(new THREE.EdgesGeometry(g), aristaMuro);
        mm.userData.capa = mu.capa;
        muros.push(mm);
        objetos.muros.push(mm, am);
        enPiso(mu.piso, mm, am);
        scene.add(mm, am);
        g.computeBoundingBox();
        todo.union(g.boundingBox!);
        if (mu.guid) porGuid.set(mu.guid, { malla: mm, clase: "muro", capa: mu.capa, grupo: "muros" });
      }
      // Vigas como sólidos; tuberías como sólido más su eje, que es lo que se ve a escala de edificio
      // (un tubo de 25 mm desaparece) y lo que se usa para encontrar cruces.
      const ejes: { a: THREE.Vector3; b: THREE.Vector3; grupo: Grupo; capa: string; piso: string }[] = [];
      const ejesPorGrupo = new Map<Grupo, number[]>();
      const malla = (pz: (typeof modelo.vigas)[number]) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(pz.posiciones, 3));
        g.setIndex(new THREE.BufferAttribute(pz.indices, 1));
        g.applyMatrix4(new THREE.Matrix4().fromArray(pz.matriz));
        g.computeVertexNormals();
        g.computeBoundingBox();
        todo.union(g.boundingBox!);
        return g;
      };
      const viga = new THREE.MeshLambertMaterial({ color: color("texto-2"), transparent: true });
      for (const v of modelo.vigas) {
        const mv = new THREE.Mesh(malla(v), viga);
        muros.push(mv);
        mv.userData.capa = v.capa;
        mv.userData.viga = true;
        objetos.vigas.push(mv);
        enPiso(v.piso, mv);
        scene.add(mv);
        if (v.guid) porGuid.set(v.guid, { malla: mv, clase: "viga", capa: v.capa, grupo: "vigas" });
      }
      const materialRed = new Map<Grupo, THREE.MeshLambertMaterial>();
      for (const p of modelo.aparatos) {
        const mat = materialRed.get("sanitario") ?? new THREE.MeshLambertMaterial({ color: color("agente-sanitario"), transparent: true });
        materialRed.set("sanitario", mat);
        const m = new THREE.Mesh(malla(p), mat);
        objetos.sanitario.push(m);
        enPiso(p.piso, m);
        scene.add(m);
        if (p.guid) porGuid.set(p.guid, { malla: m, clase: "aparato", capa: p.capa, grupo: "sanitario" });
      }
      for (const t of modelo.tuberias) {
        const red = redDeCapa(t.capa);
        const mat = materialRed.get(red) ?? materialRed.set(red, new THREE.MeshLambertMaterial({ color: color(GRUPOS.find((x) => x.id === red)!.token), transparent: true })).get(red)!;
        const g = malla(t);
        const mt = new THREE.Mesh(g, mat);
        const b = g.boundingBox!;
        const c = b.getCenter(new THREE.Vector3());
        const s = b.getSize(new THREE.Vector3());
        const a = c.clone(), z = c.clone();
        if (s.x >= s.z && s.x >= s.y) { a.x = b.min.x; z.x = b.max.x; } else if (s.z >= s.y) { a.z = b.min.z; z.z = b.max.z; } else { a.y = b.min.y; z.y = b.max.y; }
        ejes.push({ a, b: z, grupo: red, capa: t.capa, piso: t.piso });
        const lista = ejesPorGrupo.get(red) ?? [];
        lista.push(a.x, a.y, a.z, z.x, z.y, z.z);
        ejesPorGrupo.set(red, lista);
        objetos[red].push(mt);
        enPiso(t.piso, mt);
        scene.add(mt);
        if (t.guid) porGuid.set(t.guid, { malla: mt, clase: "tuberia", capa: t.capa, grupo: red, eje: { a, b: z } });
      }

      // Un buffer por disciplina evita miles de llamadas de dibujo.
      const lineas = new Map<Grupo, number[]>();
      const materialesTrazo: THREE.LineBasicMaterial[] = [];
      const segmentos: { a: THREE.Vector3; b: THREE.Vector3; grupo: Grupo; capa: string }[] = [];
      const cuenta: Partial<Record<Grupo, number>> = { muros: modelo.muros.length, recintos: modelo.recintos.length, vigas: modelo.vigas.length, sanitario: modelo.aparatos.length };
      for (const e of ejes) {
        cuenta[e.grupo] = (cuenta[e.grupo] ?? 0) + 1;
        segmentos.push({ a: e.a, b: e.b, grupo: e.grupo, capa: e.capa });
      }
      for (const [i, t] of modelo.trazos.entries()) {
        const capa = modelo.capas[i];
        const grupo = grupoDeCapa(capa);
        cuenta[grupo] = (cuenta[grupo] ?? 0) + 1;
        const p = lineas.get(grupo) ?? [];
        for (let j = 1; j < t.length; j++) {
          p.push(...t[j-1], ...t[j]);
          segmentos.push({ a: new THREE.Vector3(...t[j-1]), b: new THREE.Vector3(...t[j]), grupo, capa });
        }
        lineas.set(grupo, p);
      }
      // Ejes de tuberías: una línea por tramo, visible a cualquier distancia.
      for (const [grupo, puntos] of ejesPorGrupo) {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(puntos, 3));
        // Encima de la maqueta, como los trazos CAD: las redes van por dentro de los muros.
        const material = new THREE.LineBasicMaterial({ color: color(GRUPOS.find((x) => x.id === grupo)!.token), transparent: true, depthTest: false });
        materialesTrazo.push(material);
        const l = new THREE.LineSegments(g, material);
        l.renderOrder = 1;
        objetos[grupo].push(l);
        scene.add(l);
      }
      for (const [grupo, puntos] of lineas) {
        const token = GRUPOS.find((x) => x.id === grupo)!.token;
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(puntos, 3));
        // Los trazos CAD van encima de la maqueta, como la planta vista a través de ella.
        const material = new THREE.LineBasicMaterial({ color: color(token), depthTest: false, transparent: true });
        materialesTrazo.push(material);
        const trazos = new THREE.LineSegments(g, material);
        trazos.renderOrder = 1;
        objetos[grupo].push(trazos);
        scene.add(trazos);
        g.computeBoundingBox();
        todo.union(g.boundingBox!);
      }
      // Pines: los del IFC de revisión, o el punto que trae la observación (modelo 3D sin anotaciones).
      const puntosPin = new Map(modelo.pines);
      for (const o of obsRef.current.values()) {
        if (puntosPin.has(o.id)) continue;
        if (o.posicion) puntosPin.set(o.id, [o.posicion[0], o.posicion[2] + 1.2, -o.posicion[1]]);
        else if (o.ubicacion?.x != null && o.ubicacion?.y != null) puntosPin.set(o.id, [o.ubicacion.x, 1.2, -o.ubicacion.y]);
      }
      for (const [x, y, z] of puntosPin.values()) todo.expandByPoint(new THREE.Vector3(x, y, z));
      const idsPin: ReadonlySet<string> = new Set(puntosPin.keys());
      setConPin(idsPin);
      avisarPines.current?.(idsPin);
      if (todo.isEmpty()) todo.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(10, 3, 10));

      const centro = todo.getCenter(new THREE.Vector3());
      const d = Math.max(todo.getSize(new THREE.Vector3()).length(), 1);

      // Luz de maqueta: cielo y suelo suaves más una luz alta en diagonal.
      scene.add(new THREE.HemisphereLight(color("texto"), color("borde"), 1.6));
      const sol = new THREE.DirectionalLight(color("texto"), 1.4);
      sol.position.set(1, 2, 1.5).multiplyScalar(d);
      scene.add(sol);

      // Piso con grilla bajo el modelo: da escala y es la misma lámina del lienzo 2D.
      const fondo = new THREE.Color(getComputedStyle(el).backgroundColor);
      scene.fog = new THREE.Fog(fondo, d * 1.2, d * 3.2);
      const lado = Math.max(todo.getSize(new THREE.Vector3()).x, todo.getSize(new THREE.Vector3()).z) * 1.3 || 10;
      const grilla = new THREE.GridHelper(lado, 24, color("borde-fuerte"), color("borde"));
      grilla.position.set(centro.x, todo.min.y - d * 0.002, centro.z);
      scene.add(grilla);

      // Pin: esfera a la altura del recinto y un tallo hasta el piso, para ubicarla en planta.
      const pines = new Map<string, THREE.Object3D>();
      const esfera = new THREE.SphereGeometry(d * 0.014, 20, 14);
      const colores = new Map<string, THREE.Color>();
      for (const [id, [x, y, z]] of puntosPin) {
        const token = TOKEN_SEVERIDAD[severidades.current.get(id) ?? ""] ?? "texto-2";
        const c = colores.get(token) ?? colores.set(token, color(token)).get(token)!;
        const pin = new THREE.Group();
        pin.position.set(x, y, z);
        // Los pines se dibujan encima de la maqueta: nunca quedan escondidos dentro de un recinto
        // (transparentes para que three los ordene después de los volúmenes).
        const bola = new THREE.Mesh(esfera, new THREE.MeshBasicMaterial({ color: c, depthTest: false, transparent: true }));
        bola.userData.id = id;
        bola.renderOrder = 2;
        const tallo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, -y, 0)]);
        const linea = new THREE.Line(tallo, new THREE.LineBasicMaterial({ color: c, depthTest: false, transparent: true }));
        linea.renderOrder = 2;
        pin.add(bola, linea);
        scene.add(pin);
        pines.set(id, pin);
      }

      // Resaltado de la interferencia elegida: sus elementos como tubos gruesos y el muro en coral,
      // como Navisworks aísla los dos objetos de un choque.
      const resaltado = new THREE.Group();
      resaltado.renderOrder = 2;
      scene.add(resaltado);
      // El tubo es opaco y respeta la profundidad: dentro del muro se ve teñido de coral y afuera
      // en su color, así se lee que lo atraviesa. Radio de 5 cm reales.
      const radioTubo = 0.05;
      const coloresGrupo = new Map(GRUPOS.map((g) => [g.id, color(g.token)]));
      const tubo = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Color) => {
        const largo = a.distanceTo(b);
        if (largo < 1e-6) return;
        const m = new THREE.Mesh(new THREE.CylinderGeometry(radioTubo, radioTubo, largo, 16), new THREE.MeshLambertMaterial({ color: c, emissive: c, emissiveIntensity: 0.35 }));
        m.position.copy(a).add(b).multiplyScalar(0.5);
        m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
        resaltado.add(m);
      };
      // Solo el tramo del muro en el choque va en coral (1,5 m): el resto del muro sigue fantasma.
      const tramoChoque = (malla: THREE.Mesh, punto: THREE.Vector3) => {
        const b = malla.geometry.boundingBox!;
        const enX = b.max.x - b.min.x >= b.max.z - b.min.z;
        const planos = enX
          ? [new THREE.Plane(new THREE.Vector3(1, 0, 0), -(punto.x - 0.75)), new THREE.Plane(new THREE.Vector3(-1, 0, 0), punto.x + 0.75)]
          : [new THREE.Plane(new THREE.Vector3(0, 0, 1), -(punto.z - 0.75)), new THREE.Plane(new THREE.Vector3(0, 0, -1), punto.z + 0.75)];
        const cara = new THREE.Mesh(malla.geometry, new THREE.MeshLambertMaterial({
          color: color("peligro"), transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide,
          clippingPlanes: planos, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
        }));
        const borde = new THREE.LineSegments(new THREE.EdgesGeometry(malla.geometry), new THREE.LineBasicMaterial({ color: color("peligro"), transparent: true, opacity: 0.6, clippingPlanes: planos }));
        foco.add(cara, borde);
        return enX;
      };
      const foco = new THREE.Group();
      scene.add(foco);
      // Rótulos sobre los elementos del choque («Agua fría», «Muro»), con el estilo de los rótulos del
      // plano 2D: fondo lienzo y mono pequeño. CSS2DObject saca su elemento del DOM al quitarlo.
      const rotulos: CSS2DObject[] = [];
      const rotular = (texto: string, pos: THREE.Vector3, token: string) => {
        const envoltura = document.createElement("div");
        const r = document.createElement("div");
        r.className = "whitespace-nowrap border bg-lienzo/70 px-1 py-px font-mono text-rotulo leading-none";
        r.style.color = `var(--color-${token})`;
        r.style.borderColor = `var(--color-${token})`;
        r.textContent = texto;
        envoltura.appendChild(r);
        const o = new CSS2DObject(envoltura);
        o.center.set(0.5, 1.4);
        o.position.copy(pos);
        rotulos.push(o);
        scene.add(o);
      };
      const limpiarResaltado = () => {
        for (const r of rotulos.splice(0)) scene.remove(r);
        for (const o of [...resaltado.children, ...foco.children]) {
          o.parent!.remove(o);
          const m = o as THREE.Mesh;
          // La cara coral comparte la geometría del muro: esa no se libera.
          if (!muros.some((mu) => mu.geometry === m.geometry)) m.geometry.dispose();
          (m.material as THREE.Material).dispose();
        }
      };

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.localClippingEnabled = true;
      el.prepend(renderer.domElement);
      // Etiqueta HTML sobre la observación elegida: el jurado la lee sin mirar el panel.
      const etiquetas = new CSS2DRenderer();
      etiquetas.domElement.style.position = "absolute";
      etiquetas.domElement.style.inset = "0";
      etiquetas.domElement.style.pointerEvents = "none";
      el.appendChild(etiquetas.domElement);
      // CSS2DRenderer reescribe el transform del elemento: el desplazamiento va en un hijo.
      const ancla = document.createElement("div");
      const ficha = document.createElement("div");
      ficha.className = "rotulo border border-peligro bg-superficie/70 px-1.5 py-px leading-tight text-peligro whitespace-nowrap";
      ficha.style.transform = "translate(48px, -48px)";
      ancla.appendChild(ficha);
      const etiqueta = new CSS2DObject(ancla);
      // Mira coral sobre la observación elegida: dos anillos que laten, mirando siempre a la cámara.
      const mira = new THREE.Group();
      const coral = new THREE.MeshBasicMaterial({ color: color("peligro"), transparent: true, depthTest: false, side: THREE.DoubleSide });
      const anillo = new THREE.Mesh(new THREE.RingGeometry(1, 1.12, 48), coral);
      const halo = new THREE.Mesh(new THREE.RingGeometry(1, 1.04, 48), coral.clone());
      for (const [k, ang] of [[0, 0], [1, Math.PI / 2], [2, Math.PI], [3, -Math.PI / 2]] as const) {
        const tic = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.08), coral);
        tic.position.set(Math.cos(ang) * 1.45, Math.sin(ang) * 1.45, 0);
        tic.rotation.z = ang;
        tic.renderOrder = 3 + k * 0;
        mira.add(tic);
      }
      mira.add(anillo, halo);
      mira.traverse((o) => (o.renderOrder = 3));
      // La mira mide ~0,4 m reales: marca el cruce sin tapar la cañería.
      mira.scale.setScalar(0.18);
      mira.visible = false;
      scene.add(mira);
      etiqueta.center.set(0, 1);
      etiqueta.visible = false;
      scene.add(etiqueta);
      const camara = new THREE.PerspectiveCamera(40, 1, d / 1000, d * 20);
      camara.position.copy(centro).add(new THREE.Vector3(0.55, 0.7, 0.85).normalize().multiplyScalar(d * 0.8));
      const inicioCam = camara.position.clone();
      const controles = new OrbitControls(camara, renderer.domElement);
      // Ni horizontal ni bajo el suelo: la maqueta siempre se mira desde arriba, entre 10° y 80°.
      controles.minPolarAngle = THREE.MathUtils.degToRad(10);
      controles.maxPolarAngle = THREE.MathUtils.degToRad(80);
      controles.minDistance = 0.8;
      controles.maxDistance = d * 3;
      controles.zoomSpeed = 1.6;
      controles.zoomToCursor = true;
      // La rueda no atrapa el scroll de la página: si el visor llena la pantalla acerca al pasar el
      // cursor; si es una tarjeta dentro de la página, después de un clic en el modelo.
      const lleno = () => el.getBoundingClientRect().height >= window.innerHeight * 0.6;
      controles.enableZoom = false;
      renderer.domElement.addEventListener("pointerenter", () => (controles.enableZoom = lleno()));
      renderer.domElement.addEventListener("pointerdown", () => (controles.enableZoom = true));
      renderer.domElement.addEventListener("pointerleave", () => (controles.enableZoom = false));
      controles.target.copy(centro);
      controles.update();

      const dibujar = () => {
        mira.quaternion.copy(camara.quaternion);
        renderer.render(scene, camara);
        etiquetas.render(scene, camara);
      };
      controles.addEventListener("change", dibujar);
      const ajustar = () => {
        const { width, height } = el.getBoundingClientRect();
        renderer.setSize(width, height);
        etiquetas.setSize(width, height);
        camara.aspect = width / Math.max(height, 1);
        camara.updateProjectionMatrix();
        dibujar();
      };
      const observador = new ResizeObserver(ajustar);
      observador.observe(el);

      // Clic (sin arrastre) sobre un pin visible.
      const rayo = new THREE.Raycaster();
      const pinBajo = (e: PointerEvent) => {
        const r = renderer.domElement.getBoundingClientRect();
        rayo.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camara);
        const bolas = [...pines.values()].filter((p) => p.visible).map((p) => p.children[0]);
        return (rayo.intersectObjects(bolas)[0]?.object.userData.id as string | undefined) ?? null;
      };
      let inicio: [number, number] | null = null;
      const bajar = (e: PointerEvent) => (inicio = [e.clientX, e.clientY]);
      const subir = (e: PointerEvent) => {
        if (inicio && Math.hypot(e.clientX - inicio[0], e.clientY - inicio[1]) < 4) elegir.current(pinBajo(e));
        inicio = null;
      };
      const mover = (e: PointerEvent) => (renderer.domElement.style.cursor = pinBajo(e) ? "pointer" : "");
      renderer.domElement.addEventListener("pointerdown", bajar);
      renderer.domElement.addEventListener("pointerup", subir);
      renderer.domElement.addEventListener("pointermove", mover);

      // Al elegir una observación, la cámara viaja al cruce: posición y objetivo juntos, ~600 ms con
      // curva que llega suave (DESIGN.md, "Movimiento"). Con menos movimiento, corte directo.
      const quieto = movimientoReducido();
      const suave = curva(EASE.estandar);
      let vuelo = 0;
      let latido = 0;
      let ultimo: string | null = null;
      const cruce = new THREE.Vector3();
      let encuadre: { eje: boolean | null } = { eje: null };
      // Si la persona arrastra o hace zoom durante el viaje, el viaje se corta y manda ella.
      controles.addEventListener("start", () => cancelAnimationFrame(vuelo));
      // Mientras la persona gira o arrastra, los rótulos se apartan para dejar ver la geometría.
      const capaRotulos = etiquetas.domElement;
      capaRotulos.style.transition = quieto ? "none" : "opacity 120ms ease-out";
      // Solo al arrastrar (la rueda también dispara start/end y haría parpadear los rótulos).
      let apretado = false;
      renderer.domElement.addEventListener("pointerdown", () => (apretado = true));
      controles.addEventListener("start", () => { if (apretado) capaRotulos.style.opacity = "0"; });
      controles.addEventListener("end", () => { apretado = false; capaRotulos.style.opacity = "1"; });
      const volarA = (destino: THREE.Vector3, haciaC: THREE.Vector3) => {
        cancelAnimationFrame(vuelo);
        if (quieto || movimientoReducido()) {
          controles.target.copy(destino);
          camara.position.copy(haciaC);
          controles.update();
          dibujar();
          return;
        }
        const desdeT = controles.target.clone();
        const desdeC = camara.position.clone();
        let t0: number | null = null;
        const paso = (t: number) => {
          t0 ??= t;
          const k = Math.min((t - t0) / VIAJE_MS, 1);
          const e = suave(k);
          controles.target.lerpVectors(desdeT, destino, e);
          camara.position.lerpVectors(desdeC, haciaC, e);
          controles.update();
          dibujar();
          if (k < 1) vuelo = requestAnimationFrame(paso);
        };
        vuelo = requestAnimationFrame(paso);
      };

      // La v2 en 3D: cada cambio nace junto al pin de su observación (en metros, ejes del plano:
      // +y del plano es -z en three). El ducto sube desde el piso, lo que se mueve se desliza desde su
      // posición anterior (que queda en contorno), el texto nuevo aparece como rótulo y la nube como
      // un anillo que se abre. Todo entra en ~0,7 s; con menos movimiento, aparece ya en su lugar.
      const v2 = new THREE.Group();
      scene.add(v2);
      // Como los pines, la v2 se dibuja encima de la maqueta: un ducto dentro de un shaft no se esconde.
      const sobre = { depthTest: false, transparent: true } as const;
      const enV2 = new Map<string, { objetos: THREE.Object3D[]; rotulos: CSS2DObject[] }>();
      const pisoV2 = todo.min.y;
      const ENTRADA_MS = 700;
      const entrada = curva(EASE.enfasis);
      const animaciones = new Set<(t: number) => boolean>();
      let animV2 = 0;
      const correr = (t: number) => {
        for (const a of animaciones) if (a(t)) animaciones.delete(a);
        dibujar();
        animV2 = animaciones.size ? requestAnimationFrame(correr) : 0;
      };
      const animar = (cuadro: (k: number) => void) => {
        if (movimientoReducido()) return cuadro(1);
        cuadro(0);
        let t0: number | null = null;
        animaciones.add((t) => {
          t0 ??= t;
          const k = Math.min((t - t0) / ENTRADA_MS, 1);
          cuadro(entrada(k));
          return k >= 1;
        });
        if (!animV2) animV2 = requestAnimationFrame(correr);
      };
      const rotuloV2 = (texto: string, pos: THREE.Vector3, token: string) => {
        const envoltura = document.createElement("div");
        const r = document.createElement("div");
        r.className = "rotulo whitespace-nowrap border bg-lienzo/90 px-1.5 py-0.5 font-mono";
        r.style.color = `var(--color-${token})`;
        r.style.borderColor = `var(--color-${token})`;
        r.textContent = texto;
        envoltura.appendChild(r);
        const o = new CSS2DObject(envoltura);
        o.center.set(0, 1.2);
        o.position.copy(pos);
        scene.add(o);
        return o;
      };
      const crearCambio = (c: Cambio3D) => {
        const pin = pines.get(c.id);
        if (!pin) return null;
        const en = (dx: number, dy: number, y: number) => new THREE.Vector3(pin.position.x + dx, y, pin.position.z - dy);
        const objetos: THREE.Object3D[] = [];
        const rotulos: CSS2DObject[] = [];
        if (c.k === "agregar") {
          // Cada cosa agregada con su forma, en metros, apoyada en el piso junto al pin: crece desde
          // su base (o a lo largo, si es un tramo horizontal) y lleva su rótulo encima.
          const { grupo, alto, crece } = formaAgregada(c.forma ?? "marca", (opacidad = 1) =>
            new THREE.MeshLambertMaterial({ color: color("diff-agregado"), emissive: color("diff-agregado"), emissiveIntensity: 0.45, ...sobre, opacity: opacidad }));
          grupo.position.copy(en(c.dx, c.dy, pisoV2));
          grupo.traverse((o) => (o.renderOrder = 3));
          objetos.push(grupo);
          const texto = c.rotulo.length > 32 ? c.rotulo.slice(0, 31) + "…" : c.rotulo;
          rotulos.push(rotuloV2(texto, en(c.dx, c.dy, pisoV2 + alto), "diff-agregado"));
          animar((k) => {
            const s = Math.max(k, 0.001);
            if (crece === "y") grupo.scale.set(1, s, 1);
            else if (crece === "x") grupo.scale.set(s, 1, 1);
            else grupo.scale.setScalar(s);
          });
        } else if (c.k === "mover") {
          const y = pisoV2 + 0.4;
          const desde = en(c.dx0, c.dy0, y), hasta = en(c.dx, c.dy, y);
          const caja = new THREE.BoxGeometry(0.22, 0.22, 0.22);
          const antes = new THREE.LineSegments(new THREE.EdgesGeometry(caja), new THREE.LineBasicMaterial({ color: color("diff-eliminado"), ...sobre }));
          antes.position.copy(desde);
          const pieza = new THREE.Mesh(caja, new THREE.MeshLambertMaterial({ color: color("diff-agregado"), emissive: color("diff-agregado"), emissiveIntensity: 0.45, ...sobre }));
          const rastro = new THREE.Line(new THREE.BufferGeometry().setFromPoints([desde, desde.clone()]), new THREE.LineBasicMaterial({ color: color("diff-agregado"), ...sobre }));
          pieza.renderOrder = 3;
          antes.renderOrder = rastro.renderOrder = 3;
          objetos.push(antes, pieza, rastro);
          const r = rotuloV2(c.rotulo, hasta, "diff-agregado");
          rotulos.push(r);
          animar((k) => {
            const p = desde.clone().lerp(hasta, k);
            pieza.position.copy(p);
            r.position.copy(p);
            rastro.geometry.setFromPoints([desde, p]);
          });
        } else if (c.k === "texto") {
          const r = rotuloV2(c.rotulo, en(c.dx, c.dy, pisoV2 + 1.6), "diff-modificado");
          rotulos.push(r);
          animar((k) => (r.element.style.opacity = String(k)));
        } else {
          const anillo = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.025, 8, 48),
            new THREE.MeshBasicMaterial({ color: color("acento"), ...sobre }));
          anillo.rotation.x = Math.PI / 2;
          anillo.position.copy(en(0, 0, pisoV2 + 0.05));
          anillo.renderOrder = 3;
          objetos.push(anillo);
          if (c.rotulo) rotulos.push(rotuloV2(c.rotulo, en(0.55, 0, pisoV2 + 0.05), "acento"));
          animar((k) => {
            anillo.scale.setScalar(Math.max(k, 0.001));
            (anillo.material as THREE.MeshBasicMaterial).opacity = k;
          });
        }
        if (objetos.length) v2.add(...objetos);
        return { objetos, rotulos };
      };
      const quitarCambio = (clave: string) => {
        const e = enV2.get(clave)!;
        for (const o of e.objetos) {
          v2.remove(o);
          o.traverse((h) => {
            const m = h as THREE.Mesh;
            if (!m.geometry) return;
            m.geometry.dispose();
            (m.material as THREE.Material).dispose();
          });
        }
        for (const r of e.rotulos) scene.remove(r);
        enV2.delete(clave);
      };

      escena.current = {
        cambios(lista) {
          const claves = new Map(lista.map((c) => [JSON.stringify(c), c]));
          for (const clave of [...enV2.keys()]) if (!claves.has(clave)) quitarCambio(clave);
          for (const [clave, c] of claves) {
            if (enV2.has(clave)) continue;
            const e = crearCambio(c);
            if (e) enV2.set(clave, e);
          }
          dibujar();
        },
        piso(nombre) {
          for (const [p, os] of porPiso) for (const o of os) o.visible = !nombre || p === nombre;
          dibujar();
        },
        grupo(g, visible) {
          for (const o of objetos[g]) o.visible = visible;
          dibujar();
        },
        general() {
          volarA(centro.clone(), inicioCam.clone());
        },
        mostrar(visibles, elegido) {
          for (const [id, pin] of pines) {
            // Con una elegida, todos los pines se apagan: la mira coral marca el cruce y nada compite.
            pin.visible = visibles.has(id) && !elegido;
          }
          const pin = elegido ? pines.get(elegido) : undefined;
          // Fantasma: con una observación elegida, el resto de la maqueta se apaga y su recinto se destaca.
          cara.opacity = pin ? 0.18 : modelo.muros.length ? 0.6 : 0.95;
          cara.depthWrite = !pin;
          muro.opacity = pin ? 0.3 : 1;
          // Con una interferencia elegida, la red completa baja: se leen sus dos elementos, no todo.
          for (const m of materialesTrazo) m.opacity = pin ? 0.18 : 1;
          for (const m of [...materialRed.values(), viga]) {
            m.opacity = pin ? 0.15 : 1;
            m.depthWrite = !pin;
          }
          muro.depthWrite = !pin;
          const punto = pin ? new THREE.Vector3(pin.position.x, 0, pin.position.z) : null;
          // Las aristas también bajan: sin selección son la maqueta, con selección serían telaraña.
          arista.opacity = pin ? 0.12 : 0.6;
          aristaMuro.opacity = pin ? 0.12 : 0.85;
          // Los elementos en el punto: muros que lo contienen (con 25 cm de holgura) y trazos que pasan
          // a menos de 15 cm. Se dibujan solo 2 m a cada lado para que se lea el cruce, no la red entera.
          limpiarResaltado();
          if (punto && elegido) {
            const cerca = 0.15;
            const murosEn: string[] = [];
            const vigasEn: string[] = [];
            // Dónde va el rótulo de cada elemento: en la red, a ~0,9 m del cruce; el del muro o la viga,
            // al lado del cruce sobre el mismo elemento.
            const enRed = new Map<Grupo, THREE.Vector3>();
            const obstaculos: { nombre: string; caja: THREE.Box3; enX: boolean }[] = [];
            let ejeX: boolean | null = null;
            let alto: number | null = null;
            let mejor = Infinity;
            const capas = new Map<string, string>();
            const plano = (v: THREE.Vector3) => new THREE.Vector3(v.x, 0, v.z);
            const elegidos = (obsRef.current.get(elegido)?.elementos ?? []).map((e) => porGuid.get(e.guid)).filter((x) => !!x);
            // Con GUID, se destacan exactamente los elementos que nombra la interferencia.
            for (const e of elegidos) {
              if (e.clase === "aparato") {
                capas.set(e.capa,e.grupo);
                if (!enRed.has(e.grupo)) enRed.set(e.grupo, e.malla.geometry.boundingBox!.getCenter(new THREE.Vector3()));
                resaltado.add(new THREE.Mesh(e.malla.geometry.clone(), new THREE.MeshLambertMaterial({color: coloresGrupo.get(e.grupo)})));
              } else if (e.clase === "tuberia" && e.eje) {
                capas.set(e.capa, e.grupo);
                const l = new THREE.Line3(plano(e.eje.a), plano(e.eje.b));
                const t = l.closestPointToPointParameter(punto, true);
                alto = e.eje.a.y + (e.eje.b.y - e.eje.a.y) * t;
                const k = Math.min(1.5 / Math.max(e.eje.a.distanceTo(e.eje.b), 1e-6), 1);
                if (!enRed.has(e.grupo)) enRed.set(e.grupo, e.eje.a.clone().lerp(e.eje.b, Math.min(t + k * 0.6, 1)));
                tubo(e.eje.a.clone().lerp(e.eje.b, Math.max(t - k, 0)), e.eje.a.clone().lerp(e.eje.b, Math.min(t + k, 1)), coloresGrupo.get(e.grupo)!);
              } else {
                (e.clase === "viga" ? vigasEn : murosEn).push(e.capa);
                const enX = tramoChoque(e.malla, punto);
                ejeX ??= enX;
                obstaculos.push({ nombre: e.clase === "viga" ? "Viga" : "Muro", caja: e.malla.geometry.boundingBox!, enX });
              }
            }
            // Sin GUID, por cercanía: muros y vigas que contienen el punto y tuberías o trazos a 15 cm.
            if (!elegidos.length) for (const m of muros) {
              const b = m.geometry.boundingBox!;
              const toca = m.visible !== false && punto.x >= b.min.x - 0.25 && punto.x <= b.max.x + 0.25 && punto.z >= b.min.z - 0.25 && punto.z <= b.max.z + 0.25;
              if (toca) {
                (m.userData.viga ? vigasEn : murosEn).push(String(m.userData.capa ?? ""));
                const enX = tramoChoque(m, punto);
                ejeX ??= enX;
                obstaculos.push({ nombre: m.userData.viga ? "Viga" : "Muro", caja: b, enX });
              }
            }
            if (!elegidos.length) for (const s of segmentos) {
              const l = new THREE.Line3(plano(s.a), plano(s.b));
              const q = l.closestPointToPoint(punto, true, new THREE.Vector3());
              const dist = q.distanceTo(punto);
              if (dist > cerca) continue;
              capas.set(s.capa, s.grupo);
              // Recorta el segmento a 1,5 m del punto, manteniendo su altura.
              const largo = s.a.distanceTo(s.b);
              const t = l.closestPointToPointParameter(punto, true);
              if (dist < mejor) {
                mejor = dist;
                alto = s.a.y + (s.b.y - s.a.y) * t;
              }
              const k = Math.min(1.5 / Math.max(largo, 1e-6), 1);
              const a = s.a.clone().lerp(s.b, Math.max(t - k, 0));
              const b = s.a.clone().lerp(s.b, Math.min(t + k, 1));
              if (!enRed.has(s.grupo)) enRed.set(s.grupo, s.a.clone().lerp(s.b, Math.min(t + k * 0.6, 1)));
              tubo(a, b, coloresGrupo.get(s.grupo)!);
            }
            // La mira va en el cruce real (a la altura de la cañería), no en el pin.
            const zIfc = obsRef.current.get(elegido)?.posicion?.[2];
            cruce.set(punto.x, zIfc ?? alto ?? pin!.position.y, punto.z);
            encuadre = { eje: ejeX };
            for (const [g, pos] of enRed) {
              const def = GRUPOS.find((x) => x.id === g);
              if (def) rotular(NOMBRE_CORTO[g] ?? def.nombre, pos, def.token);
            }
            // Un rótulo por tipo de obstáculo, corrido 0,8 m a lo largo del elemento y sobre el cruce.
            for (const o of obstaculos.filter((x, i, xs) => xs.findIndex((y) => y.nombre === x.nombre) === i)) {
              const y = Math.min(o.caja.max.y, cruce.y + 0.9);
              const pos = new THREE.Vector3(cruce.x - (o.enX ? 0.8 : 0), y, cruce.z - (o.enX ? 0 : 0.8));
              rotular(o.nombre, pos, "peligro");
            }
            const h: Hallazgo = {
              id: elegido, muros: [...new Set(murosEn)].sort(), vigas: [...new Set(vigasEn)].sort(), porGuid: elegidos.length > 0,
              capas: [...capas].map(([capa, grupo]) => ({ capa, grupo })).sort((a, b) => a.capa.localeCompare(b.capa)),
              x: punto.x, y: -punto.z, z: zIfc ?? pin!.position.y,
            };
            const clave = (x: Hallazgo) => `${x.id}|${x.muros.join()}|${x.vigas.join()}|${x.capas.map((c) => c.capa).join()}`;
            // Solo actualiza si cambió: el padre puede pasar un arreglo nuevo en cada render.
            setHallazgo((prev) => (prev && clave(prev) === clave(h) ? prev : h));
          } else {
            setHallazgo(null);
          }
          etiqueta.visible = !!pin;
          mira.visible = !!pin;
          cancelAnimationFrame(latido);
          if (pin) {
            mira.position.copy(cruce);
            // Dos pulsos al elegir y se detiene: llama la atención sin quedar latiendo.
            const t0 = performance.now();
            const latir = (t: number) => {
              const k = ((t - t0) % 1400) / 1400;
              const fin = t - t0 > 2800 || quieto;
              halo.scale.setScalar(fin ? 1 : 1 + k * 0.9);
              (halo.material as THREE.MeshBasicMaterial).opacity = fin ? 0 : 1 - k;
              dibujar();
              if (!fin) latido = requestAnimationFrame(latir);
            };
            latido = requestAnimationFrame(latir);
          }
          if (pin && elegido) {
            const sev = severidades.current.get(elegido) ?? "";
            ficha.textContent = `${elegido} · ${SEVERIDAD[sev] ?? "Observación"}`;
            // Coral solo para lo grave: la etiqueta toma el color de la gravedad.
            const tono = `var(--color-${TOKEN_SEVERIDAD[sev] ?? "texto-2"})`;
            ficha.style.color = tono;
            ficha.style.borderColor = tono;
            etiqueta.position.copy(cruce);
          }
          if (pin && elegido !== ultimo) {
            // Encuadre del choque: de costado al muro, ~30° de elevación, a la distancia que llena
            // el lienzo con 1,6 m alrededor del cruce.
            const fov = THREE.MathUtils.degToRad(camara.fov);
            const dist = (1.6 / Math.sin(fov / 2)) * 1.9;
            const lado = encuadre.eje === null ? null : encuadre.eje ? Math.sign(camara.position.z - cruce.z) || 1 : Math.sign(camara.position.x - cruce.x) || 1;
            const dir = lado === null ? new THREE.Vector3(0.6, 0.75, 0.9)
              : encuadre.eje ? new THREE.Vector3(0.35, 0.58, lado) : new THREE.Vector3(lado, 0.58, 0.35);
            const destino = cruce.clone();
            const desde = cruce.clone().add(dir.setLength(dist));
            // La ficha ocupa el costado derecho y los botones el izquierdo: el objetivo se corre para
            // que el cruce quede al centro de la franja libre entre ambos, no detrás de la ficha.
            const caja = el.getBoundingClientRect();
            const ficha = el.querySelector("aside")?.getBoundingClientRect();
            const botones = [...(el.querySelector("[data-barra]")?.children ?? [])].map((b) => b.getBoundingClientRect().right - caja.left);
            const izq = botones.length ? Math.max(...botones) : 0;
            const der = ficha ? ficha.left - caja.left : caja.width;
            if (ficha && der - izq > 120) {
              const adelante = destino.clone().sub(desde).normalize();
              const derecha = adelante.cross(new THREE.Vector3(0, 1, 0)).normalize();
              const medioAncho = dist * Math.tan(fov / 2) * camara.aspect;
              // Píxeles que el cruce debe moverse a la izquierda desde el centro del lienzo.
              const corrimiento = ((caja.width / 2 - (izq + der) / 2) / (caja.width / 2)) * medioAncho;
              destino.addScaledVector(derecha, corrimiento);
              desde.addScaledVector(derecha, corrimiento);
            }
            volarA(destino, desde);
          }
          if (!pin && ultimo) volarA(centro.clone(), inicioCam.clone());
          ultimo = elegido;
          dibujar();
        },
      };
      setConteo(cuenta);
      setPisos(modelo.pisos);
      setEstado({ fase: "listo", recintos: modelo.recintos.length, muros: modelo.muros.length, trazos: modelo.trazos.length, tuberias: modelo.tuberias.length });
      ajustar();

      limpiar = () => {
        cancelAnimationFrame(vuelo);
        cancelAnimationFrame(latido);
        cancelAnimationFrame(animV2);
        observador.disconnect();
        controles.dispose();
        scene.traverse((o) => {
          if (o instanceof THREE.Mesh || o instanceof THREE.Line) {
            o.geometry.dispose();
            (o.material as THREE.Material).dispose();
          }
        });
        renderer.dispose();
        renderer.domElement.remove();
        etiquetas.domElement.remove();
        muro.dispose();
        escena.current = null;
      };
    })().catch((error) => {
      if (!cancelado) setEstado({ fase: "error", error });
    });

    return () => {
      cancelado = true;
      limpiar();
    };
  }, [url]);

  // La v2 de "Generar con IA": solo con la prop; sin ella, nada cambia.
  useEffect(() => {
    if (cambios) escena.current?.cambios(cambios);
  }, [cambios, estado]);

  // Filtro y selección: solo cambia qué pines se ven y cuál está grande.
  useEffect(() => {
    escena.current?.mostrar(new Set(observaciones.map((o) => o.id)), seleccion);
  }, [observaciones, seleccion, estado]);

  const alternar = (g: Grupo) => {
    const n = new Set(ocultos);
    if (n.has(g)) n.delete(g); else n.add(g);
    setOcultos(n);
    escena.current?.grupo(g, !n.has(g));
  };
  const elementos = hallazgo && hallazgo.id === seleccion
    ? [...new Set(hallazgo.capas.map((c) => `${NOMBRE_GRUPO[c.grupo] ?? NOMBRE_GRUPO[grupoDeCapa(c.capa)]} (${c.capa})`)), ...hallazgo.muros.map((c) => `Muro (${c})`), ...hallazgo.vigas.map((c) => `Viga (${c})`)]
    : [];
  const frase = elegida && hallazgo && hallazgo.id === elegida.id ? fraseSimple(hallazgo, `${elegida.titulo} ${elegida.detalle ?? ""}`) : null;
  const num = (v: number) => v.toLocaleString("es-CL", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  return (
    <div ref={caja} className={`lienzo relative ${alto} overflow-hidden`}>
      <span className="registro left-2 top-2" />
      <span className="registro right-2 top-2" />
      <span className="registro bottom-2 left-2" />
      <span className="registro bottom-2 right-2" />
      {estado.fase === "listo" && (
        <>
          {/* Deja libre la esquina derecha: ahí va el selector de vistas de la escena. */}
          <div className="absolute left-6 top-2 z-20 grid max-w-[calc(100%-26rem)] gap-2">
            <div className="pointer-events-none grid gap-0.5">
            <p className="rotulo">Modelo 3D generado desde {plano ? <span className="text-texto">{plano}</span> : "el plano de la revisión"} · IFC4</p>
            <p className="text-meta text-texto-2">
              {estado.tuberias
                ? "Reconstrucción preliminar desde CAD 2D, con alturas estimadas: agua fría +0,40 m · agua caliente +0,55 m · alcantarillado −0,18 m."
                : "Planta extruida a una altura de referencia, no medida: muros 2,5 m · cañerías a 0,3 m · circuitos a 2,3 m."}
            </p>
          </div>
            <div data-barra className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
            {/* Toda la lista, alcanzable desde el visor: sobre el modelo solo caben las más graves. */}
            <button type="button" onClick={() => setLista((v) => !v)} aria-expanded={lista} aria-controls="visor-lista"
              className={cx("rotulo shrink-0 cursor-pointer whitespace-nowrap border px-2 py-1 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-acento",
                lista ? "border-acento bg-acento-fondo text-acento" : "border-borde-fuerte bg-superficie text-texto hover:bg-superficie-2")}>
              {nombreLista} · <span className="font-mono">{observaciones.length}</span>
            </button>
            {visibles.map((o) => (
              <button key={o.id} type="button" onClick={() => onSeleccion(o.id === seleccion ? null : o.id)} aria-pressed={o.id === seleccion}
                style={o.id === seleccion ? { borderColor: `var(--color-${TOKEN_SEVERIDAD[o.severidad] ?? "texto-2"})` } : undefined}
                className={`rotulo shrink-0 cursor-pointer whitespace-nowrap border px-2 py-1 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-acento ${o.id === seleccion ? "bg-superficie text-texto" : "border-borde bg-superficie/80 text-texto-2 hover:border-borde-fuerte hover:text-texto"}`}>
                <span className="mr-1 inline-block size-2" style={{ background: `var(--color-${TOKEN_SEVERIDAD[o.severidad] ?? "texto-2"})` }} />
                {o.id} · {SEVERIDAD[o.severidad] ?? o.severidad}
              </button>
            ))}
            {ocultas > 0 && (
              <button type="button" onClick={() => setLista(true)} className="rotulo shrink-0 cursor-pointer whitespace-nowrap px-1 py-1 text-texto-2 underline-offset-2 hover:text-texto hover:underline">
                +{ocultas} más
              </button>
            )}
            <button type="button" onClick={() => { onSeleccion(null); escena.current?.general(); }} className="rotulo ml-2 shrink-0 cursor-pointer whitespace-nowrap border border-borde bg-superficie/80 px-2 py-1 text-texto-2 hover:text-texto">Vista general</button>
          </div>
          </div>
          {lista && (
            <div id="visor-lista" role="dialog" aria-label={`${nombreLista} del modelo`} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setLista(false); } }}
              className="absolute left-6 top-24 z-30 flex max-h-[calc(100%-8rem)] w-80 max-w-[calc(100%-3rem)] flex-col border border-borde-fuerte bg-superficie">
              <div className="flex items-center justify-between border-b border-borde px-4 py-2">
                <p className="rotulo">{nombreLista} · <span className="font-mono">{observaciones.length}</span></p>
                <button type="button" onClick={() => setLista(false)} aria-label="Cerrar la lista"
                  className="grid size-7 cursor-pointer place-items-center text-texto-3 hover:bg-superficie-2 hover:text-texto focus-visible:outline-2 focus-visible:outline-acento">
                  <svg viewBox="0 0 10 10" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="m2 2 6 6M8 2 2 8" /></svg>
                </button>
              </div>
              <ul ref={panelLista} className="min-h-0 flex-1 divide-y divide-borde overflow-y-auto">
                {ordenadas.map((o) => (
                  <li key={o.id}>
                    <button type="button" aria-current={o.id === seleccion || undefined}
                      onClick={() => { onSeleccion(o.id); setLista(false); }}
                      className={cx("group grid w-full cursor-pointer grid-cols-[auto_1fr_auto] items-baseline gap-x-2 px-4 py-2.5 text-left hover:bg-superficie-2 focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-acento",
                        o.id === seleccion && "bg-acento-fondo")}>
                      <span className="inline-block size-2 self-center" style={{ background: `var(--color-${TOKEN_SEVERIDAD[o.severidad] ?? "texto-2"})` }} aria-hidden />
                      <span className="min-w-0">
                        <span className="block truncate text-meta font-medium text-texto">{o.titulo}</span>
                        <span className="block font-mono text-rotulo text-texto-3">{o.id} · {SEVERIDAD[o.severidad] ?? o.severidad} · {o.rol}</span>
                      </span>
                      <span className="text-meta text-texto-3 group-hover:text-acento" aria-hidden>→</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="absolute bottom-8 left-6 grid gap-1 border border-borde bg-superficie/90 p-2">
            <p className="rotulo">Capas</p>
            {GRUPOS.filter((g) => conteo[g.id]).map((g) => (
              <label key={g.id} className="flex cursor-pointer items-center gap-2 text-meta text-texto-2">
                <input type="checkbox" checked={!ocultos.has(g.id)} onChange={() => alternar(g.id)} className="accent-[var(--color-acento)]" />
                <span className="inline-block h-0.5 w-4" style={{ background: `var(--color-${g.token})` }} />
                <span className={ocultos.has(g.id) ? "line-through" : "text-texto"}>{g.nombre}</span>
                <span className="font-mono">{conteo[g.id]}</span>
              </label>
            ))}
          </div>
          {/* Las líneas entran escalonadas en orden de lectura, con turnos fijos: los elementos del
              punto llegan un render después y no deben correr a las líneas que ya entraron. */}
          {elegida && (
              <aside key={elegida.id} aria-label={`Observación ${elegida.id}`}
                className="absolute right-4 top-16 z-30 grid max-h-[calc(100%-6rem)] w-[min(20rem,calc(100%-3rem))] content-start gap-3 overflow-y-auto border bg-superficie p-4" style={{ borderColor: tonoElegida }}>
                <div className="grid gap-1">
                  <p className="ficha-linea rotulo" style={linea(0)}>
                    Detectó agente {elegida.rol} · <span style={{ color: tonoElegida }}>{elegida.id} · {SEVERIDAD[elegida.severidad] ?? elegida.severidad}</span>
                  </p>
                  {frase ? (
                    <>
                      <p style={linea(1)} className="ficha-linea max-w-[52ch] text-cuerpo font-semibold leading-snug text-texto">{frase}</p>
                      <p style={linea(1)} className="ficha-linea max-w-[52ch] text-meta font-medium leading-snug text-texto-2">{elegida.titulo}</p>
                    </>
                  ) : (
                    <p style={linea(1)} className="ficha-linea max-w-[52ch] text-cuerpo font-semibold leading-snug text-texto">{elegida.titulo}</p>
                  )}
                </div>
                {conPin && !conPin.has(elegida.id) && (
                  <p style={linea(2)} className="ficha-linea text-meta text-texto-2"><span className="text-texto">Sin ubicación en el modelo 3D.</span> No trae un punto que se pueda marcar en la maqueta: se revisa en el plano 2D o en su recinto.</p>
                )}
                {/* Lo largo (detalle técnico, elementos y punto) va plegado: lo visible cabe sin scroll. */}
                <details style={linea(3)} className="ficha-linea group border-t border-borde pt-3">
                  <summary className="flex cursor-pointer list-none items-center gap-2 text-meta text-texto-2 hover:text-texto focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento [&::-webkit-details-marker]:hidden">
                    <svg viewBox="0 0 10 10" className="size-2.5 shrink-0 -rotate-90 transition-transform duration-(--dur-corto) group-open:rotate-0 motion-reduce:transition-none" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="m2 3.5 3 3 3-3" /></svg>
                    <span className="min-w-0 truncate">
                      {[
                        elegida.detalle && "Detalle técnico",
                        elementos.length > 0 && `${elementos.length} ${elementos.length === 1 ? "elemento" : "elementos"} en el punto`,
                        elegida.ubicacion?.recinto,
                      ].filter(Boolean).join(" · ") || "Ubicación"}
                    </span>
                  </summary>
                  <div className="mt-3 grid gap-3">
                    {elegida.detalle && <CuerpoFicha key={elegida.id} texto={elegida.detalle} />}
                    {conPin && !conPin.has(elegida.id) ? null : elementos.length > 0 ? (
                      <div className="grid gap-0.5">
                        <p className="rotulo">Elementos en el punto</p>
                        {elementos.map((e, i) => (
                          <p key={e} className="text-meta text-texto">{i > 0 && <span className="text-peligro">× </span>}{e}</p>
                        ))}
                      </div>
                    ) : (
                      <p className="text-meta text-texto-3">No hay elementos del modelo en este punto: la observación está ubicada en su recinto.</p>
                    )}
                    {(elegida.ubicacion?.recinto || (elegida.ubicacion?.x != null && elegida.ubicacion?.y != null)) && (
                      <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-meta">
                        {elegida.ubicacion?.recinto && <><dt className="text-texto-3">Recinto</dt><dd className="text-texto">{elegida.ubicacion.recinto}</dd></>}
                        {elegida.ubicacion?.x != null && elegida.ubicacion?.y != null && <><dt className="text-texto-3">Punto en planta</dt><dd className="font-mono text-texto">x {num(elegida.ubicacion.x)} · y {num(elegida.ubicacion.y)} m</dd></>}
                      </dl>
                    )}
                  </div>
                </details>
                {(alDecidir || (rev && elegida.decision)) && (
                  <div className="flex min-w-0 items-center justify-between gap-3 border-t border-borde pt-3">
                    {rev && elegida.decision ? <span className="min-w-0 truncate"><SelloDecision rev={rev} o={elegida} /></span> : <span className="text-meta text-texto-3">Falta tu decisión</span>}
                    {alDecidir && (
                      <button type="button" onClick={(e) => alDecidir(elegida.id, e.currentTarget)}
                        className="shrink-0 text-meta font-medium text-acento hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acento">
                        {elegida.decision ? "Editar decisión" : "Decidir"} →
                      </button>
                    )}
                  </div>
                )}
                <IndicadorScroll className="-mx-4 -mb-4" />
              </aside>
          )}

          {pisos.length > 1 && (
            <div className="absolute bottom-8 right-6 flex gap-1">
              {[null, ...pisos].map((p) => (
                <button key={p ?? "todos"} type="button" aria-pressed={piso === p} onClick={() => { setPiso(p); escena.current?.piso(p); }}
                  className={`rotulo border px-2 py-1 ${piso === p ? "border-acento bg-superficie text-texto" : "border-borde bg-superficie/80 text-texto-2 hover:text-texto"}`}>
                  {p ?? "Todos los pisos"}
                </button>
              ))}
            </div>
          )}
          <p className="rotulo pointer-events-none absolute bottom-2 left-6">Clic en un pin o en la lista para ver la observación · Arrastra para girar · Clic en el modelo y rueda para acercar · Esc para salir</p>
        </>
      )}
      {estado.fase === "cargando" && <CargaModelo />}
      {estado.fase === "error" && (
        <div className="absolute inset-0 grid place-items-center p-6">
          <MensajeError error={estado.error} className="max-w-prose" />
        </div>
      )}
    </div>
  );
}
