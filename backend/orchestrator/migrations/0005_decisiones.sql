-- Registro de decisiones del coordinador de proyecto (MCP: registrar_decision y read_decisiones).
-- Solo se agregan filas: cambiar de opinión es una decisión nueva que `reemplaza` a la anterior.
-- Fechas en ISO 8601 (UTC). decidido_por es el correo de la cuenta del MCP (o "local" sin login).
CREATE TABLE IF NOT EXISTS decisiones (
  id TEXT PRIMARY KEY,
  proyecto_id TEXT NOT NULL REFERENCES proyectos(id),
  documento_id TEXT REFERENCES documentos(id),      -- plano donde está el choque (opcional)
  version INTEGER,                                   -- número de versión del plano revisada
  asunto TEXT NOT NULL,                              -- el choque o tema, en palabras
  handles TEXT NOT NULL DEFAULT '[]',                -- JSON: handles del DWG involucrados
  disciplinas TEXT NOT NULL DEFAULT '[]',            -- JSON: disciplinas involucradas
  propuestas TEXT NOT NULL DEFAULT '[]',             -- JSON: [{disciplina, propuesta}] consideradas
  decision TEXT NOT NULL,                            -- lo que queda
  cede TEXT,                                         -- disciplina que modifica su diseño
  motivo TEXT NOT NULL,                              -- por qué, y por qué no las otras
  restriccion TEXT,                                  -- regla que queda para el resto del proyecto
  reemplaza TEXT REFERENCES decisiones(id),
  decidido_por TEXT NOT NULL,
  decidido_en TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS decisiones_proyecto ON decisiones (proyecto_id, decidido_en);
