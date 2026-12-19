-- Granja de agentes (Worker koji-ai-agentes). El detalle en vivo de cada revisión (conversación,
-- observaciones) vive en su Durable Object; aquí queda el índice para listarlas.

-- Contexto .md de cada especialista por proyecto (generado desde las normas o editado a mano).
CREATE TABLE IF NOT EXISTS contextos_agente (
  proyecto_id TEXT NOT NULL REFERENCES proyectos(id),
  rol TEXT NOT NULL CHECK (rol IN ('electrico', 'sanitario', 'gas', 'arquitecto')),
  markdown TEXT NOT NULL,
  fuentes TEXT NOT NULL DEFAULT '[]', -- JSON: nombres de las normas usadas
  actualizado_por TEXT,
  actualizado_en TEXT NOT NULL,
  PRIMARY KEY (proyecto_id, rol)
);

CREATE TABLE IF NOT EXISTS revisiones (
  id TEXT PRIMARY KEY,
  proyecto_id TEXT NOT NULL REFERENCES proyectos(id),
  version_id TEXT NOT NULL REFERENCES versiones(id),
  plano TEXT NOT NULL DEFAULT '',
  estado TEXT NOT NULL CHECK (estado IN ('preparando', 'en_curso', 'consolidando', 'terminada', 'vencida', 'detenida', 'error')),
  creado_por TEXT,
  creado_en TEXT NOT NULL,
  terminado_en TEXT,
  n_observaciones INTEGER NOT NULL DEFAULT 0,
  tokens INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS revisiones_proyecto ON revisiones (proyecto_id, creado_en);
