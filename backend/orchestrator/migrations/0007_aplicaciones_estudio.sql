-- Criterios de un estudio que una persona aprobó para los agentes revisores de un proyecto. Es la
-- única vía por la que el conocimiento de la empresa llega al contexto de los agentes: el MCP no
-- puede escribirlo. Se aprueba en la web (/estudios/<id>), con la cuenta de la sesión. Solo se
-- agrega: cada aplicación queda como registro de auditoría. Fechas en ISO 8601 (UTC).
CREATE TABLE IF NOT EXISTS aplicaciones_estudio (
  id TEXT PRIMARY KEY,
  estudio_id TEXT NOT NULL REFERENCES estudios(id),
  proyecto_id TEXT NOT NULL REFERENCES proyectos(id),
  criterios TEXT NOT NULL,      -- JSON: [{clave, disciplina, enunciado, confianza, soporte_casos, proyectos}]
  roles TEXT NOT NULL,          -- JSON: [{rol, criterios}] contextos que se actualizaron
  aprobado_por TEXT NOT NULL,
  aprobado_en TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS aplicaciones_estudio_estudio ON aplicaciones_estudio (estudio_id, aprobado_en);
