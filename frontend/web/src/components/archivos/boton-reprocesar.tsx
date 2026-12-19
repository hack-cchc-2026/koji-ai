"use client";

import { useState } from "react";

import { reprocesarVersion } from "@/api/archivos";
import type { Version } from "@/api/archivos-tipos";
import { boton } from "@/components/ui";

/**
 * Vuelve a procesar una versión lista o con error (por ejemplo, un plano procesado antes de que la
 * extracción trajera la geometría de los bloques). `alEncolar` refresca el documento: con la
 * versión en cola, la página se actualiza sola hasta que termine.
 */
export function BotonReprocesar({ version, alEncolar }: { version: Version; alEncolar: () => void }) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ocupada = version.estado === "en_cola" || version.estado === "procesando";

  async function reprocesar() {
    setEnviando(true);
    setError(null);
    try {
      await reprocesarVersion(version.id);
      alEncolar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo reprocesar.");
    } finally {
      setEnviando(false);
    }
  }

  return (
    <span className="flex items-center gap-2">
      {error && <span className="text-xs text-peligro-700">{error}</span>}
      <button
        type="button"
        onClick={reprocesar}
        disabled={enviando || ocupada}
        className={boton.secundario}
        title="Vuelve a leer el archivo original y reemplaza lo que ve el agente"
      >
        {enviando ? "Enviando…" : "Reprocesar"}
      </button>
    </span>
  );
}
