-- Cuentas de Koji (login con Google). Las escribe koji-ai-web (frontend/web/src/auth) y las lee
-- koji-ai-files para mostrar el nombre de quien subió cada versión (subido_por = correo).
-- Una cuenta nueva entra como `miembro` y deshabilitada: un admin la habilita en /admin.
CREATE TABLE IF NOT EXISTS usuarios (
  correo TEXT PRIMARY KEY,
  nombre TEXT,
  rol TEXT NOT NULL DEFAULT 'miembro' CHECK (rol IN ('miembro', 'admin')),
  habilitado INTEGER NOT NULL DEFAULT 0 CHECK (habilitado IN (0, 1)),
  creado_en TEXT NOT NULL,
  ultimo_ingreso TEXT
);
