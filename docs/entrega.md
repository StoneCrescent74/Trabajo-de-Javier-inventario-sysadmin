# Inventario SysAdmin · Guía de la entrega

[Acceder a la aplicación](https://inventario-sysadmin-asir.onrender.com/login) · [Rama publicada](https://github.com/StoneCrescent74/Trabajo-de-Javier-inventario-sysadmin/tree/main)

## Navegación

El menú alterna entre Equipos, Nueva ficha, Preparación y Archivo. Usa Atrás y Adelante para recuperar la vista previa. En Nueva ficha, pulsa un país, región o localidad para elegir otra opción sin borrar el texto. Al cambiar de país se limpian los dos campos dependientes.

La burbuja inferior derecha abre el asistente en cualquier vista. Pulsa una pregunta rápida o usa Abrir CSV. La X o Escape ocultan la conversación y Reiniciar descarta la conversación y el archivo.

## Recorrido de cinco minutos

1. Entrad con la cuenta de demostración facilitada en privado. Una cuenta nueva comienza vacía. Usad únicamente datos de prueba. Los cambios en la cuenta compartida son visibles para el siguiente visitante.
2. En **Equipos**, buscad PC-101-01 y abrid Ficha e Historial. Comprobad la ampliación de memoria. En PORT-DOC-01 se puede consultar el traslado. Limpiad los filtros.
3. En **Preparación**, seleccionad el aula 101, 16 GB, VirtualBox y 90 días. Descargad el informe. El programa se compara por nombre completo, sin distinguir mayúsculas. No se comparan versiones ni se comprueba la virtualización de la CPU.
4. En una cuenta de prueba propia, cread una ficha activa con 16 GB y una línea de software `VirtualBox | 7.1`. Podéis dejar la IP vacía. Si se repite una IP en el inventario visible de la cuenta se advierte sin bloquear el alta.
5. Tras comprobar la ficha, pulsad **Verificar**. Para una simulación usad exclusivamente datos ficticios. El resultado pasa de Faltan datos a Cumple. Cambiad la RAM a 8 GB. El informe muestra No cumple. Consultad el historial, archivad la ficha mediante Eliminar y recuperadla desde Archivo.

## Interpretar los resultados

- **Cumple** exige estado activo, verificación vigente y cumplimiento de todos los criterios solicitados.
- **No cumple** señala un incumplimiento conocido, aunque falten otros datos. Una lista no vacía de software sin el programa requerido se trata como incumplimiento de lo registrado.
- **Faltan datos** indica una revisión ausente o caducada, o un campo necesario desconocido, sin incumplimientos registrados.
- El informe abarca el destino elegido sin aplicar los filtros de la tabla. Poner 0 en RAM y dejar vacío el programa omite ambos requisitos. Las fechas se muestran según el navegador. Los indicadores y el filtro de revisión usan siempre 90 días.
- Una modificación efectiva, incluida una restauración, invalida la verificación. Verificar no modifica la fecha de edición. La confirmación es manual, sin prueba automática del estado físico. Los datos históricos desconocidos no se inventan.
- El CSV de equipos incluye todos los no archivados. El de preparación indica criterios y resultado por equipo. El asistente puede leer un CSV local sin modificar la base.

## Alta desde un equipo autorizado

En **Nueva ficha → Importar datos del equipo desde JSON**, descargad el archivo adecuado. Ejecutadlo en una carpeta privada con permisos de escritura. En Linux se necesita Bash y Python 3. En Windows se necesita PowerShell con los módulos de Windows de red y CIM. Respetad la política de ejecución del centro.

- Linux — `bash recolectar-linux.sh`
- Windows — `.\recolectar-windows.ps1`

Elegid el archivo generado `equipo-*.json`. El borrador anterior se sustituye. Revisad modelo, RAM redondeada, IP, tipo, discos y sistema operativo. Algunos datos pueden estar vacíos por permisos o por tener varias interfaces. Completad software y ubicación y pulsad Añadir equipo. La importación es un alta, sin actualización automática ni envío desde el script. Evitad duplicar una ficha existente. No compartáis archivos que contengan números de serie o IP reales.

## Copia y restauración en PostgreSQL

Antes de actualizar, usad un cliente PostgreSQL compatible y una conexión autorizada al servidor correcto. Configurad PGHOST, PGPORT, PGUSER y PGDATABASE, con credenciales en un gestor o .pgpass protegido. Usad un directorio privado ajeno al repositorio.

```bash
bash scripts/copia.sh /ruta/privada
bash scripts/restaurar.sh /ruta/privada/inventario-XXXXXXXX.dump ensayo_asir
```

Sustituid la ruta por la que imprime el primer comando. Conservad el fichero .sha256 junto al volcado en su ruta original. El segundo comando exige permisos de creación y un nombre nuevo con prefijo ensayo_. Se detiene si ya existe. Comprobad los recuentos, las fichas y los eventos antes de usar la copia. Las sesiones no se restauran. Proteged el volcado porque contiene las cuentas y sus hashes. Guardad una segunda copia cifrada fuera del equipo.

El servicio de Render usa una base independiente con conexión privada. Para un volcado completo allí hace falta ejecutar la copia desde una conexión autorizada a esa base. Los CSV y un respaldo de fichas de una cuenta no contienen todas las tablas. La base gratuita caduca a los 30 días. Consultad la fecha exacta en Render y mantened lista una instalación local antes de la defensa.

## Comprobaciones

Ejecutad `npm ci`, `npm run test:cliente`, `npm run test:servidor` y `npm run test:e2e` según el README. Las pruebas cubren la separación entre cuentas, la verificación, el informe, el archivo, la importación, las fórmulas CSV, el bloqueo de origen ajeno y el límite de intentos. El inventario sigue siendo individual. El registro es público y la demo no debe usarse con datos de producción.
