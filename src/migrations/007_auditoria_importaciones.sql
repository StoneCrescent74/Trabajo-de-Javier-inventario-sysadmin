CREATE OR REPLACE FUNCTION registrar_cambio() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor integer; accion_evento text; movimiento jsonb;
BEGIN
  actor := nullif(current_setting('app.actor_id', true), '')::integer;
  IF TG_OP = 'INSERT' THEN
    accion_evento := CASE WHEN current_setting('app.origen_importacion',true)='json' THEN 'alta_importacion_json' ELSE 'alta' END;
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
  ELSIF current_setting('app.origen_importacion',true)='json' THEN
    accion_evento := 'importacion_json';
  ELSE
    accion_evento := 'cambio';
  END IF;
  INSERT INTO historial(activo_id, antes, despues, autor_id, accion, traslado)
  VALUES (NEW.id, to_jsonb(OLD), to_jsonb(NEW), actor, accion_evento, movimiento);
  RETURN NEW;
END $$;
