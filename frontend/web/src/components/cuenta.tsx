"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { useYo } from "@/hooks/use-yo";
import { cx } from "./ui";

type Tema = "claro" | "oscuro";

// El tema vive en <html data-tema>, lo pone antes de pintar el script de app/layout.tsx.
const leerTema = (): Tema => (document.documentElement.dataset.tema === "claro" ? "claro" : "oscuro");

function suscribirTema(avisar: () => void) {
  const observador = new MutationObserver(avisar);
  observador.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
  // Sin elección guardada, sigue al sistema si este cambia.
  const sistema = matchMedia("(prefers-color-scheme: light)");
  const alCambiarSistema = () => {
    if (!localStorage.getItem("koji-tema")) document.documentElement.dataset.tema = sistema.matches ? "claro" : "oscuro";
  };
  sistema.addEventListener("change", alCambiarSistema);
  return () => {
    observador.disconnect();
    sistema.removeEventListener("change", alCambiarSistema);
  };
}

const item = "flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-cuerpo text-texto hover:bg-superficie-2";

/**
 * La cuenta, al extremo derecho del cajetín: un cuadro con la inicial que abre un menú con quién
 * eres, el tema, la administración de usuarios (solo admins) y salir. /admin y /salir los atiende
 * worker.ts, por eso son <a> y no <Link>.
 */
export function MenuCuenta() {
  const { data: yo } = useYo();
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const tema = useSyncExternalStore(suscribirTema, leerTema, () => "oscuro" as Tema);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: PointerEvent) => {
      if (!caja.current?.contains(e.target as Node)) setAbierto(false);
    };
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setAbierto(false);
        boton.current?.focus();
      }
    };
    // Al abrir, el foco va al primer elemento del menú.
    caja.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    document.addEventListener("pointerdown", fuera);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("pointerdown", fuera);
      document.removeEventListener("keydown", tecla);
    };
  }, [abierto]);

  if (!yo) return null;
  const nombre = yo.nombre ?? yo.correo;
  // En local no hay inicio de sesión: el nombre trae "(local, sin login)". Se muestra aparte.
  const local = /\(local[^)]*\)/i.exec(nombre)?.[0];
  const limpio = nombre.replace(/\s*\(local[^)]*\)/i, "");
  const cambiarTema = () => {
    const otro: Tema = tema === "claro" ? "oscuro" : "claro";
    document.documentElement.dataset.tema = otro;
    try {
      localStorage.setItem("koji-tema", otro);
    } catch {}
  };

  return (
    <div ref={caja} className="relative flex items-stretch">
      <button
        ref={boton}
        type="button"
        onClick={() => setAbierto((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={abierto}
        aria-label={`Cuenta de ${limpio}`}
        className={cx("grid place-items-center px-4", abierto ? "bg-superficie-2" : "hover:bg-superficie-2")}
      >
        <span className="grid size-7 place-items-center border border-borde-fuerte bg-superficie-2 text-meta font-semibold text-texto" aria-hidden>
          {limpio.slice(0, 1).toUpperCase()}
        </span>
      </button>
      {abierto && (
        <div role="menu" className="absolute right-0 top-full z-40 w-72 border border-borde-fuerte bg-superficie shadow-lg">
          <div className="border-b border-borde px-4 py-3">
            <p className="text-cuerpo font-medium text-texto">{limpio}</p>
            <p className="truncate font-mono text-meta text-texto-2">{yo.correo}</p>
            {local && <p className="rotulo mt-1.5">Modo local · sin inicio de sesión</p>}
          </div>
          <button type="button" role="menuitem" className={item} onClick={cambiarTema}>
            <span aria-hidden className={cx("size-2.5 border border-current", tema === "claro" ? "bg-current" : "bg-transparent")} />
            {tema === "claro" ? "Tema oscuro" : "Tema claro"}
          </button>
          {yo.rol === "admin" && (
            <a href="/admin" role="menuitem" className={item}>
              Usuarios y accesos
            </a>
          )}
          <a href="/salir" role="menuitem" className={cx(item, "border-t border-borde text-texto-2")}>
            Salir
          </a>
        </div>
      )}
    </div>
  );
}
