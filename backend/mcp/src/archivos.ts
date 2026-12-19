// Cliente del administrador de archivos (koji-ai-files) por service binding.
// Contrato: docs/archivos/contrato.md. Los tipos son los del Worker (solo tipos, sin código).
import type {
  Comparacion,
  DocumentoDetalle,
  NormaExtraccion,
  PlanoExtraccion,
  Proyecto,
  ProyectoDetalle,
  ResultadoBusqueda,
  Version,
} from "../../files/src/tipos";
import { ErrorParaModelo } from "./tools/comun";

export type * from "../../files/src/tipos";

export class ClienteArchivos {
  constructor(private readonly files?: Fetcher) {}

  proyectos = () => this.get<Proyecto[]>("/proyectos");
  proyecto = (pid: string) => this.get<ProyectoDetalle>(`/proyectos/${enc(pid)}`);
  documento = (did: string) => this.get<DocumentoDetalle>(`/documentos/${enc(did)}`);
  extraccion = (vid: string) => this.get<PlanoExtraccion | NormaExtraccion>(`/versiones/${enc(vid)}/extraccion`);
  buscarNormas = (pid: string, q: string) =>
    this.get<ResultadoBusqueda[]>(`/proyectos/${enc(pid)}/normas/buscar?q=${encodeURIComponent(q)}`);
  comparar = (did: string, a: number, b: number) => this.get<Comparacion>(`/documentos/${enc(did)}/comparar?a=${a}&b=${b}`);

  /** La versión `numero` del documento o, sin número, la última procesada. */
  async version(did: string, numero?: number): Promise<{ documento: DocumentoDetalle; version: Version }> {
    const documento = await this.documento(did);
    const version =
      numero === undefined
        ? documento.versiones.find((v) => v.estado === "listo")
        : documento.versiones.find((v) => v.numero === numero);
    if (!version) {
      throw new ErrorParaModelo(
        numero === undefined
          ? `El documento "${documento.nombre}" no tiene ninguna versión procesada todavía.`
          : `El documento "${documento.nombre}" no tiene versión ${numero}.`,
      );
    }
    return { documento, version };
  }

  /** La extracción de una versión (por defecto la última procesada) y su documento. */
  async extraccionDe(did: string, numero?: number) {
    const { documento, version } = await this.version(did, numero);
    return { documento, version, extraccion: await this.extraccion(version.id) };
  }

  private async get<T>(ruta: string): Promise<T> {
    if (!this.files) {
      throw new ErrorParaModelo("El MCP no está conectado al administrador de archivos (falta el binding FILES).");
    }
    // El host no importa: el service binding entrega la petición directo al Worker.
    const res = await this.files.fetch(new Request(`https://koji-ai-files/api/archivos${ruta}`));
    if (res.ok) return (await res.json()) as T;
    const cuerpo = (await res.json().catch(() => null)) as { error?: string } | null;
    // 4xx: no existe, no está procesado, parámetros malos. El mensaje del Worker sirve al modelo.
    if (res.status < 500 && cuerpo?.error) throw new ErrorParaModelo(cuerpo.error);
    throw new Error(`koji-ai-files ${ruta}: HTTP ${res.status} ${cuerpo?.error ?? ""}`);
  }
}

const enc = encodeURIComponent;
