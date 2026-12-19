-- Administrador de archivos (Worker koji-ai-files). Ver docs/archivos/contrato.md.
-- Fechas en ISO 8601 (UTC); los usuarios son ids simulados (u-nicolas, u-claudia, ...).

CREATE TABLE IF NOT EXISTS proyectos (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  descripcion TEXT NOT NULL DEFAULT '',
  creado_en TEXT NOT NULL,
  creado_por TEXT NOT NULL
);

-- Un documento es un nombre lógico dentro de un proyecto; sus archivos son las versiones.
CREATE TABLE IF NOT EXISTS documentos (
  id TEXT PRIMARY KEY,
  proyecto_id TEXT NOT NULL REFERENCES proyectos(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('plano', 'norma')),
  nombre TEXT NOT NULL,
  alcance TEXT CHECK (alcance IN ('general', 'local')),
  creado_en TEXT NOT NULL,
  UNIQUE (proyecto_id, tipo, nombre)
);

CREATE TABLE IF NOT EXISTS versiones (
  id TEXT PRIMARY KEY,
  documento_id TEXT NOT NULL REFERENCES documentos(id),
  numero INTEGER NOT NULL,
  archivo TEXT NOT NULL,
  tamano INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  mensaje TEXT NOT NULL,
  subido_por TEXT NOT NULL,
  subido_en TEXT NOT NULL,
  version_base INTEGER,
  conflicto INTEGER NOT NULL DEFAULT 0,
  estado TEXT NOT NULL DEFAULT 'en_cola' CHECK (estado IN ('en_cola', 'procesando', 'listo', 'error')),
  error TEXT,
  procesado_en TEXT,
  resumen TEXT, -- JSON de ResumenVersion
  UNIQUE (documento_id, numero)
);
CREATE INDEX IF NOT EXISTS versiones_subido_en ON versiones (subido_en);

-- Cola FIFO: el id autoincremental es el orden de llegada.
CREATE TABLE IF NOT EXISTS trabajos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version_id TEXT NOT NULL REFERENCES versiones(id),
  estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'tomado', 'hecho', 'error')),
  intentos INTEGER NOT NULL DEFAULT 0,
  creado_en TEXT NOT NULL,
  tomado_en TEXT,
  terminado_en TEXT,
  error TEXT
);
CREATE INDEX IF NOT EXISTS trabajos_estado ON trabajos (estado, id);

-- Fragmentos de normas (por artículo o título) e índice de texto completo.
CREATE TABLE IF NOT EXISTS fragmentos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  version_id TEXT NOT NULL REFERENCES versiones(id),
  orden INTEGER NOT NULL,
  titulo TEXT,
  texto TEXT NOT NULL,
  pagina INTEGER
);
CREATE INDEX IF NOT EXISTS fragmentos_version ON fragmentos (version_id, orden);

CREATE VIRTUAL TABLE IF NOT EXISTS fragmentos_fts USING fts5(
  titulo, texto,
  content = 'fragmentos', content_rowid = 'id',
  tokenize = 'unicode61 remove_diacritics 2'
);

CREATE TRIGGER IF NOT EXISTS fragmentos_ai AFTER INSERT ON fragmentos BEGIN
  INSERT INTO fragmentos_fts (rowid, titulo, texto) VALUES (new.id, new.titulo, new.texto);
END;
CREATE TRIGGER IF NOT EXISTS fragmentos_ad AFTER DELETE ON fragmentos BEGIN
  INSERT INTO fragmentos_fts (fragmentos_fts, rowid, titulo, texto) VALUES ('delete', old.id, old.titulo, old.texto);
END;
CREATE TRIGGER IF NOT EXISTS fragmentos_au AFTER UPDATE ON fragmentos BEGIN
  INSERT INTO fragmentos_fts (fragmentos_fts, rowid, titulo, texto) VALUES ('delete', old.id, old.titulo, old.texto);
  INSERT INTO fragmentos_fts (rowid, titulo, texto) VALUES (new.id, new.titulo, new.texto);
END;

-- Proyecto de demostración para la primera vez que se abre la app.
INSERT OR IGNORE INTO proyectos (id, nombre, descripcion, creado_en, creado_por)
VALUES ('p-demo', 'Proyecto de demostración', 'Proyecto de ejemplo para probar la subida de planos y normas.', '2026-12-19T00:00:00.000Z', 'u-nicolas');
