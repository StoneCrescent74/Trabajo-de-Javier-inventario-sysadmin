ALTER TABLE activos ADD UNIQUE (organizacion_id,id),
  ADD COLUMN mantenimiento_automatico boolean NOT NULL DEFAULT false,
  ADD COLUMN garantia_sin_caducidad boolean NOT NULL DEFAULT false,
  ADD COLUMN adquisicion_estimada numeric(12,2) CHECK (adquisicion_estimada >= 0),
  ADD COLUMN adquisicion_real numeric(12,2) CHECK (adquisicion_real >= 0),
  ADD CHECK (NOT garantia_sin_caducidad OR fin_garantia IS NULL);

CREATE TABLE intervenciones (
  id serial PRIMARY KEY,
  organizacion_id integer NOT NULL,
  activo_id integer NOT NULL,
  tecnico_id integer,
  titulo text NOT NULL CHECK (char_length(titulo) BETWEEN 1 AND 160),
  descripcion text NOT NULL DEFAULT '',
  estado text NOT NULL CHECK (estado IN ('Pendiente','En curso','En espera','Resuelta','Cancelada')),
  prioridad text NOT NULL CHECK (prioridad IN ('Baja','Media','Alta','Urgente')),
  clase text NOT NULL CHECK (clase IN ('Avería','Preventiva','Mejora')),
  fuera_servicio boolean NOT NULL,
  fecha date NOT NULL,
  coste_estimado numeric(12,2) CHECK (coste_estimado >= 0),
  coste_real numeric(12,2) CHECK (coste_real >= 0),
  FOREIGN KEY (organizacion_id,activo_id) REFERENCES activos(organizacion_id,id),
  FOREIGN KEY (organizacion_id,tecnico_id) REFERENCES miembros(organizacion_id,usuario_id)
);
CREATE INDEX intervenciones_org_activo ON intervenciones(organizacion_id,activo_id);

CREATE TABLE licencias (
  id serial PRIMARY KEY,
  organizacion_id integer NOT NULL REFERENCES organizaciones(id),
  nombre text NOT NULL CHECK (char_length(nombre) BETWEEN 1 AND 160),
  tipo text NOT NULL CHECK (tipo IN ('Perpetua','Suscripción','Otra')),
  plazas integer CHECK (plazas >= 0),
  responsable_id integer,
  vencimiento date,
  sin_caducidad boolean NOT NULL,
  periodicidad text NOT NULL CHECK (periodicidad IN ('Único','Mensual','Anual')),
  coste_estimado numeric(12,2) CHECK (coste_estimado >= 0),
  coste_real numeric(12,2) CHECK (coste_real >= 0),
  UNIQUE (organizacion_id,id),
  FOREIGN KEY (organizacion_id,responsable_id) REFERENCES miembros(organizacion_id,usuario_id),
  CHECK (NOT sin_caducidad OR vencimiento IS NULL),
  CHECK (tipo <> 'Perpetua' OR (sin_caducidad AND periodicidad='Único'))
);
CREATE TABLE asignaciones_licencia (
  id serial PRIMARY KEY,
  organizacion_id integer NOT NULL,
  licencia_id integer NOT NULL,
  activo_id integer NOT NULL,
  asignada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
  liberada_en timestamptz,
  FOREIGN KEY (organizacion_id,licencia_id) REFERENCES licencias(organizacion_id,id),
  FOREIGN KEY (organizacion_id,activo_id) REFERENCES activos(organizacion_id,id)
);
CREATE UNIQUE INDEX asignacion_licencia_activa ON asignaciones_licencia(licencia_id,activo_id)
  WHERE liberada_en IS NULL;

CREATE TABLE certificados (
  id serial PRIMARY KEY,
  organizacion_id integer NOT NULL REFERENCES organizaciones(id),
  nombre text NOT NULL CHECK (char_length(nombre) BETWEEN 1 AND 160),
  servicio text,
  dominio text,
  activo_id integer,
  vencimiento date,
  CHECK (servicio IS NOT NULL OR dominio IS NOT NULL OR activo_id IS NOT NULL),
  FOREIGN KEY (organizacion_id,activo_id) REFERENCES activos(organizacion_id,id)
);
CREATE INDEX certificados_organizacion ON certificados(organizacion_id);

CREATE TABLE historial_operaciones (
  id bigserial PRIMARY KEY,
  organizacion_id integer NOT NULL REFERENCES organizaciones(id),
  autor_id integer REFERENCES usuarios(id),
  fecha timestamptz NOT NULL DEFAULT clock_timestamp(),
  entidad text NOT NULL,
  entidad_id integer NOT NULL,
  accion text NOT NULL,
  antes jsonb,
  despues jsonb NOT NULL
);
CREATE INDEX historial_operaciones_entidad ON historial_operaciones(organizacion_id,entidad,entidad_id,id DESC);

CREATE FUNCTION registrar_operacion() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE accion_evento text;
BEGIN
  IF TG_OP='UPDATE' AND OLD IS NOT DISTINCT FROM NEW THEN RETURN NEW; END IF;
  accion_evento := CASE WHEN TG_OP='INSERT' THEN 'alta' ELSE 'edición' END;
  IF TG_TABLE_NAME='asignaciones_licencia' THEN
    accion_evento := CASE WHEN TG_OP='INSERT' THEN 'asignación' ELSE 'liberación' END;
  ELSIF current_setting('app.renovacion',true)='sí' THEN
    accion_evento := 'renovación';
  END IF;
  INSERT INTO historial_operaciones(organizacion_id,autor_id,entidad,entidad_id,accion,antes,despues)
    VALUES (NEW.organizacion_id,nullif(current_setting('app.actor_id',true),'')::integer,
      TG_TABLE_NAME,NEW.id,accion_evento,to_jsonb(OLD),to_jsonb(NEW));
  RETURN NEW;
