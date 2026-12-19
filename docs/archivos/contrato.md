# Administrador de archivos: contrato

Pieza de Koji que guarda, versiona y preprocesa los archivos de cada proyecto para que
un agente (ChatGPT vía MCP, lo construye otra parte del equipo) los pueda leer.

- **Planos:** `.dwg` (y `.dxf` como respaldo).
- **Normativa:** `.pdf`, `.docx`, `.html`, `.txt`, `.md`. Cada norma es **general** (OGUC, NCh,
  aplica a todo proyecto) o **local** (bases, especificaciones del mandante, ordenanza local).
- **Versiones:** subir un archivo con el mismo nombre lógico en el mismo proyecto crea una
  versión nueva. Nunca se pisa nada. Se puede comparar cualquier par de versiones.
- **Varios usuarios a la vez:** cada subida es una versión con autor. Si alguien subió una
  versión mientras otro preparaba la suya, la nueva queda marcada como `conflicto`.
- **Preprocesamiento en cola FIFO** (tabla `trabajos` en D1, sin Cloudflare Queues).
- **Login:** con Google en la web (README, *Inicio de sesión*). La web pone el correo de la
  sesión en la cabecera `X-Koji-Usuario`; `subido_por` y `creado_por` guardan ese correo.

## Arquitectura

```
navegador ──/api/archivos/*──▶ koji-ai-web (worker.ts) ──service binding FILES──▶ koji-ai-files (TS)
                                    │                                               │  D1  koji-ai-db (tablas de 0002_archivos.sql)
                                    └──/api/* resto──▶ koji-ai-api (Python)          │  R2  koji-ai-files (binding BUCKET)
                                                                                    └  cron cada minuto: procesa la cola
```

En local: `koji-ai-files` corre con `wrangler dev --local` en el puerto **8787**, y
`next dev` reescribe `/api/archivos/*` hacia `http://localhost:8787`.

## Usuarios simulados

| id | nombre | rol |
|---|---|---|
| `u-nicolas` | Nicolás | Diseño |
| `u-claudia` | Claudia | Ing. estructural |
| `u-cristobal` | Cristóbal | Ing. estructural |
| `u-daniel` | Daniel | Ing. informático |
| `u-andres` | Andrés | Ing. de IA |

Sin cabecera: `u-nicolas` (local sin login y el MCP). Con login, la cabecera trae el correo y el
nombre sale de la tabla `usuarios` (rol `Admin` o `Miembro`). Las versiones antiguas siguen
mostrando a estos usuarios simulados.

## Estados

- Versión: `en_cola` → `procesando` → `listo` | `error`
- Trabajo: `pendiente` → `tomado` → `hecho` | `error` (un trabajo `tomado` hace más de 5 min vuelve a tomarse; máximo 3 intentos)

## API (`/api/archivos`, JSON, errores `{ "error": "mensaje en español" }`)

| Método y ruta | Qué hace | Respuesta |
|---|---|---|
| `GET /usuarios` | Usuarios simulados | `Usuario[]` |
| `GET /proyectos` | Lista de proyectos | `Proyecto[]` |
| `POST /proyectos` `{nombre, descripcion?}` | Crea un proyecto | `Proyecto` (201) |
| `GET /proyectos/:pid` | Proyecto y sus documentos | `ProyectoDetalle` |
| `PATCH /proyectos/:pid` `{nombre?, descripcion?}` | Cambia nombre o descripción | `Proyecto` |
| `DELETE /proyectos/:pid` | Borra el proyecto con documentos, versiones, trabajos, fragmentos, revisiones, decisiones, contextos y sus archivos en el bucket. No se puede deshacer | `{borrado}` |
| `POST /proyectos/:pid/subidas` (multipart) | Sube un archivo; crea documento o versión nueva | `ResultadoSubida` (201) |
| `GET /proyectos/:pid/actividad` | Últimos 30 eventos | `Evento[]` |
| `GET /proyectos/:pid/normas/buscar?q=` | Búsqueda de texto en las normas listas (FTS5) | `ResultadoBusqueda[]` |
| `GET /documentos/:did` | Documento con todas sus versiones (más nueva primero) | `DocumentoDetalle` |
| `GET /documentos/:did/comparar?a=N&b=M` | Diferencias entre versiones N y M (números, no ids) | `Comparacion` |
| `GET /versiones/:vid` | Una versión | `Version` |
| `GET /versiones/:vid/descargar` | El archivo original | bytes |
| `GET /versiones/:vid/extraccion` | Lo que leerá el agente | `PlanoExtraccion` o `NormaExtraccion` |
| `GET /versiones/:vid/choques` | Choques del plano agrupados por evento, con nivel (misma lógica que la herramienta del MCP). Se guarda en R2 la primera vez | `ChoquesPlano` |
| `GET /versiones/:vid/vista.svg` | Vista del plano (solo planos listos) | SVG |
| `POST /versiones/:vid/reprocesar` | Vuelve a procesar una versión `listo` o `error` (el original no cambia; extracción, vista y fragmentos se reemplazan). 409 si ya está en cola o procesando | `Version` (202) |
| `GET /cola` | Últimos 50 trabajos, con posición en la fila | `Trabajo[]` |
| `POST /cola/procesar` | Procesa lo pendiente ahora (útil en local) | `{procesados: number}` |

