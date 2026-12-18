CREATE TABLE eventos_organizacion (
  id bigserial PRIMARY KEY,
  organizacion_id integer NOT NULL REFERENCES organizaciones(id),
  autor_id integer REFERENCES usuarios(id),
  accion text NOT NULL,
  detalle text NOT NULL,
  fecha timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX eventos_organizacion_fecha ON eventos_organizacion(organizacion_id, fecha DESC);
