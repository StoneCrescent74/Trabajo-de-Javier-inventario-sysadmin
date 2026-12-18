ALTER TABLE activos
  ADD COLUMN almacenamiento_total_gb integer CHECK (almacenamiento_total_gb >= 0),
  ADD COLUMN almacenamiento_libre_gb integer CHECK (almacenamiento_libre_gb >= 0),
  ADD COLUMN almacenamiento_tipo text CHECK (almacenamiento_tipo IN ('HDD','SSD SATA','SSD NVMe','Otro')),
  ADD COLUMN virtualizacion text CHECK (virtualizacion IN ('compatible','habilitada','deshabilitada','desconocida')),
  ADD CONSTRAINT espacio_libre_coherente CHECK (almacenamiento_libre_gb <= almacenamiento_total_gb);

CREATE TABLE perfiles_preparacion (
  id serial PRIMARY KEY,
  organizacion_id integer NOT NULL REFERENCES organizaciones(id),
  nombre text NOT NULL CHECK (char_length(nombre) BETWEEN 1 AND 100),
  requisitos jsonb NOT NULL,
  UNIQUE (organizacion_id,nombre)
);
