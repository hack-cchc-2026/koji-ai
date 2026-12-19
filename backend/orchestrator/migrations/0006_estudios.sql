-- Estudio de los proyectos de una empresa (MCP: prompt estudiar_proyectos y tools estudio_*;
-- web: /estudios/<id>, servido por koji-ai-agentes). El agente lee las carpetas en el computador
-- de la persona y aquí deja la bitácora, la calidad de los datos por proyecto, los casos de
-- interferencias resueltas con su fuente, y las conclusiones. Fechas en ISO 8601 (UTC).
CREATE TABLE IF NOT EXISTS estudios (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  carpeta TEXT NOT NULL,                       -- la carpeta raíz, como la nombra la persona
  estado TEXT NOT NULL CHECK (estado IN ('en_curso', 'terminado')),
  fase TEXT NOT NULL CHECK (fase IN ('inventario', 'calidad', 'evidencia', 'sintesis', 'resultado')),
  proyectos TEXT NOT NULL DEFAULT '[]',        -- JSON: inventario y calidad de cada proyecto
  resultado TEXT,                              -- JSON: perfiles, coordinador, patrones, limitaciones
  creado_por TEXT NOT NULL,
  creado_en TEXT NOT NULL,
  actualizado_en TEXT NOT NULL,
  terminado_en TEXT
);

CREATE TABLE IF NOT EXISTS estudio_eventos (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  estudio_id TEXT NOT NULL REFERENCES estudios(id),
  t TEXT NOT NULL,
  fase TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('inicio', 'avance', 'proyecto', 'casos', 'conclusion')),
  mensaje TEXT NOT NULL,
  archivos_leidos INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS estudio_eventos_estudio ON estudio_eventos (estudio_id, n);

-- Interferencias resueltas que el agente encontró, con la fuente que lo muestra.
CREATE TABLE IF NOT EXISTS estudio_casos (
  id TEXT PRIMARY KEY,
  estudio_id TEXT NOT NULL REFERENCES estudios(id),
  proyecto TEXT NOT NULL,
  interferencia TEXT NOT NULL,
  disciplinas TEXT NOT NULL DEFAULT '[]',      -- JSON
  cede TEXT,                                   -- disciplina que modificó su diseño
  como TEXT NOT NULL,                          -- la maniobra: desvío, cambio de cota, pasada...
  motivo TEXT NOT NULL,
  decidido_por TEXT,                           -- rol o persona, si la fuente lo dice
  fuente TEXT NOT NULL,                        -- archivo (y página o fecha)
  cita TEXT,                                   -- texto breve de la fuente
  confianza TEXT NOT NULL CHECK (confianza IN ('alta', 'media', 'baja')),
  registrado_en TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS estudio_casos_estudio ON estudio_casos (estudio_id);
