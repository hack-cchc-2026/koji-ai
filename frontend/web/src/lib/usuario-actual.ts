import { useSyncExternalStore } from "react";

/**
 * Usuario de prueba elegido en el selector (todavía no hay login).
 * Se guarda en localStorage y viaja en la cabecera `X-Koji-Usuario`.
 */
const CLAVE = "koji.usuario";
export const USUARIO_POR_DEFECTO = "u-nicolas";

const oyentes = new Set<() => void>();

export function usuarioActual(): string {
  if (typeof window === "undefined") return USUARIO_POR_DEFECTO;
  return window.localStorage.getItem(CLAVE) ?? USUARIO_POR_DEFECTO;
}

export function elegirUsuario(id: string) {
  window.localStorage.setItem(CLAVE, id);
  oyentes.forEach((o) => o());
}

function suscribir(oyente: () => void) {
  oyentes.add(oyente);
  window.addEventListener("storage", oyente);
  return () => {
    oyentes.delete(oyente);
    window.removeEventListener("storage", oyente);
  };
}

export function useUsuarioActual(): string {
  return useSyncExternalStore(suscribir, usuarioActual, () => USUARIO_POR_DEFECTO);
}
