"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { CSS2DObject, CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { IfcAPI } from "web-ifc";

import type { Observacion, Rol } from "@/api/agentes-tipos";
import { errorDeRespuesta } from "@/api/client";
import { MensajeError } from "@/components/ui";
import { leerModelo } from "@/lib/ifc";

/**
 * Visor del IFC de una revisión: el mismo archivo que se descarga, así que muestra lo que recibe
 * Revit. Recintos en maqueta blanca, trazos CAD de referencia y un pin por observación,
 * del color de su agente. Clic en un pin = elegir esa observación.
 *
 * Se carga con next/dynamic (sin SSR): three y web-ifc no entran al resto de la app.
 */

type Estado = { fase: "cargando" } | { fase: "error"; error: Error } | { fase: "listo"; recintos: number; trazos: number };

interface Props {
  url: string;
  /** Las observaciones visibles (con el filtro aplicado). Las demás esconden su pin. */
  observaciones: Observacion[];
  seleccion: string | null;
  onSeleccion: (id: string | null) => void;
}

interface Escena {
  /** Muestra solo los pines visibles y agranda el elegido. */
  mostrar: (visibles: Set<string>, seleccion: string | null) => void;
}

export function VisorIfc({ url, observaciones, seleccion, onSeleccion }: Props) {
  const caja = useRef<HTMLDivElement>(null);
  const escena = useRef<Escena | null>(null);
  const elegir = useRef(onSeleccion);
  const [estado, setEstado] = useState<Estado>({ fase: "cargando" });

  useEffect(() => {
    elegir.current = onSeleccion;
  }, [onSeleccion]);

  // Un rol por observación, para pintar los pines. Se lee al armar la escena.
  const roles = useRef(new Map<string, Rol>());
  const titulos = useRef(new Map<string, string>());
  useEffect(() => {
    for (const o of observaciones) {
      roles.current.set(o.id, o.rol);
      titulos.current.set(o.id, o.titulo);
    }
  }, [observaciones]);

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
      const caraElegida = new THREE.MeshLambertMaterial({ color: color("acento"), transparent: true, opacity: 0.9, side: THREE.DoubleSide });
      const recintos: THREE.Mesh[] = [];
      for (const rec of modelo.recintos) {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(rec.posiciones, 3));
        g.setIndex(new THREE.BufferAttribute(rec.indices, 1));
        g.applyMatrix4(new THREE.Matrix4().fromArray(rec.matriz));
        const malla = new THREE.Mesh(g, cara);
        recintos.push(malla);
        // Con muros, el recinto baja a una placa de piso: el volumen lo dan los muros.
        if (modelo.muros.length) g.scale(1, 0.04, 1);
        scene.add(malla, new THREE.LineSegments(new THREE.EdgesGeometry(g), arista));
        g.computeBoundingBox();
        todo.union(g.boundingBox!);
      }

      // Muros de estructura: el volumen sólido de la maqueta.
      const muro = new THREE.MeshLambertMaterial({ color: color("borde-fuerte"), transparent: true, opacity: 1 });
      const aristaMuro = new THREE.LineBasicMaterial({ color: color("texto"), transparent: true, opacity: 0.85 });
      for (const mu of modelo.muros) {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(mu.posiciones, 3));
        g.setIndex(new THREE.BufferAttribute(mu.indices, 1));
        g.applyMatrix4(new THREE.Matrix4().fromArray(mu.matriz));
        g.computeVertexNormals();
        scene.add(new THREE.Mesh(g, muro), new THREE.LineSegments(new THREE.EdgesGeometry(g), aristaMuro));
        g.computeBoundingBox();
        todo.union(g.boundingBox!);
      }

      // Un buffer por disciplina evita miles de llamadas de dibujo.
      const lineas = new Map<string, number[]>();
      for (const [i, t] of modelo.trazos.entries()) {
        const nombre = modelo.capas[i];
        const token = /alcantar|agua|sanit|tuber|^s-/i.test(nombre) ? "agente-sanitario"
          : /muro|arquit|tabiq|ventana/i.test(nombre) ? "agente-arquitecto" : "agente-electrico";
        const p = lineas.get(token) ?? [];
        for (let j = 1; j < t.length; j++) p.push(...t[j-1], ...t[j]);
        lineas.set(token, p);
      }
      for (const [token, puntos] of lineas) {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(puntos, 3));
        // Los trazos CAD van encima de la maqueta, como la planta vista a través de ella.
        const trazos = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: color(token), depthTest: false, transparent: true }));
        trazos.renderOrder = 1;
        scene.add(trazos);
        g.computeBoundingBox();
        todo.union(g.boundingBox!);
      }
      for (const [x, y, z] of modelo.pines.values()) todo.expandByPoint(new THREE.Vector3(x, y, z));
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
      for (const [id, [x, y, z]] of modelo.pines) {
        const rol = roles.current.get(id);
        const token = rol ? `agente-${rol}` : "texto-2";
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

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(window.devicePixelRatio);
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
      ficha.className = "rotulo border border-peligro bg-superficie px-2 py-1 text-peligro whitespace-nowrap";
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
      mira.scale.setScalar(d * 0.03);
      mira.visible = false;
      scene.add(mira);
      etiqueta.center.set(0, 1);
      etiqueta.visible = false;
      scene.add(etiqueta);
      const camara = new THREE.PerspectiveCamera(40, 1, d / 1000, d * 20);
      camara.position.copy(centro).add(new THREE.Vector3(0.55, 0.7, 0.85).normalize().multiplyScalar(d * 1.05));
      const controles = new OrbitControls(camara, renderer.domElement);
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

      // Al elegir una observación, la cámara se acerca a su pin (sin animar si se pidió menos movimiento).
      const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      let vuelo = 0;
      let latido = 0;
      let ultimo: string | null = null;
      const volarA = (destino: THREE.Vector3) => {
        cancelAnimationFrame(vuelo);
        const desdeT = controles.target.clone();
        const desdeC = camara.position.clone();
        const haciaC = destino.clone().add(new THREE.Vector3(0.6, 0.75, 0.9).setLength(d * 0.62));
        const t0 = performance.now();
        const paso = (t: number) => {
          const k = quieto ? 1 : Math.min((t - t0) / 450, 1);
          const e = 1 - Math.pow(1 - k, 3);
          controles.target.lerpVectors(desdeT, destino, e);
          camara.position.lerpVectors(desdeC, haciaC, e);
          controles.update();
          dibujar();
          if (k < 1) vuelo = requestAnimationFrame(paso);
        };
        vuelo = requestAnimationFrame(paso);
      };

      escena.current = {
        mostrar(visibles, elegido) {
          for (const [id, pin] of pines) {
            pin.visible = visibles.has(id);
            pin.children[0].scale.setScalar(id === elegido ? 1.8 : 1);
          }
          const pin = elegido ? pines.get(elegido) : undefined;
          // Fantasma: con una observación elegida, el resto de la maqueta se apaga y su recinto se destaca.
          cara.opacity = pin ? 0.18 : modelo.muros.length ? 0.6 : 0.95;
          cara.depthWrite = !pin;
          muro.opacity = pin ? 0.3 : 1;
          muro.depthWrite = !pin;
          const punto = pin ? new THREE.Vector3(pin.position.x, 0, pin.position.z) : null;
          for (const m of recintos) {
            const b = m.geometry.boundingBox!;
            const dentro = punto && punto.x >= b.min.x && punto.x <= b.max.x && punto.z >= b.min.z && punto.z <= b.max.z;
            m.material = dentro ? caraElegida : cara;
          }
          etiqueta.visible = !!pin;
          mira.visible = !!pin;
          cancelAnimationFrame(latido);
          if (pin) {
            mira.position.copy(pin.position);
            const t0 = performance.now();
            const latir = (t: number) => {
              const k = ((t - t0) % 1400) / 1400;
              halo.scale.setScalar(1 + k * 0.9);
              (halo.material as THREE.MeshBasicMaterial).opacity = 1 - k;
              dibujar();
              if (!quieto) latido = requestAnimationFrame(latir);
            };
            latido = requestAnimationFrame(latir);
          }
          if (pin && elegido) {
            ficha.textContent = titulos.current.get(elegido) ?? "Observación";
            etiqueta.position.copy(pin.position);
          }
          if (pin && elegido !== ultimo) volarA(pin.position.clone());
          ultimo = elegido;
          dibujar();
        },
      };
      setEstado({ fase: "listo", recintos: modelo.recintos.length, trazos: modelo.trazos.length });
      ajustar();

      limpiar = () => {
        cancelAnimationFrame(vuelo);
        cancelAnimationFrame(latido);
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
        caraElegida.dispose();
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

  // Filtro y selección: solo cambia qué pines se ven y cuál está grande.
  useEffect(() => {
    escena.current?.mostrar(new Set(observaciones.map((o) => o.id)), seleccion);
  }, [observaciones, seleccion, estado]);

  return (
    <div ref={caja} className="lienzo relative h-120 overflow-hidden">
      <span className="registro left-2 top-2" />
      <span className="registro right-2 top-2" />
      <span className="registro bottom-2 left-2" />
      <span className="registro bottom-2 right-2" />
      {estado.fase === "listo" && (
        <>
          <p className="rotulo pointer-events-none absolute left-6 top-2">
            IFC4 · {estado.recintos} recintos · {estado.trazos} trazos CAD · {observaciones.length} observaciones
          </p>
          <p className="rotulo pointer-events-none absolute bottom-2 left-6">Arrastra para girar · Rueda para acercar · Clic en un punto para ver la observación</p>
        </>
      )}
      {estado.fase === "cargando" && <p className="absolute inset-0 grid place-items-center text-meta text-texto-2">Cargando modelo IFC…</p>}
      {estado.fase === "error" && (
        <div className="absolute inset-0 grid place-items-center p-6">
          <MensajeError error={estado.error} className="max-w-prose" />
        </div>
      )}
    </div>
  );
}