### Campos de la subida (multipart)

- `archivo` (obligatorio)
- `nombre`: nombre lógico del documento. Por defecto, el nombre del archivo sin extensión.
- `alcance`: `general` | `local`. Solo normas; por defecto `local`.
- `mensaje`: descripción del cambio, como un commit. Por defecto `"Versión N"`.
- `version_base`: número de la última versión que el usuario vio. Si la última real es
  mayor, la subida igual se guarda y `conflicto = true`.

El tipo sale de la extensión: `.dwg`/`.dxf` → `plano`; `.pdf`/`.docx`/`.html`/`.htm`/`.txt`/`.md` → `norma`.
Se valida el contenido: DWG empieza con `AC10`, PDF con `%PDF-`, DOCX con `PK\x03\x04`.
Límites: planos 15 MB (la lectura con LibreDWG tiene 96 MB de memoria; ver README), normas 25 MB.

## Tipos (TypeScript; los mismos en backend y frontend)

```ts
export type TipoDocumento = "plano" | "norma";
export type Alcance = "general" | "local";
export type EstadoVersion = "en_cola" | "procesando" | "listo" | "error";

export interface Usuario { id: string; nombre: string; rol: string }

export interface Proyecto {
  id: string; nombre: string; descripcion: string;
  creado_en: string; creado_por: Usuario;          // ISO 8601
  n_planos: number; n_normas: number; actualizado_en: string;
}

export interface Version {
  id: string; documento_id: string; numero: number;
  archivo: string; tamano: number; sha256: string;
  mensaje: string; subido_por: Usuario; subido_en: string;
  version_base: number | null; conflicto: boolean;
  estado: EstadoVersion; error: string | null; procesado_en: string | null;
  resumen: ResumenVersion | null;                  // null hasta que esté lista
}

export type ResumenVersion =
  | { tipo: "plano"; capas: number; entidades: number; textos: number; recintos: number; bloques: number; version_cad: string }
  | { tipo: "norma"; caracteres: number; fragmentos: number; paginas: number | null; titulo: string | null };

export interface Documento {
  id: string; proyecto_id: string; tipo: TipoDocumento; nombre: string;
  alcance: Alcance | null;                         // null en planos
  creado_en: string; n_versiones: number; ultima_version: Version;
}

export interface ProyectoDetalle extends Proyecto { documentos: Documento[] }
export interface DocumentoDetalle extends Documento { versiones: Version[] }

export interface ResultadoSubida {
  documento: Documento; version: Version;
  nuevo_documento: boolean; conflicto: boolean; ultima_antes: number | null;
}

export interface Evento {
  tipo: "subida" | "procesado" | "error";
  documento: { id: string; nombre: string; tipo: TipoDocumento };
  version: number; usuario: Usuario | null; en: string; detalle: string;
}

export interface Trabajo {
  id: number; posicion: number | null;             // 1 = el siguiente; null si ya no espera
  estado: "pendiente" | "tomado" | "hecho" | "error";
  intentos: number; creado_en: string;
  version: { id: string; numero: number };
  documento: { id: string; nombre: string; tipo: TipoDocumento };
  proyecto: { id: string; nombre: string };
}

// ---- Extracción de planos (lo que lee el agente) ----
export type Geo =
  | { k: "l"; p: [number, number, number, number] }           // línea
  | { k: "p"; p: number[]; cerrada: boolean }                  // polilínea, xy planos
  | { k: "c"; c: [number, number]; r: number }                 // círculo
  | { k: "a"; c: [number, number]; r: number; a0: number; a1: number } // arco, radianes
  | { k: "t"; p: [number, number]; s: string; h: number };     // texto

export interface EntidadPlano {
  h: string;          // handle del DWG (estable entre guardados del mismo dibujo)
  t: string;          // tipo: LINE, LWPOLYLINE, TEXT, INSERT, DIMENSION...
  c: string;          // capa
  g: string;          // huella de la geometría y propiedades (para detectar cambios)
  b: [number, number, number, number] | null; // caja: minx, miny, maxx, maxy (INSERT: la de sus partes)
  geo?: Geo;          // solo tipos dibujables
  partes?: Geo[];     // solo INSERT: geometría del bloque en coordenadas del dibujo (escala, rotación,
                      // anidados y MINSERT aplicados; sin textos ni sombreados). Sin ella, b es el
                      // punto de inserción.
}

export interface PlanoExtraccion {
  tipo: "plano"; formato: "dwg" | "dxf"; version_cad: string; unidades: string;
  limites: [number, number, number, number] | null;
  capas: { nombre: string; entidades: number; color: number | null; apagada: boolean }[];
  conteo_por_tipo: Record<string, number>;
  textos: { texto: string; capa: string; x: number; y: number; altura: number | null }[];
  cotas: { valor: number | null; texto: string | null; capa: string; x: number; y: number }[];
  bloques: { nombre: string; cantidad: number; ejemplos: { x: number; y: number; capa: string }[] }[];
  recintos: { capa: string; area: number; perimetro: number; vertices: number; centro: [number, number]; etiqueta: string | null }[];
  entidades: EntidadPlano[];
  resumen_md: string;  // resumen en Markdown pensado para el agente
  advertencias: string[];
  ia?: LecturaIA | null; // lectura con IA del preprocesamiento (null si falló; ausente en extracciones antiguas)
}

export interface LecturaIA {
  modelo: string; resumen: string;
  capas: { capa: string; disciplina: "electrico" | "sanitario" | "gas" | "arquitecto" | "estructura" | "otra"; descripcion: string }[];
  recintos: { etiqueta: string; uso: string }[];   // solo etiquetas que existen en el plano
  alertas: string[];
}

// ---- Extracción de normas ----
export interface Fragmento { orden: number; titulo: string | null; texto: string; pagina: number | null }
export interface NormaExtraccion {
  tipo: "norma"; alcance: Alcance; markdown: string; fragmentos: Fragmento[];
  metodo: "texto" | "unpdf" | "mammoth" | "html"; advertencias: string[];
}
export interface ResultadoBusqueda {
  documento: { id: string; nombre: string; alcance: Alcance }; version: number;
  fragmento: Fragmento; extracto: string;          // extracto con <mark>…</mark>
}

// ---- Comparación ----
export type Comparacion = ComparacionPlano | ComparacionNorma;
/** Grupo de cambios cercanos en el plano. `caja` en coordenadas del dibujo (y hacia arriba). */
export interface ZonaCambio {
  caja: [number, number, number, number];
  agregadas: number; eliminadas: number; modificadas: number;
  capas: string[]; // hasta 3, las con más cambios
}
export interface ComparacionPlano {
  tipo: "plano"; a: Version; b: Version;
  resumen: { agregadas: number; eliminadas: number; modificadas: number; sin_cambio: number };
  por_capa: { capa: string; agregadas: number; eliminadas: number; modificadas: number }[];
  textos: { cambio: "agregado" | "eliminado" | "modificado"; antes: string | null; despues: string | null; capa: string }[];
  svg: string;         // ambas versiones superpuestas: gris sin cambio, verde agregado, rojo eliminado, ámbar modificado
  metodo: "handle" | "huella"; // por handle; si casi ningún handle coincide, por huella de geometría
  zonas: ZonaCambio[]; // cambios agrupados por cercanía, en orden de lectura (arriba-izquierda primero)
  cambios: { agregadas: string[]; eliminadas: string[]; modificadas: string[] }; // handles: agregadas y modificadas de B, eliminadas de A
}
export interface ComparacionNorma {
  tipo: "norma"; a: Version; b: Version;
  resumen: { lineas_agregadas: number; lineas_eliminadas: number; fragmentos_cambiados: number };
  bloques: { titulo: string | null; lineas: { tipo: "+" | "-" | " "; texto: string; na: number | null; nb: number | null }[] }[];
}
```

