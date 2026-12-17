CREATE TABLE ubicaciones (
  id serial PRIMARY KEY,
  organizacion_id integer NOT NULL REFERENCES organizaciones(id),
  pais text NOT NULL DEFAULT '', region text NOT NULL DEFAULT '', localidad text NOT NULL DEFAULT '',
  edificio text NOT NULL DEFAULT '', planta text NOT NULL DEFAULT '', espacio text NOT NULL DEFAULT '',
  filas integer NOT NULL DEFAULT 0, columnas integer NOT NULL DEFAULT 0,
  primer_puesto integer NOT NULL DEFAULT 1 CHECK (primer_puesto BETWEEN 0 AND 9999),
  CHECK ((filas=0 AND columnas=0) OR (filas BETWEEN 1 AND 30 AND columnas BETWEEN 1 AND 30)),
  UNIQUE (organizacion_id,id),
  UNIQUE (organizacion_id,pais,region,localidad,edificio,planta,espacio)
);

ALTER TABLE activos
  ADD COLUMN ubicacion_id integer,
  ADD COLUMN puesto integer,
  ADD COLUMN anfitrion_id integer,
  ADD COLUMN codigo_inventario text,
  ADD COLUMN es_servidor boolean GENERATED ALWAYS AS (tipo='Servidor') STORED,
  ADD COLUMN requiere_servidor boolean GENERATED ALWAYS AS (true) STORED,
  ADD UNIQUE (organizacion_id,id,es_servidor),
  ADD FOREIGN KEY (organizacion_id,ubicacion_id) REFERENCES ubicaciones(organizacion_id,id),
  ADD FOREIGN KEY (organizacion_id,anfitrion_id,requiere_servidor)
    REFERENCES activos(organizacion_id,id,es_servidor),
  ADD CHECK (anfitrion_id IS NULL OR tipo='Máquina virtual'),
  ADD CHECK (puesto IS NULL OR (ubicacion_id IS NOT NULL AND puesto>0 AND tipo<>'Máquina virtual' AND NOT archivado)),
  ADD CONSTRAINT puesto_exclusivo UNIQUE (organizacion_id,ubicacion_id,puesto) DEFERRABLE;
CREATE UNIQUE INDEX activo_codigo_unico ON activos(organizacion_id,lower(codigo_inventario))
  WHERE codigo_inventario IS NOT NULL;

INSERT INTO ubicaciones(organizacion_id,pais,region,localidad,edificio,planta,espacio)
SELECT DISTINCT organizacion_id,coalesce(pais,''),coalesce(region,''),coalesce(localidad,''),
  coalesce(edificio,''),coalesce(planta,''),coalesce(espacio,'')
FROM activos WHERE coalesce(pais,'')||coalesce(region,'')||coalesce(localidad,'')||
  coalesce(edificio,'')||coalesce(planta,'')||coalesce(espacio,'') <> '';
ALTER TABLE activos DISABLE TRIGGER USER;
UPDATE activos a SET ubicacion_id=u.id FROM ubicaciones u
WHERE (a.organizacion_id,coalesce(a.pais,''),coalesce(a.region,''),coalesce(a.localidad,''),
       coalesce(a.edificio,''),coalesce(a.planta,''),coalesce(a.espacio,''))
    = (u.organizacion_id,u.pais,u.region,u.localidad,u.edificio,u.planta,u.espacio);
ALTER TABLE activos ENABLE TRIGGER USER;

CREATE FUNCTION sincronizar_ubicacion() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sala ubicaciones%ROWTYPE; desde_texto boolean;
BEGIN
  desde_texto := TG_OP='INSERT' AND NEW.ubicacion_id IS NULL;
  IF TG_OP='UPDATE' AND NEW.ubicacion_id IS NOT DISTINCT FROM OLD.ubicacion_id THEN
    desde_texto := (NEW.pais,NEW.region,NEW.localidad,NEW.edificio,NEW.planta,NEW.espacio)
      IS DISTINCT FROM (OLD.pais,OLD.region,OLD.localidad,OLD.edificio,OLD.planta,OLD.espacio);
  END IF;
  IF desde_texto THEN
    NEW.ubicacion_id := NULL;
    IF concat(NEW.pais,NEW.region,NEW.localidad,NEW.edificio,NEW.planta,NEW.espacio) <> '' THEN
      INSERT INTO ubicaciones(organizacion_id,pais,region,localidad,edificio,planta,espacio)
      VALUES (NEW.organizacion_id,coalesce(NEW.pais,''),coalesce(NEW.region,''),coalesce(NEW.localidad,''),
        coalesce(NEW.edificio,''),coalesce(NEW.planta,''),coalesce(NEW.espacio,''))
      ON CONFLICT (organizacion_id,pais,region,localidad,edificio,planta,espacio) DO NOTHING;
      SELECT id INTO NEW.ubicacion_id FROM ubicaciones
      WHERE (organizacion_id,pais,region,localidad,edificio,planta,espacio) =
        (NEW.organizacion_id,coalesce(NEW.pais,''),coalesce(NEW.region,''),coalesce(NEW.localidad,''),
         coalesce(NEW.edificio,''),coalesce(NEW.planta,''),coalesce(NEW.espacio,''));
    END IF;
  END IF;
  IF TG_OP='UPDATE' AND desde_texto AND OLD.ubicacion_id IS DISTINCT FROM NEW.ubicacion_id THEN
    NEW.puesto := NULL;
  END IF;
  IF NEW.archivado THEN NEW.puesto := NULL; END IF;
  IF NEW.ubicacion_id IS NOT NULL THEN
    SELECT * INTO sala FROM ubicaciones WHERE id=NEW.ubicacion_id AND organizacion_id=NEW.organizacion_id FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Ubicación no disponible' USING ERRCODE='23503'; END IF;
    IF NEW.puesto > sala.filas*sala.columnas THEN
      RAISE EXCEPTION 'Puesto fuera del plano' USING ERRCODE='23514';
    END IF;
  END IF;
  NEW.pais := nullif(sala.pais,''); NEW.region := nullif(sala.region,'');
  NEW.localidad := nullif(sala.localidad,''); NEW.edificio := nullif(sala.edificio,'');
  NEW.planta := nullif(sala.planta,''); NEW.espacio := nullif(sala.espacio,'');
  RETURN NEW;
