"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { boton, campo } from "@/components/ui";
import type { Resultado } from "@/lib/clasificar-3d";

import {
  categoria,
  categorias,
  controlInterno,
  estimada,
  paraMesa,
  type Control,
  type Pendiente,
} from "@/lib/control-3d";
import { getChoques } from "@/api/archivos";
const clave = ({ a, b }: Resultado) => [a.guid, b.guid].sort().join("/");
const losa = (p: Resultado) => (p.a.clase === "IFCSLAB" ? p.a : p.b);
function escenario(p: Resultado, espesores: Record<string, string>) {
  if (p.limiteEspesorMm === undefined) return;
  const espesorMm = Number(espesores[losa(p).guid]);
  if (!Number.isFinite(espesorMm) || espesorMm <= 0) return;
  const diferencia = espesorMm - p.limiteEspesorMm;
  return {
    espesorMm,
    resultado: Math.abs(diferencia) <= 0.01 ? "En el límite" : diferencia > 0 ? "Persiste" : "Sin solape",
  };
}
export function Interferencias3d({
  url,
  bloqueado,
  versiones,
}: {
  versiones: Control[];
  url: string;
  bloqueado: boolean;
}) {
  const router = useRouter();
  const [control, setControl] = useState<{ pendientes: Pendiente[]; avisos: string[] }>({ pendientes: [], avisos: [] });
  const [datos, setDatos] = useState<Resultado[]>();
  const [estado, setEstado] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [filtro, setFiltro] = useState("");
  const [regla, setRegla] = useState("");
  const [buscar, setBuscar] = useState("");
  const [limite, setLimite] = useState(15);
  const [decisiones, setDecisiones] = useState<Record<string, string>>({});
  const [avisosLosa, setAvisosLosa] = useState<string[]>([]);
  const [espesores, setEspesores] = useState<Record<string, string>>({});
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
      setAvisosLosa([
        ...new Set(
          (piezas as Resultado["a"][]).flatMap((p) => [
            ...(p.avisosLosa ?? []),
            ...(p.clase === "IFCSLAB" && p.criterio.includes("Unidad supuesta") ? [p.criterio] : []),
          ]),
        ),
      ]);

      const calidad = controlInterno(
        piezas,
        resultados,
        await Promise.all(
          versiones.map(async (v) => {
            try {
              return { ...v, datos: await getChoques(v.id) };
            } catch {
              return v;
            }
          }),
        ),
      );
      setDatos(resultados);
      setControl(calidad);
      setFiltro(
        categorias.find(
          (c) => resultados.some((p) => categoria(p) === c) || calidad.pendientes.some((p) => p.categoria === c),
        ) ?? categorias[0],
      );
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
          Detección inteligente de interferencias
        </button>
        <p role="status">{estado}</p>
      </div>
    );
  const probables = datos.filter(paraMesa).length;
  const prioridad = datos.filter((p) => paraMesa(p) && categoria(p) === categorias[1]).length;
  const cantidad = (c: string) =>
    datos.filter((p) => categoria(p) === c).length + control.pendientes.filter((p) => p.categoria === c).length;
  const extras = control.pendientes.filter(
    (p) =>
      p.categoria === filtro &&
      (!regla || regla === "control CAD") &&
      JSON.stringify(p).toLowerCase().includes(buscar.trim().toLowerCase()),
  );
  async function llevarMesa() {
    setOcupado(true);
    setEstado("Preparando la revisión geométrica…");
    try {
      const res = await fetch(url.replace("/solidos-3d.json?", "/revisiones-3d?"), { method: "POST" });
      const rev = await res.json();
      if (!res.ok) throw Error(rev.error || "No se pudo crear la revisión.");
      router.push("/proyectos/" + encodeURIComponent(rev.proyecto_id) + "/revisiones/" + encodeURIComponent(rev.id));
    } catch (e) {
      setEstado(e instanceof Error ? e.message : "No se pudo abrir la mesa.");
      setOcupado(false);
    }
  }
  const grupos = new Map<string, Resultado[]>();
  for (const p of datos)
    if (p.limiteEspesorMm !== undefined) {
      const id = losa(p).guid;
      if (!grupos.has(id)) grupos.set(id, []);
      grupos.get(id)!.push(p);
    }
  const filtrados = datos
    .filter((p) => categoria(p) === filtro)
    .sort((a, b) => Number(paraMesa(b)) - Number(paraMesa(a)));
  const visibles = filtrados.filter(
    (p) =>
      (!regla || (regla === "prioridad" ? paraMesa(p) : p.regla === regla)) &&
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
          {
            control,
            resultados: datos.map((p) => ({
              categoria: categoria(p),
              ...p,
              escenario: escenario(p, espesores),
              dictamenManual: decisiones[clave(p)] || null,
            })),
          },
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
      {avisosLosa.length > 0 && (
        <aside role="status" className="space-y-1 rounded border border-borde p-3">
          <strong>Espesores de losa y fundación por verificar</strong>
          <p>
            Sin unidad explícita, Muzubi supone centímetros entre 10 y 50 para losas y entre 20 y 100 para fundaciones.
            Verifica la medida y la losa antes de validar los cruces.
          </p>
          {avisosLosa.map((a) => (
            <p key={a}>{a}</p>
          ))}
        </aside>
      )}
      <h3 className="font-semibold text-texto">Detección de interferencias</h3>
      <p>
        El modelo 3D determina los conflictos. Los cruces en planta y las cotas estimadas requieren verificación. Los
        descartes automáticos incluyen conexiones y falsos positivos probables.
      </p>
      {control.avisos.map((nota, i) => (
        <p key={i} role="status" className="text-aviso">
          {nota}
        </p>
      ))}
      {grupos.size > 0 && (
        <details className="rounded-lg border border-borde p-3">
          <summary className="cursor-pointer font-semibold">Comprobar espesores de losas</summary>
          <p className="my-2">
            Introduce el espesor documentado en mm. Se mantienen fijas la cara superior y las redes. Se comparan solo
            los solapes existentes bajo cada losa. El IFC y los dictámenes originales se conservan.
          </p>
          {[...grupos].map(([id, pares]) => {
            const l = losa(pares[0]);
            const simulados = pares.map((p) => escenario(p, espesores)?.resultado);
            return (
              <div key={id} className="my-3">
                <label>
                  Nivel {l.nivel + 1} · {l.tipo} · {pares.length} cruces · modelo {Math.round(l.alto * 1000)} mm
                  <span className="block">{l.criterio}</span>
                  <input
                    type="number"
                    className={campo}
                    min="0.01"
                    step="any"
                    placeholder="Espesor documentado (mm)"
                    value={espesores[id] ?? ""}
                    onChange={(e) => setEspesores({ ...espesores, [id]: e.target.value })}
                  />
                </label>
                {simulados[0] && (
                  <p role="status">
                    {["Persiste", "En el límite", "Sin solape"]
                      .map((s) => s + " · " + simulados.filter((t) => t === s).length)
                      .join(" / ")}
                  </p>
                )}
                <button
                  type="button"
                  className={boton.fantasma}
                  onClick={() => {
                    setFiltro(categorias[1]);
                    setRegla("espesor y cota");
                    setBuscar(id);
                    setLimite(15);
                  }}
                >
                  Ver cruces de esta losa
                </button>
              </div>
            );
          })}
        </details>
      )}
      <div className="grid gap-2 sm:grid-cols-3">
        {categorias.map((c) => (
          <button
            key={c}
            type="button"
            aria-pressed={filtro === c}
            className={filtro === c ? boton.primario : boton.secundario}
            onClick={() => {
              setFiltro(c);
              setRegla("");
              setBuscar("");
              setLimite(15);
            }}
          >
            {c} · {cantidad(c)}
          </button>
        ))}
      </div>
      {prioridad > 0 && (
        <button
          type="button"
          className={boton.secundario}
          onClick={() => {
            setFiltro(categorias[1]);
            setRegla("prioridad");
            setBuscar("");
            setLimite(15);
          }}
        >
          Ver solapes 3D con elevación por verificar · {prioridad}
        </button>
      )}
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
        {filtro === categorias[1] && prioridad > 0 && (
          <option value="prioridad">Solapes prioritarios ({prioridad})</option>
        )}
        {control.pendientes.some((p) => p.categoria === filtro) && <option value="control CAD">Control CAD</option>}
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
        {visibles.length + extras.length} resultados. Las decisiones manuales se conservan hasta cambiar de modelo o
        cerrar la página. Exporta antes de salir.
      </p>
      <button type="button" className={boton.secundario} onClick={exportar}>
        Exportar revisión completa JSON
      </button>
      {probables > 0 && (
        <div className="space-y-2">
          <p>
            La mesa recibe los solapes probables con volumen, incluidos los que requieren verificar cotas. Exporta tus
            dictámenes manuales antes de continuar.
          </p>
          <button type="button" className={boton.primario} disabled={ocupado || bloqueado} onClick={llevarMesa}>
            Llevar a la mesa · {probables}
          </button>
          <p role="status">{estado}</p>
        </div>
      )}
      <div className="max-h-96 space-y-2 overflow-y-auto">
        {visibles.slice(0, limite).map((p) => (
          <details key={clave(p)} className="rounded-lg border border-borde p-3">
            <summary className="cursor-pointer font-semibold text-texto">
              {p.a.clase.slice(3)} × {p.b.clase.slice(3)} · {p.regla}{" "}
              {paraMesa(p) && categoria(p) === categorias[1] ? "· Verificar elevación" : ""}{" "}
              {decisiones[clave(p)] && " · " + decisiones[clave(p)]}
            </summary>
            <p className="mt-2">{p.motivo}</p>
            <p>
              {p.soloPlanta ? "Sin volumen compartido" : p.estado} ·{" "}
              {estimada(p.a) || estimada(p.b) ? "Elevación estimada" : "Consultar evidencia de las piezas"}
            </p>
            {escenario(p, espesores) && (
              <p>
                Escenario de {escenario(p, espesores)?.espesorMm} mm · {escenario(p, espesores)?.resultado}
              </p>
            )}
            {p.evidencia?.map((id) => (
              <p key={id}>
                Pieza vinculada · <code className="select-all break-all">{id}</code>
              </p>
            ))}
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
        {extras.slice(0, Math.max(0, limite - visibles.length)).map(({ archivo, grupo: g, motivo }, i) => (
          <details key={"cad" + i} className="rounded-lg border border-borde p-3">
            <summary className="cursor-pointer font-semibold">
              {archivo} · {g.a.capa} × {g.b.capa}
            </summary>
            <p>{motivo}</p>
            <p>
              Referencias CAD · {g.a.handles.join(", ")} / {g.b.handles.join(", ")}
            </p>
          </details>
        ))}
        {visibles.length + extras.length > limite && (
          <button type="button" className={boton.secundario} onClick={() => setLimite(limite + 15)}>
            Mostrar más
          </button>
        )}
      </div>
    </section>
  );
}
