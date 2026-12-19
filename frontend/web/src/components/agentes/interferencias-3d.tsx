"use client";
import { useState } from "react";
import { boton, campo } from "@/components/ui";
import type { Resultado } from "@/lib/clasificar-3d";

const categorias = ["Conflicto probable", "Revisar", "Falso positivo probable", "Conexión directa"] as const;
const clave = ({ a, b }: Resultado) => [a.guid, b.guid].sort().join("/");
export function Interferencias3d({ url, bloqueado }: { url: string; bloqueado: boolean }) {
  const [datos, setDatos] = useState<Resultado[]>();
  const [estado, setEstado] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [filtro, setFiltro] = useState("");
  const [regla, setRegla] = useState("");
  const [buscar, setBuscar] = useState("");
  const [limite, setLimite] = useState(15);
  const [decisiones, setDecisiones] = useState<Record<string, string>>({});
  async function analizar() {
    setOcupado(true);
    setEstado("Preparando los sólidos de los planos seleccionados…");
    try {
      const [res, { revisar }] = await Promise.all([fetch(url), import("@/lib/clasificar-3d")]);
      if (!res.ok) throw Error((await res.json()).error || "No se pudo obtener el modelo.");
      const piezas = await res.json();
      setEstado("Comprobando cruces y conexiones…");
      await new Promise((r) => setTimeout(r, 30));
      const resultados = revisar(piezas);
      setDatos(resultados);
      setFiltro(resultados[0]?.estado ?? "");
      setEstado("");
    } catch (e) {
      setEstado(e instanceof Error ? e.message : "No se pudo analizar el modelo.");
    } finally {
      setOcupado(false);
    }
  }
  if (!datos)
    return (
      <div className="space-y-2">
        <button type="button" className={boton.primario} disabled={bloqueado || ocupado} onClick={analizar}>
          Revisar interferencias
        </button>
        <p role="status">{estado}</p>
      </div>
    );
  const directos = datos.filter((p) => p.estado === "Conexión directa").length;
  const filtrados = datos.filter((p) => p.estado === filtro);
  const visibles = filtrados.filter(
    (p) =>
      (!regla || p.regla === regla) &&
      [p.a, p.b].some((q) =>
        [q.doc.nombre, q.h, q.guid, q.clase, q.capa, q.tipo ?? "", p.motivo]
          .join(" ")
          .toLowerCase()
          .includes(buscar.trim().toLowerCase()),
      ),
  );
  const exportar = () => {
    const archivo = new Blob(
      [
        JSON.stringify(
          datos.map((p) => ({ ...p, dictamenManual: decisiones[clave(p)] || null })),
          null,
          2,
        ),
      ],
      { type: "application/json" },
    );
    const link = document.createElement("a");
    link.href = URL.createObjectURL(archivo);
    link.download = "Muzubi-interferencias.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  };
  return (
    <section className="space-y-3 border-t border-borde pt-3" aria-label="Interferencias 3D">
      <h3 className="font-semibold text-texto">{datos.length - directos} pares sin conexión directa</h3>
      <p>
        Evaluación preliminar del modelo. Verifica las cotas estimadas, las reservas y los diámetros antes de confirmar
        un conflicto. Los contactos sin volumen quedan fuera.
      </p>
      <div className="grid grid-cols-2 gap-2">
        {categorias.map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={filtro === c}
            className={filtro === c ? boton.primario : boton.secundario}
            onClick={() => {
              setFiltro(c);
              setRegla("");
              setLimite(15);
            }}
          >
            {c} · {datos.filter((p) => p.estado === c).length}
          </button>
        ))}
      </div>
      <select
        className={campo}
        aria-label="Tipo de cruce"
        value={regla}
        onChange={(e) => {
          setRegla(e.target.value);
          setLimite(15);
        }}
      >
        <option value="">Todos los motivos</option>
        {[...new Set(filtrados.map((p) => p.regla))].map((k) => (
          <option key={k} value={k}>
            {k} ({filtrados.filter((p) => p.regla === k).length})
          </option>
        ))}
      </select>
      <input
        className={campo}
        aria-label="Buscar piezas"
        placeholder="Buscar por archivo, capa, clase, handle o GUID"
        value={buscar}
        onChange={(e) => {
          setBuscar(e.target.value);
          setLimite(15);
        }}
      />
      <p role="status">
        {visibles.length} resultados. Las decisiones manuales se conservan hasta cambiar de modelo o cerrar la página.
        Exporta antes de salir.
      </p>
      <button type="button" className={boton.secundario} onClick={exportar}>
        Exportar revisión completa JSON
      </button>
      <div className="max-h-96 space-y-2 overflow-y-auto">
        {visibles.slice(0, limite).map((p) => (
          <details key={clave(p)} className="rounded-lg border border-borde p-3">
            <summary className="cursor-pointer font-semibold text-texto">
              {p.a.clase.slice(3)} × {p.b.clase.slice(3)} · {p.regla}{" "}
              {decisiones[clave(p)] && " · " + decisiones[clave(p)]}
            </summary>
            <p className="mt-2">{p.motivo}</p>
            {[p.a, p.b].map((q) => (
              <div className="my-2 break-words border-l-2 border-borde pl-2" key={q.guid}>
                <strong>
                  {q.doc.nombre} · {q.h}
                </strong>
                <br />
                {q.capa} · Nivel {q.nivel + 1} · Z inicial {(q.base + q.z).toFixed(3)} m<br />
                <code className="select-all break-all">{q.guid}</code>
                <p>{q.criterio}</p>
              </div>
            ))}
            <select
              aria-label="Dictamen manual"
              className={campo}
              value={decisiones[clave(p)] ?? ""}
              onChange={(e) => setDecisiones({ ...decisiones, [clave(p)]: e.target.value })}
            >
              <option value="">Sin dictamen manual</option>
              <option>Conflicto confirmado</option>
              <option>Falso positivo</option>
              <option>Faltan antecedentes</option>
            </select>
          </details>
        ))}
        {visibles.length > limite && (
          <button type="button" className={boton.secundario} onClick={() => setLimite(limite + 15)}>
            Mostrar más
          </button>
        )}
      </div>
    </section>
  );
}