END $$;
CREATE TRIGGER actualizar_ubicacion BEFORE INSERT OR UPDATE ON activos
FOR EACH ROW EXECUTE FUNCTION sincronizar_ubicacion();

CREATE FUNCTION validar_plano() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM activos WHERE organizacion_id=OLD.organizacion_id
    AND ubicacion_id=OLD.id AND puesto>NEW.filas*NEW.columnas) THEN
    RAISE EXCEPTION 'El nuevo plano elimina un puesto ocupado' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER comprobar_plano BEFORE UPDATE OF filas,columnas ON ubicaciones
FOR EACH ROW EXECUTE FUNCTION validar_plano();

ALTER TABLE historial ADD COLUMN traslado jsonb;

CREATE OR REPLACE FUNCTION fechar_edicion() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(OLD) - ARRAY['verificado_en','version','modificado_en','es_servidor','requiere_servidor'])
     IS DISTINCT FROM (to_jsonb(NEW) - ARRAY['verificado_en','version','modificado_en','es_servidor','requiere_servidor']) THEN
    NEW.modificado_en := clock_timestamp();
    NEW.verificado_en := NULL;
  END IF;
  IF (to_jsonb(OLD) - ARRAY['es_servidor','requiere_servidor']) IS DISTINCT FROM
     (to_jsonb(NEW) - ARRAY['es_servidor','requiere_servidor']) THEN
    NEW.version := OLD.version + 1;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION registrar_cambio() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor integer; accion_evento text; movimiento jsonb;
BEGIN
  actor := nullif(current_setting('app.actor_id', true), '')::integer;
  IF TG_OP = 'INSERT' THEN
    accion_evento := 'alta';
  ELSIF OLD IS NOT DISTINCT FROM NEW THEN
    RETURN NEW;
  ELSIF OLD.archivado IS DISTINCT FROM NEW.archivado THEN
    accion_evento := CASE WHEN NEW.archivado THEN 'archivo' ELSE 'restauracion' END;
  ELSIF (OLD.ubicacion_id,OLD.puesto) IS DISTINCT FROM (NEW.ubicacion_id,NEW.puesto) THEN
    accion_evento := 'traslado';
    movimiento := jsonb_build_object(
      'motivo',nullif(current_setting('app.motivo_traslado',true),''),
      'origen',jsonb_build_object('ubicacion_id',OLD.ubicacion_id,'puesto',OLD.puesto,
        'numero',(SELECT primer_puesto+OLD.puesto-1 FROM ubicaciones WHERE id=OLD.ubicacion_id),
        'lugar',concat_ws(' / ',OLD.pais,OLD.region,OLD.localidad,OLD.edificio,OLD.planta,OLD.espacio)),
      'destino',jsonb_build_object('ubicacion_id',NEW.ubicacion_id,'puesto',NEW.puesto,
        'numero',(SELECT primer_puesto+NEW.puesto-1 FROM ubicaciones WHERE id=NEW.ubicacion_id),
        'lugar',concat_ws(' / ',NEW.pais,NEW.region,NEW.localidad,NEW.edificio,NEW.planta,NEW.espacio)));
  ELSIF OLD.verificado_en IS DISTINCT FROM NEW.verificado_en AND
        (to_jsonb(OLD) - ARRAY['verificado_en','version']) IS NOT DISTINCT FROM
        (to_jsonb(NEW) - ARRAY['verificado_en','version']) THEN
    accion_evento := 'verificacion';
  ELSE
    accion_evento := 'cambio';
  END IF;
  INSERT INTO historial(activo_id, antes, despues, autor_id, accion, traslado)
  VALUES (NEW.id, to_jsonb(OLD), to_jsonb(NEW), actor, accion_evento, movimiento);
  RETURN NEW;
END $$;