## Datos

D1, migración `backend/orchestrator/migrations/0002_archivos.sql`. Tablas: `proyectos`,
`documentos`, `versiones`, `trabajos`, `fragmentos` y el índice FTS5 `fragmentos_fts`.

R2 (`koji-ai-files`):

```
proyectos/{pid}/documentos/{did}/v{N}/original/{archivo}
proyectos/{pid}/documentos/{did}/v{N}/extraccion.json
proyectos/{pid}/documentos/{did}/v{N}/vista.svg        (planos)
```

## Lectura de normas

Dentro del mismo Worker, sin servicios externos: PDF con `unpdf`, Word con `mammoth`,
HTML (`.html`/`.htm`) convertido a Markdown (títulos, párrafos, listas y tablas simples; sin scripts ni estilos),
`.txt`/`.md` tal cual. Se corta en fragmentos por artículo (`Artículo 4.1.2`, `Art. 12`) o
por títulos, y se indexa en FTS5. Workers AI (`toMarkdown`) quedaría como mejora, pero no
corre en local sin conectarse a la cuenta.

## Lector de DWG

`@mlightcad/libredwg-web` (LibreDWG compilado a WebAssembly, **licencia GPL-3.0**). Su código
JavaScript usa `new Function`, que Cloudflare Workers prohíbe; `scripts/preparar-libredwg.mjs`
lo parcha al instalar (ver `scripts/referencia-parche-libredwg.py`). Probado en `wrangler dev`
con DWG de AutoCAD 2000, 2010 y 2018: 20–65 ms por archivo. El Worker completo (LibreDWG, unpdf y mammoth) pesa ~2,8 MB comprimido.
También lee DXF.

## Pendiente fuera de esta pieza

- Algoritmos de operación sobre lo extraído (otros del equipo).
- Servidor MCP que lea `extraccion` y `normas/buscar`.
