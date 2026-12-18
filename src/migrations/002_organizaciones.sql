CREATE TABLE organizaciones (
  id serial PRIMARY KEY,
  nombre text NOT NULL CHECK (char_length(nombre) BETWEEN 1 AND 120),
  creado_en timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE miembros (
  organizacion_id integer NOT NULL REFERENCES organizaciones(id),
  usuario_id integer NOT NULL UNIQUE REFERENCES usuarios(id),
  rol text NOT NULL CHECK (rol IN ('Administrador','Tecnico','Lector')),
  PRIMARY KEY (organizacion_id, usuario_id)
);
-- Una organización independiente por cuenta anterior conserva la propiedad.
INSERT INTO organizaciones(id, nombre)
SELECT id, 'Organización ' || id FROM usuarios;
SELECT setval(pg_get_serial_sequence('organizaciones','id'),
  COALESCE((SELECT max(id) FROM organizaciones), 1),
  EXISTS(SELECT 1 FROM organizaciones));
INSERT INTO miembros(organizacion_id, usuario_id, rol)
SELECT id, id, 'Administrador' FROM usuarios;

ALTER TABLE activos ADD COLUMN organizacion_id integer REFERENCES organizaciones(id);
ALTER TABLE activos DISABLE TRIGGER USER;
UPDATE activos a SET organizacion_id = m.organizacion_id
FROM miembros m WHERE m.usuario_id = a.usuario_id;
ALTER TABLE activos ENABLE TRIGGER USER;
ALTER TABLE activos
  ALTER COLUMN organizacion_id SET NOT NULL,
  ADD COLUMN responsable text,
  ADD COLUMN entorno text CHECK (entorno IN ('Producción','Pruebas','Desarrollo')),
  ADD COLUMN etiquetas text,
  ADD COLUMN proveedor text,
  ADD COLUMN fecha_compra date,
  ADD COLUMN fin_garantia date,
  ADD COLUMN notas text,
  ADD COLUMN version integer NOT NULL DEFAULT 1,
  ADD CONSTRAINT fechas_coherentes CHECK (fin_garantia IS NULL OR fecha_compra IS NULL OR fin_garantia >= fecha_compra);
CREATE INDEX activos_organizacion ON activos(organizacion_id);
ALTER TABLE historial
  ADD COLUMN autor_id integer REFERENCES usuarios(id),
  ADD COLUMN accion text;
-- El autor de eventos anteriores es desconocido.
UPDATE historial SET accion = CASE WHEN antes IS NULL THEN 'alta' ELSE 'cambio' END;
ALTER TABLE historial ALTER COLUMN accion SET NOT NULL;

CREATE OR REPLACE FUNCTION fechar_edicion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(OLD) - ARRAY['verificado_en','version','modificado_en'])
     IS DISTINCT FROM (to_jsonb(NEW) - ARRAY['verificado_en','version','modificado_en']) THEN
    NEW.modificado_en := clock_timestamp();
    NEW.verificado_en := NULL;
  END IF;
  IF to_jsonb(OLD) IS DISTINCT FROM to_jsonb(NEW) THEN
    NEW.version := OLD.version + 1;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION registrar_cambio() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor integer; accion_evento text;
BEGIN
  actor := nullif(current_setting('app.actor_id', true), '')::integer;
  IF TG_OP = 'INSERT' THEN
    accion_evento := 'alta';
  ELSIF OLD IS NOT DISTINCT FROM NEW THEN
    RETURN NEW;
  ELSIF OLD.archivado IS DISTINCT FROM NEW.archivado THEN
    accion_evento := CASE WHEN NEW.archivado THEN 'archivo' ELSE 'restauracion' END;
  ELSIF OLD.verificado_en IS DISTINCT FROM NEW.verificado_en AND
        (to_jsonb(OLD) - ARRAY['verificado_en','version']) IS NOT DISTINCT FROM
        (to_jsonb(NEW) - ARRAY['verificado_en','version']) THEN
    accion_evento := 'verificacion';
  ELSE
    accion_evento := 'cambio';
  END IF;
  INSERT INTO historial(activo_id, antes, despues, autor_id, accion)
  VALUES (NEW.id, to_jsonb(OLD), to_jsonb(NEW), actor, accion_evento);
  RETURN NEW;
END $$;
