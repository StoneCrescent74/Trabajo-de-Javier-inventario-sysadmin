CREATE TABLE IF NOT EXISTS usuarios (
  id serial PRIMARY KEY, email text NOT NULL UNIQUE, password_hash text NOT NULL
);
CREATE TABLE IF NOT EXISTS "session" (
  sid varchar NOT NULL COLLATE "default", sess json NOT NULL,
  expire timestamp(6) NOT NULL, CONSTRAINT session_pkey PRIMARY KEY (sid)
);
CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session"(expire);
CREATE TABLE IF NOT EXISTS activos (
  id serial PRIMARY KEY,
  usuario_id integer NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  nombre text NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('Servidor','Máquina virtual')),
  direccion_ip inet NOT NULL,
  sistema_operativo text NOT NULL,
  estado text NOT NULL CHECK (estado IN ('Activo','En mantenimiento','Baja'))
);
CREATE INDEX IF NOT EXISTS idx_activos_usuario_id ON activos(usuario_id);
ALTER TABLE activos DROP CONSTRAINT IF EXISTS activos_tipo_check;
ALTER TABLE activos ADD CONSTRAINT activos_tipo_check
  CHECK (tipo IN ('Servidor','Máquina virtual','PC','Portátil')),
  ALTER COLUMN direccion_ip DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS creado_en timestamptz,
  ADD COLUMN IF NOT EXISTS modificado_en timestamptz,
  ADD COLUMN IF NOT EXISTS verificado_en timestamptz,
  ADD COLUMN IF NOT EXISTS marca text,
  ADD COLUMN IF NOT EXISTS modelo text,
  ADD COLUMN IF NOT EXISTS serie text,
  ADD COLUMN IF NOT EXISTS procesador text,
  ADD COLUMN IF NOT EXISTS ram_gb integer CHECK (ram_gb > 0),
  ADD COLUMN IF NOT EXISTS gpu text,
  ADD COLUMN IF NOT EXISTS almacenamiento text,
  ADD COLUMN IF NOT EXISTS software text,
  ADD COLUMN IF NOT EXISTS pais text,
  ADD COLUMN IF NOT EXISTS region text,
  ADD COLUMN IF NOT EXISTS localidad text,
  ADD COLUMN IF NOT EXISTS edificio text,
  ADD COLUMN IF NOT EXISTS planta text,
  ADD COLUMN IF NOT EXISTS espacio text,
  ADD COLUMN IF NOT EXISTS archivado boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS historial (
  id bigserial PRIMARY KEY,
  activo_id integer NOT NULL REFERENCES activos(id),
  fecha timestamptz NOT NULL DEFAULT clock_timestamp(),
  antes jsonb,
  despues jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS historial_equipo ON historial(activo_id, id);

CREATE OR REPLACE FUNCTION registrar_cambio() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' OR OLD IS DISTINCT FROM NEW THEN
    INSERT INTO historial(activo_id, antes, despues)
    VALUES (NEW.id, to_jsonb(OLD), to_jsonb(NEW));
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS auditar ON activos;
CREATE TRIGGER auditar AFTER INSERT OR UPDATE ON activos
FOR EACH ROW EXECUTE FUNCTION registrar_cambio();

ALTER TABLE activos ALTER COLUMN creado_en SET DEFAULT now(),
  ALTER COLUMN modificado_en SET DEFAULT now();

CREATE OR REPLACE FUNCTION fechar_edicion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(OLD) - 'verificado_en') IS DISTINCT FROM (to_jsonb(NEW) - 'verificado_en') THEN
    NEW.modificado_en := clock_timestamp();
    NEW.verificado_en := NULL;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fechar ON activos;
CREATE TRIGGER fechar BEFORE UPDATE ON activos
FOR EACH ROW EXECUTE FUNCTION fechar_edicion();
