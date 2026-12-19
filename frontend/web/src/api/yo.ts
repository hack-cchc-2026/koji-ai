import { apiFetch } from "./client";

/** La cuenta de la sesión (la responde worker.ts después del login). */
export interface Yo {
  correo: string;
  nombre: string | null;
  rol: "miembro" | "admin";
}

export const getYo = () => apiFetch<Yo>("/yo");
