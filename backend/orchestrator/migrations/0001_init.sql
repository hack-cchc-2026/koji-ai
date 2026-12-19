-- Migración inicial de D1. Agrega las tablas de la app en migraciones nuevas (0002_*.sql, ...).
CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