END $$;
CREATE TRIGGER auditar_intervencion AFTER INSERT OR UPDATE ON intervenciones FOR EACH ROW EXECUTE FUNCTION registrar_operacion();
CREATE TRIGGER auditar_licencia AFTER INSERT OR UPDATE ON licencias FOR EACH ROW EXECUTE FUNCTION registrar_operacion();
CREATE TRIGGER auditar_asignacion AFTER INSERT OR UPDATE ON asignaciones_licencia FOR EACH ROW EXECUTE FUNCTION registrar_operacion();
CREATE TRIGGER auditar_certificado AFTER INSERT OR UPDATE ON certificados FOR EACH ROW EXECUTE FUNCTION registrar_operacion();

CREATE FUNCTION comprobar_plazas_licencia() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE limite integer; asignadas integer;
BEGIN
  IF NEW.liberada_en IS NOT NULL THEN RETURN NEW; END IF;
  SELECT plazas INTO limite FROM licencias WHERE organizacion_id=NEW.organizacion_id AND id=NEW.licencia_id FOR UPDATE;
  SELECT count(*) INTO asignadas FROM asignaciones_licencia
    WHERE licencia_id=NEW.licencia_id AND liberada_en IS NULL AND id<>NEW.id;
  IF limite IS NOT NULL AND asignadas>=limite THEN
    RAISE EXCEPTION 'No quedan plazas de licencia' USING ERRCODE='23514',CONSTRAINT='plazas_licencia';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER comprobar_asignacion BEFORE INSERT OR UPDATE ON asignaciones_licencia
FOR EACH ROW EXECUTE FUNCTION comprobar_plazas_licencia();

CREATE FUNCTION comprobar_limite_licencia() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.plazas IS NOT NULL AND NEW.plazas < (
    SELECT count(*) FROM asignaciones_licencia WHERE licencia_id=NEW.id AND liberada_en IS NULL
  ) THEN RAISE EXCEPTION 'El límite es inferior a las plazas asignadas' USING ERRCODE='23514',CONSTRAINT='plazas_licencia'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER comprobar_limite BEFORE UPDATE OF plazas ON licencias
FOR EACH ROW EXECUTE FUNCTION comprobar_limite_licencia();

CREATE FUNCTION sincronizar_mantenimiento() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM intervenciones WHERE organizacion_id=NEW.organizacion_id AND activo_id=NEW.activo_id
      AND fuera_servicio AND estado IN ('Pendiente','En curso','En espera')) THEN
    UPDATE activos SET estado='En mantenimiento', mantenimiento_automatico=true
      WHERE organizacion_id=NEW.organizacion_id AND id=NEW.activo_id AND estado='Activo';
  ELSE
    UPDATE activos SET estado='Activo', mantenimiento_automatico=false
      WHERE organizacion_id=NEW.organizacion_id AND id=NEW.activo_id AND estado='En mantenimiento' AND mantenimiento_automatico;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sincronizar_estado AFTER INSERT OR UPDATE ON intervenciones
FOR EACH ROW EXECUTE FUNCTION sincronizar_mantenimiento();

CREATE FUNCTION proteger_estado_mantenimiento() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.estado='Baja' THEN NEW.mantenimiento_automatico := false; END IF;
  IF NEW.estado='Activo' AND OLD.estado IS DISTINCT FROM NEW.estado AND EXISTS (
    SELECT 1 FROM intervenciones WHERE organizacion_id=NEW.organizacion_id AND activo_id=NEW.id
      AND fuera_servicio AND estado IN ('Pendiente','En curso','En espera')
  ) THEN
    RAISE EXCEPTION 'Hay intervenciones que requieren mantener el equipo fuera de servicio'
      USING ERRCODE='23514',CONSTRAINT='estado_mantenimiento';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER conservar_estado_mantenimiento BEFORE UPDATE ON activos
FOR EACH ROW EXECUTE FUNCTION proteger_estado_mantenimiento();

CREATE FUNCTION registrar_garantia() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.fin_garantia,OLD.garantia_sin_caducidad) IS DISTINCT FROM
     (NEW.fin_garantia,NEW.garantia_sin_caducidad) OR current_setting('app.renovacion',true)='sí' THEN
    INSERT INTO historial_operaciones(organizacion_id,autor_id,entidad,entidad_id,accion,antes,despues)
    VALUES (NEW.organizacion_id,nullif(current_setting('app.actor_id',true),'')::integer,'garantias',NEW.id,
      CASE WHEN current_setting('app.renovacion',true)='sí' THEN 'renovación' ELSE 'edición' END,
      jsonb_build_object('vencimiento',OLD.fin_garantia,'sin_caducidad',OLD.garantia_sin_caducidad),
      jsonb_build_object('vencimiento',NEW.fin_garantia,'sin_caducidad',NEW.garantia_sin_caducidad));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER auditar_garantia AFTER UPDATE OF fin_garantia,garantia_sin_caducidad ON activos
FOR EACH ROW EXECUTE FUNCTION registrar_garantia();
