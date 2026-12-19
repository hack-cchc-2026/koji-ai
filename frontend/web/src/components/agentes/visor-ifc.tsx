"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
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
  useEffect(() => {
    for (const o of observaciones) roles.current.set(o.id, o.rol);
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

      const cara = new THREE.MeshBasicMaterial({ color: color("texto-2"), transparent: true, opacity: 0.08, side: THREE.DoubleSide, depthWrite: false });
      const arista = new THREE.LineBasicMaterial({ color: color("texto-2") });
      for (const rec of modelo.recintos) {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(rec.posiciones, 3));
        g.setIndex(new THREE.BufferAttribute(rec.indices, 1));
        g.applyMatrix4(new THREE.Matrix4().fromArray(rec.matriz));
        scene.add(new THREE.Mesh(g, cara), new THREE.LineSegments(new THREE.EdgesGeometry(g), arista));
        g.computeBoundingBox();
        todo.union(g.boundingBox!);
      }

      // Un buffer por disciplina evita miles de llamadas de dibujo.
      const lineas = new Map<string, number[]>();
      for (const [i, t] of modelo.trazos.entries()) {
        const nombre = modelo.capas[i];
        const token = /alcantar|agua|sanit|tuber/i.test(nombre) ? "agente-sanitario"
          : /muro|arquit|tabiq|ventana/i.test(nombre) ? "agente-arquitecto" : "agente-electrico";
        const p = lineas.get(token) ?? [];
        for (let j = 1; j < t.length; j++) p.push(...t[j-1], ...t[j]);
        lineas.set(token, p);
      }
      for (const [token, puntos] of lineas) {
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(puntos, 3));
        scene.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: color(token) })));
        g.computeBoundingBox();
        todo.union(g.boundingBox!);
      }
      for (const [x, y, z] of modelo.pines.values()) todo.expandByPoint(new THREE.Vector3(x, y, z));
      if (todo.isEmpty()) todo.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(10, 3, 10));

      const centro = todo.getCenter(new THREE.Vector3());
      const d = Math.max(todo.getSize(new THREE.Vector3()).length(), 1);

      // Pin: esfera a la altura del recinto y un tallo hasta el piso, para ubicarla en planta.
      const pines = new Map<string, THREE.Object3D>();
      const esfera = new THREE.SphereGeometry(d * 0.012, 16, 12);
      const colores = new Map<string, THREE.Color>();
      for (const [id, [x, y, z]] of modelo.pines) {
        const rol = roles.current.get(id);
        const token = rol ? `agente-${rol}` : "texto-2";
        const c = colores.get(token) ?? colores.set(token, color(token)).get(token)!;
        const pin = new THREE.Group();
        pin.position.set(x, y, z);
        const bola = new THREE.Mesh(esfera, new THREE.MeshBasicMaterial({ color: c }));
        bola.userData.id = id;
        const tallo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, -y, 0)]);
        pin.add(bola, new THREE.Line(tallo, new THREE.LineBasicMaterial({ color: c })));
        scene.add(pin);
        pines.set(id, pin);
      }

      const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(window.devicePixelRatio);
      el.prepend(renderer.domElement);
      const camara = new THREE.PerspectiveCamera(40, 1, d / 1000, d * 20);
      camara.position.copy(centro).add(new THREE.Vector3(0.5, 0.6, 0.8).normalize().multiplyScalar(d * 1.5));
      const controles = new OrbitControls(camara, renderer.domElement);
      controles.target.copy(centro);
      controles.update();

      const dibujar = () => renderer.render(scene, camara);
      controles.addEventListener("change", dibujar);
      const ajustar = () => {
        const { width, height } = el.getBoundingClientRect();
        renderer.setSize(width, height);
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

      escena.current = {
        mostrar(visibles, elegido) {
          for (const [id, pin] of pines) {
            pin.visible = visibles.has(id);
            pin.children[0].scale.setScalar(id === elegido ? 1.8 : 1);
          }
          dibujar();
        },
      };
      setEstado({ fase: "listo", recintos: modelo.recintos.length, trazos: modelo.trazos.length });
      ajustar();

      limpiar = () => {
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
