"use client";

import { useHealth } from "@/hooks/use-health";

/** El estado de la API solo se muestra si falla: cuando todo anda, no aporta. */
export function HealthStatus() {
  const { error } = useHealth();
  if (!error) return null;
  return <p role="status" className="text-aviso">No hay conexión con la API ({error.message}). Algunas funciones pueden no responder.</p>;
}
