"use client";

import Link from "next/link";
import { useState } from "react";

import { subirArchivo } from "@/api/archivos";
import type { Alcance, Documento, ResultadoSubida, TipoDocumento } from "@/api/archivos-tipos";
import { formatoBytes, LIMITE_BYTES, sinExtension, tipoPorExtension } from "@/lib/formato";
import { boton, campo, cx, IconoTipo, Insignia } from "@/components/ui";

const ACEPTA = ".dwg,.dxf,.pdf,.docx,.html,.htm,.txt,.md";

type Estado = "preparado" | "subiendo" | "listo" | "error";

interface Item {
  clave: string;
  archivo: File;
  tipo: TipoDocumento | null;
  nombre: string;
  alcance: Alcance;
  mensaje: string;
  /** Última versión que el usuario vio del documento con ese nombre al preparar la subida. */
  versionBase: number | null;
  estado: Estado;
  progreso: number;
  resultado?: ResultadoSubida;
  error?: string;
}

const buscarDoc = (docs: Documento[], nombre: string, tipo: TipoDocumento | null) =>
  docs.find((d) => d.tipo === tipo && d.nombre.trim() === nombre.trim());

export function ZonaSubida({
  pid,
  documentos,
  alSubir,
  compacta = false,
  destino,
}: {
  pid: string;
  documentos: Documento[];
  alSubir: () => void;
  /** Una sola línea (el proyecto ya tiene archivos); sigue siendo una zona de arrastre visible. */
  compacta?: boolean;
  /** En la página de un documento: todo lo que se suelte es su versión siguiente, se llame como se llame. */
  destino?: Documento;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [encima, setEncima] = useState(false);
  const [subiendo, setSubiendo] = useState(false);

  function agregar(lista: FileList | null) {
    if (!lista?.length) return;
    const nuevos = Array.from(lista, (archivo, i): Item => {
      const tipo = destino?.tipo ?? tipoPorExtension(archivo.name);
      const nombre = destino?.nombre ?? sinExtension(archivo.name);
      const doc = destino ?? buscarDoc(documentos, nombre, tipo);
      return {
        clave: `${Date.now()}-${i}-${archivo.name}`,
        archivo,
        tipo,
        nombre,
        alcance: doc?.alcance ?? "local",
        mensaje: "",
        versionBase: doc?.ultima_version.numero ?? null,
        estado: "preparado",
        progreso: 0,
      };
    });
    setItems((prev) => [...prev.filter((p) => p.estado !== "listo"), ...nuevos]);
  }

  const cambiar = (clave: string, cambios: Partial<Item>) =>
    setItems((prev) => prev.map((p) => (p.clave === clave ? { ...p, ...cambios } : p)));

  function cambiarNombre(item: Item, nombre: string) {
    const doc = buscarDoc(documentos, nombre, item.tipo);
    cambiar(item.clave, {
      nombre,
      versionBase: doc?.ultima_version.numero ?? null,
      alcance: doc?.alcance ?? item.alcance,
    });
  }

  const validos = items.filter((i) => i.estado === "preparado" && problema(i) === null);

  async function subirTodo() {
    setSubiendo(true);
    // Una por una: el orden de las versiones queda igual al orden de la lista.
    for (const item of validos) {
      cambiar(item.clave, { estado: "subiendo", progreso: 0, error: undefined });
      try {
        const resultado = await subirArchivo(
          pid,
          {
            archivo: item.archivo,
            nombre: item.nombre.trim(),
            alcance: item.tipo === "norma" ? item.alcance : undefined,
            mensaje: item.mensaje.trim() || undefined,
            version_base: item.versionBase,
          },
          (progreso) => cambiar(item.clave, { progreso }),
        );
        cambiar(item.clave, { estado: "listo", progreso: 1, resultado });
      } catch (err) {
        cambiar(item.clave, {
          estado: "error",
          error: err instanceof Error ? err.message : "No se pudo subir el archivo.",
        });
      }
      alSubir();
    }
    setSubiendo(false);
  }

  return (
    <div className="space-y-3">
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setEncima(true);
        }}
        onDragLeave={() => setEncima(false)}
        onDrop={(e) => {
          e.preventDefault();
          setEncima(false);
          agregar(e.dataTransfer.files);
        }}
        className={cx(
          "flex cursor-pointer border-2 border-dashed transition-colors focus-within:border-acento focus-within:ring-2 focus-within:ring-acento/20",
          compacta
            ? "flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5"
            : "flex-col items-center justify-center gap-2 px-6 py-8 text-center",
          encima ? "border-acento bg-acento-fondo" : "border-borde-fuerte bg-superficie hover:bg-fondo",
        )}
      >
        <input
          type="file"
          multiple
          accept={ACEPTA}
          className="sr-only"
          onChange={(e) => {
            agregar(e.target.files);
            e.target.value = "";
          }}
        />
        <svg
          viewBox="0 0 24 24"
          className={cx("shrink-0 text-texto-3", compacta ? "size-5" : "size-7")}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden
        >
          <path d="M12 16V4m0 0l-4 4m4-4l4 4M4 15v3a2 2 0 002 2h12a2 2 0 002-2v-3" />
        </svg>
        {destino ? (
          <>
            <p className="text-cuerpo text-texto">
              <span className="font-medium">Sube aquí la nueva versión</span> de {destino.nombre}: quedará como{" "}
              <span className="font-mono">v{destino.ultima_version.numero + 1}</span>, o{" "}
              <span className="font-medium text-acento underline underline-offset-2">elige el archivo</span>
            </p>
            <p className="text-meta text-texto-3 sm:ml-auto">
              {destino.tipo === "plano" ? <span className="font-mono">.dwg .dxf</span> : <span className="font-mono">.pdf .docx .html .txt .md</span>} · el historial no se pierde
            </p>
          </>
        ) : compacta ? (
          <>
            <p className="text-cuerpo text-texto">
              <span className="font-medium">Arrastra aquí</span> planos <span className="font-mono text-meta">.dwg</span> o normas{" "}
              <span className="font-mono text-meta">.pdf/.docx</span>, o{" "}
              <span className="font-medium text-acento underline underline-offset-2">elige archivos</span>
            </p>
            <p className="text-meta text-texto-3 sm:ml-auto">
              también <span className="font-mono">.dxf .html .txt .md</span> · planos 15 MB, normas 25 MB
            </p>
          </>
        ) : (
          <>
            <p className="text-cuerpo font-medium text-texto">
              Arrastra aquí tus planos <span className="font-mono text-meta">.dwg</span> o normas{" "}
              <span className="font-mono text-meta">.pdf/.docx</span>
            </p>
            <p className="text-meta text-texto-2">
              o <span className="font-medium text-acento underline underline-offset-2">elige archivos</span> · también{" "}
              <span className="font-mono">.dxf .html .txt .md</span> · planos hasta 15 MB, normas hasta 25 MB
            </p>
          </>
        )}
      </label>

      {items.length > 0 && (
        <div className="border border-borde bg-superficie">
          <ul className="divide-y divide-borde">
            {items.map((item) => (
              <FilaSubida
                key={item.clave}
                item={item}
                pid={pid}
                doc={buscarDoc(documentos, item.nombre, item.tipo)}
                alCambiarNombre={(n) => cambiarNombre(item, n)}
                alCambiar={(c) => cambiar(item.clave, c)}
                alQuitar={() => setItems((prev) => prev.filter((p) => p.clave !== item.clave))}
              />
            ))}
          </ul>
          <div className="flex items-center justify-between gap-3 border-t border-borde bg-fondo px-4 py-2.5">
            <button
              className={boton.fantasma}
              disabled={subiendo}
              onClick={() => setItems((prev) => prev.filter((p) => p.estado === "subiendo"))}
            >
              Limpiar lista
            </button>
            <button className={boton.primario} disabled={subiendo || validos.length === 0} onClick={subirTodo}>
              {subiendo
                ? "Subiendo…"
                : validos.length <= 1
                  ? validos.length === 0 ? "Subir" : "Subir 1 archivo"
                  : `Subir ${validos.length} archivos`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function problema(item: Item): string | null {
  if (!item.tipo) return "Formato no soportado. Usa .dwg, .dxf, .pdf, .docx, .html, .txt o .md.";
  if (item.archivo.size > LIMITE_BYTES[item.tipo])
    return item.tipo === "plano"
      ? `Supera el límite de ${formatoBytes(LIMITE_BYTES.plano)} para planos. Límpialo en AutoCAD (PURGE y AUDIT) o divídelo por nivel o especialidad.`
      : `Supera el límite de ${formatoBytes(LIMITE_BYTES.norma)} para normas.`;
  if (!item.nombre.trim()) return "Escribe un nombre para el documento.";
  return null;
}

function FilaSubida({
  item,
  pid,
  doc,
  alCambiarNombre,
  alCambiar,
  alQuitar,
}: {
  item: Item;
  pid: string;
  doc: Documento | undefined;
  alCambiarNombre: (nombre: string) => void;
  alCambiar: (c: Partial<Item>) => void;
  alQuitar: () => void;
}) {
  const editable = item.estado === "preparado" || item.estado === "error";
  const error = problema(item);
  const r = item.resultado;

  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="mt-1.5">{item.tipo ? <IconoTipo tipo={item.tipo} /> : <span className="block size-4" />}</div>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-meta text-texto-2">
            <span className="max-w-[24ch] truncate font-mono text-texto" title={item.archivo.name}>
              {item.archivo.name}
            </span>
            <span className="font-mono">{formatoBytes(item.archivo.size)}</span>
            {item.tipo && <Insignia tono={item.tipo === "plano" ? "azul" : "gris"}>{item.tipo === "plano" ? "Plano" : "Norma"}</Insignia>}
            {item.tipo && editable && (
              doc ? (
                <span className="text-texto-2">
                  Nueva versión de <span className="font-medium text-texto">{doc.nombre}</span>{" "}
                  <span className="font-mono">
                    (v{item.versionBase ?? doc.ultima_version.numero} → v{(item.versionBase ?? doc.ultima_version.numero) + 1})
                  </span>
                </span>
              ) : (
                <span className="text-texto-2">Documento nuevo · v1</span>
              )
            )}
          </div>

          {editable && item.tipo && (
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto]">
              <label className="block">
                <span className="sr-only">Nombre del documento</span>
                <input
                  value={item.nombre}
                  onChange={(e) => alCambiarNombre(e.target.value)}
                  placeholder="Nombre del documento"
                  className={campo}
                />
              </label>
              <label className="block">
                <span className="sr-only">¿Qué cambió?</span>
                <input
                  value={item.mensaje}
                  onChange={(e) => alCambiar({ mensaje: e.target.value })}
                  placeholder="¿Qué cambió? (ej. se movió el muro eje 3)"
                  className={campo}
                />
              </label>
              {item.tipo === "norma" ? (
                <div role="radiogroup" aria-label="Alcance de la norma" className="inline-flex border border-borde-fuerte bg-fondo p-0.5 text-cuerpo">
                  {(["general", "local"] as const).map((a) => (
                    <button
                      key={a}
                      type="button"
                      role="radio"
                      aria-checked={item.alcance === a}
                      onClick={() => alCambiar({ alcance: a })}
                      title={a === "general" ? "Aplica a todo proyecto (OGUC, NCh)" : "Solo este proyecto (bases, especificaciones, ordenanza local)"}
                      className={cx(
                        "px-2.5 py-1",
                        item.alcance === a ? "bg-superficie font-medium text-texto ring-1 ring-borde-fuerte" : "text-texto-2 hover:text-texto",
                      )}
                    >
                      {a === "general" ? "General" : "Local"}
                    </button>
                  ))}
                </div>
              ) : (
                <span className="hidden sm:block" />
              )}
            </div>
          )}

          {item.estado === "preparado" && error && <p className="text-meta text-peligro">{error}</p>}

          {item.estado === "subiendo" && (
            <div className="flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-superficie-2">
                <div className="h-full rounded-full bg-acento transition-[width]" style={{ width: `${Math.round(item.progreso * 100)}%` }} />
              </div>
              <span className="w-10 text-right font-mono text-meta text-texto-2">{Math.round(item.progreso * 100)}%</span>
            </div>
          )}

          {item.estado === "error" && (
            <p role="alert" className="border border-peligro-borde bg-peligro-fondo px-2.5 py-1.5 text-meta text-peligro">
              No se subió: {item.error}
            </p>
          )}

          {item.estado === "listo" && r && (
            <div className="space-y-1.5">
              <p className="text-cuerpo text-texto">
                <span className="font-medium text-ok">Subido</span> como{" "}
                <Link href={`/proyectos/${pid}/documentos/${r.documento.id}`} className="font-medium text-acento underline-offset-2 hover:underline">
                  {r.documento.nombre} <span className="font-mono">v{r.version.numero}</span>
                </Link>
                {r.nuevo_documento ? " · documento nuevo" : ""}
              </p>
              {r.conflicto && (
                <p role="status" className="border border-aviso-borde bg-aviso-fondo px-2.5 py-1.5 text-meta text-aviso">
                  <strong className="font-semibold">Ojo:</strong> alguien subió la{" "}
                  <span className="font-mono">v{r.ultima_antes}</span> mientras preparabas esta; tu archivo quedó como{" "}
                  <span className="font-mono">v{r.version.numero}</span>. Revisa las diferencias antes de seguir.
                </p>
              )}
            </div>
          )}
        </div>
        {editable && (
          <button onClick={alQuitar} className={boton.fantasma} aria-label={`Quitar ${item.archivo.name}`}>
            Quitar
          </button>
        )}
      </div>
    </li>
  );
}
