# Estado del proyecto Inventario SysAdmin

## Objetivo general

Aplicación académica de administración de sistemas para inventariar activos informáticos, consultar hardware y software, identificar su ubicación y responsable, conservar su identidad y trazabilidad, y evaluar la preparación de aulas.

## Requisitos obligatorios

- Desarrollo con IA y registro verificable del proceso.
- PostgreSQL, registro, inicio y cierre de sesión y protección de recursos.
- Pruebas unitarias de cliente y servidor y E2E con Playwright.
- Documentación Markdown, repositorio GitHub accesible y `.env.example` sin secretos.
- Exportación de informes técnicos CSV y despliegue público conectado a PostgreSQL cuando se autorice.
- Código comprensible y defendible por el equipo de ASIR.

La autorización del profesor para cuatro integrantes sigue pendiente de confirmación.

## Arquitectura y tecnologías

Node.js, Express, HTML, CSS y JavaScript sin framework de interfaz. PostgreSQL mediante `pg`, bcrypt, express-session y connect-pg-simple. Vitest, Playwright, csv-stringify y Papa Parse. Se conservan los recolectores de Windows y Linux.

La aplicación sigue siendo un único servidor. La identidad de la organización y el rol se obtienen de PostgreSQL a partir del usuario autenticado. Cada usuario pertenece a una organización. Las escrituras se serializan por organización y vuelven a comprobar el permiso dentro de la transacción.

## Base de datos

- `usuarios` y `session` conservan cuentas y sesiones.
- `organizaciones` y `miembros` relacionan usuarios con organizaciones y roles.
- `activos` conserva su ID y su `usuario_id` histórico y añade `organizacion_id`, versión, responsable, entorno, etiquetas, proveedor, fechas y notas.
- `historial` conserva las instantáneas y añade autor y acción. Los eventos antiguos sin autor conocido permanecen sin autor.
- `eventos_organizacion` registra altas de miembros, cambios de rol y configuración.
- `migraciones` guarda el nombre y la suma SHA-256 de cada migración aplicada.

Las migraciones ordenadas de `src/migrations` se ejecutan mediante `npm run db:init` en una transacción con bloqueo. La migración 002 crea una organización por cuenta anterior y conserva sus activos. El disparador se suspende durante la asignación para evitar alterar las verificaciones y generar eventos artificiales.

Antes de migrar una instalación real, detener la aplicación, obtener y comprobar una copia de seguridad con `scripts/copia.sh`, ensayar la restauración en una base nueva y verificar el destino de conexión. No se ha migrado ninguna base real en esta fase.

## Funcionalidades implementadas

- Registro público que crea una organización propia con un administrador. El administrador puede crear cuentas nuevas en su organización, cambiar roles y modificar su nombre.
- Administrador con gestión, archivo, restauración y auditoría de la organización. Se impide degradar al último administrador.
- Técnico con consulta, alta, edición, traslado mediante edición, verificación, cambio de estado, importación de borradores y exportación. No puede archivar ni restaurar.
- Lector con consulta y exportación. El servidor responde 403 a operaciones sin permiso y la interfaz oculta acciones no autorizadas.
- Validación de fechas, entorno y campos nuevos. Se rechazan nombres, series e IP duplicados entre activos no archivados de la misma organización. Los duplicados históricos se conservan; la comprobación se realiza en la aplicación bajo bloqueo de organización.
- Edición mediante versión de ficha y respuesta 409 ante una versión antigua. El estado operativo se mantiene separado de la fecha de verificación.
- Auditoría paginada de la organización y registro de autor en cambios de activos. Se conservan filtros, preparación de aulas, historial, importación y exportación CSV.
- Se exige secreto de sesión de al menos 32 caracteres y se rechazan marcadores conocidos. Las pruebas solo admiten PostgreSQL local sin parámetros de conexión y un entorno no productivo.
- Se conservan cookies HttpOnly, SameSite y Secure en producción, comprobación de origen, límites de acceso, consultas parametrizadas y protección CSV.

## Archivos relevantes

- `src/migrations/`, `src/db-init.js` — esquema y migraciones.
- `src/server.js`, `src/organization.js`, `src/security.js` — API, permisos y transacciones.
- `src/management-validation.js`, `src/asset-validation.js` — validación.
- `src/test-db-init.js`, `playwright.config.js` — aislamiento de pruebas.
- `src/views/inventario.html`, `public/inventario.js`, `public/panel.js`, `public/administracion.js` — interfaz.
- `tests/unit/`, `tests/integration/fase1.test.js`, `tests/e2e/` — pruebas.

## Pruebas reales de la fase 1

El 17 de diciembre de 2026 se ejecutó `npm ci` correctamente con el archivo de bloqueo. Se utilizó Vitest 3.2.4 y una instancia PostgreSQL 19.0 temporal limitada a loopback. La configuración del proyecto utiliza PostgreSQL 16, cuya validación específica queda pendiente.

| Prueba | Resultado |
| --- | --- |
| `npm run test:cliente` | 8/8 aprobadas |
| `npm run test:servidor` | 10/10 aprobadas |
| `npm run test:integracion` | 1/1 aprobada |
| `npm run test:e2e` con Chrome local | 20/20 aprobadas |

La integración crea bases nuevas aisladas, prueba instalación vacía y esquema anterior con datos, reaplica migraciones y comprueba conservación de identidad, historial y verificación. Comprueba los tres roles, aislamiento entre organizaciones, duplicados, fechas, autor y conflicto de versión. Las bases creadas por la prueba se conservan. Se requiere un PostgreSQL local con permiso para crear bases.

Playwright necesitó mover al final la prueba que agota el límite de acceso. La ejecución final completa aprobó las 20 pruebas. Para usar un Chrome instalado se admite `PLAYWRIGHT_CHROME_PATH`. La prueba temporal no usa datos del proyecto ni servicios de pago.

## Fases

- Fase 0 — auditoría inicial completada con limitaciones de entorno.
- Fase 1 — organizaciones, permisos, modelo y seguridad implementada y probada localmente.
- Fase 2 — ubicaciones, puestos, traslados e historial implementados y probados localmente.
- Fase 3 — comparación de aulas, perfiles y CSV implementados y probados localmente.
- Fase 4 — mantenimiento, licencias, certificados, garantías y costes implementados y probados localmente.
- Fase 5 — importación JSON selectiva y exportaciones CSV implementadas y probadas localmente.
- Fase 6 — panel operativo y experiencia de usuario implementados y probados localmente.
- Fase 7 — importación masiva, etiquetas, estimaciones, CI, formatos adicionales y renovación.
- Fases posteriores — pendientes de autorización y ejecución. Incluyen auditoría, documentación, despliegue autorizado y evaluación.

## Errores conocidos y límites

- No se ha verificado el despliegue ni la instancia de Render. La configuración existente declara PostgreSQL gratuito y despliegue automático desde main. No ejecutar el Blueprint ni publicar en main sin autorización.
- La auditoría anterior y las fechas de creación originales pueden carecer de autor o fecha. No se inventan.
- La unicidad de activos se controla en la API con bloqueo, sin índice único que pudiera impedir conservar duplicados históricos. Las escrituras SQL externas deben respetar esa política.
- El control de concurrencia cubre la edición de fichas. La verificación sigue siendo manual.
- La documentación histórica de entrega describe el modelo anterior. Se revisará en la fase de documentación.
- La prueba de migración se realizó con datos sintéticos, PostgreSQL 19 y una copia del esquema anterior. La Fase 2 repitió las comprobaciones en PostgreSQL 16.16. Sigue pendiente el ensayo sobre una copia autorizada del entorno real antes de cualquier despliegue.

## Restricciones permanentes

No activar PostgreSQL gratuito de Render, publicar en main, desplegar sin autorización, eliminar datos existentes, contratar servicios de pago ni avanzar fases sin petición. Mantener compatibilidad con Windows y Linux, las protecciones existentes y el alcance académico.

## Fase 2 — ubicaciones, puestos y traslados

- `ubicaciones` identifica cada destino dentro de la organización y conserva por separado los seis componentes de su dirección. La migración 004 reutiliza exactamente las combinaciones antiguas, preserva activos e historial y deja sin plano las ubicaciones migradas. No se asignan puestos retrospectivamente.
- Cada plano permite filas y columnas y numeración consecutiva desde el primer número configurado. Los puestos se cuentan libres u ocupados y se muestran los equipos físicos sin puesto y los activos sin ubicación. Un identificador compuesto evita asignaciones fuera de la organización. PostgreSQL impide duplicar un puesto o reducir el plano dejando un puesto fuera.
- Las máquinas virtuales pueden tener ubicación lógica y vincularse a un servidor físico de la misma organización. Solo los equipos físicos ocupan puestos. El número visible puede cambiar si se renumera el plano. El historial conserva el número anterior y nuevo mostrado al efectuar el traslado.
- Administradores configuran ubicaciones. Administradores y técnicos trasladan equipos. El lote pasa primero por una previsualización, que ejecuta las mismas validaciones y revierte los cambios, y se valida de nuevo al confirmar. Se permiten intercambios válidos dentro del mismo lote. Las versiones evitan confirmar fichas obsoletas.
- El historial registra autor, origen, destino, puestos y motivo. Se conserva el acceso por ficha y se mantiene el flujo de ubicación textual para clientes anteriores. Archivar libera el puesto.
- El inventario separa visualmente estado operativo y verificación. Filtra por RAM mínima, almacenamiento, serie, código de inventario, sistema operativo, software y verificación. El almacenamiento se busca como texto porque el esquema anterior no distingue discos ni capacidades normalizadas.
- Archivos principales de Fase 2: `src/migrations/004_ubicaciones.sql`, `src/locations.js`, `public/ubicaciones.js`, `public/asset-filters.js` y `src/views/inventario.html`.

### Verificación de la Fase 2

Node.js con dependencias del archivo de bloqueo. PostgreSQL 16.16 temporal en loopback y Chrome local para Playwright. La integración usa bases sintéticas y comprueba migración desde el esquema anterior, conservación de identidad y verificación, edición de salas, traslado, liberación del origen, concurrencia, integridad de lotes, permisos, separación de organizaciones e historial.

| Prueba | Resultado |
| --- | --- |
| `npm run test:cliente` | 9/9 aprobadas |
| `npm run test:servidor` | 10/10 aprobadas |
| `npm run test:integracion` | 1/1 aprobada |
| `npm run test:e2e -- --workers=1` | 21/21 aprobadas |

### Commits de implementación y pruebas

- `9473d3e` — Modelo y migración de ubicaciones.
- `acb809c` — API de planos y traslados.
- `7495411` — Interfaz, disponibilidad y filtros.
- `b891762` — Pruebas de migración, concurrencia y navegador.
- `1086c15` — Inicialización estable del asistente durante la regresión.

Los cinco commits de la Fase 1 se conservan como antecesores de `fase-2-ubicaciones`.

## Fase 3 — comparador de aulas

- En **Preparación → Comparar aulas**, el informe cruza los puestos estructurados y los requisitos registrados. Cuenta una vez cada puesto físico ocupado por un equipo activo, compatible y verificado. Excluye del recuento máquinas virtuales, puestos vacíos, equipos sin puesto, equipos inactivos y archivados. Sin plano, la capacidad y el cumplimiento se indican como desconocidos.
- La migración 005 añade capacidad total y espacio libre como mediciones independientes, tipo de almacenamiento y estado de virtualización. Los datos antiguos permanecen disponibles y las mediciones nuevas quedan sin registrar hasta que alguien las compruebe. La virtualización compatible acredita soporte, con habilitación aún sin comprobar. Una instalación de VirtualBox nunca acredita virtualización habilitada.
- Se pueden exigir varios programas. Las versiones mínimas numéricas separadas por puntos se comparan por componentes, por ejemplo 7.10 es posterior a 7.9. Una versión instalada opaca queda pendiente de revisión cuando hace falta compararla.
- Los perfiles pertenecen a la organización. Administradores y técnicos pueden guardarlos y editarlos. Los lectores pueden reutilizarlos y exportar. Los cambios de requisitos se pueden limpiar sin modificar perfiles.
- El cumplimiento se calcula con el menor valor entre los puestos compatibles disponibles y los solicitados, dividido entre los solicitados y multiplicado por 100. El orden prioriza capacidad conocida, menor déficit, menos equipos activos con puesto que requieren cambios, menos pendientes, más puestos compatibles y, en empate, ID de aula.
- Los detalles distinguen incompatibilidad, falta de datos, verificación y acciones a evaluar. Las necesidades de capacidad y de liberar espacio se cuentan por separado. Antes de decidir una ampliación, hay que comprobar la compatibilidad física.
- El CSV aplica los permisos y el filtro de organización y reutiliza la protección de fórmulas del informe de preparación. Registra los requisitos, el momento de evaluación, los resultados y los detalles por equipo. Al descargar se vuelven a evaluar los mismos criterios con los datos vigentes.
- El botón **Cargar caso ASIR** rellena 20 puestos, 16 GB de RAM, 512 GB de capacidad total, VirtualBox y verificación de 90 días. La disponibilidad exige equipos activos. El botón solo rellena criterios y no crea datos.
- Archivos principales: `src/migrations/005_comparador.sql`, `src/classroom-comparison.js`, `src/classroom-routes.js`, `src/preparation-hardware.js`, `public/comparacion.js` y `src/views/inventario.html`.

### Verificación de la Fase 3

Se ejecutaron las pruebas con las dependencias fijadas del proyecto, PostgreSQL 16.16 temporal en loopback y Chrome local. El E2E creó 20 fichas sintéticas en una base aislada, asignó y verificó los puestos y comprobó el 100 %, la ficha de un equipo y el CSV real descargado. La verificación de integración conservó las comprobaciones anteriores y añadió permisos de perfiles, aislamiento de la comparación y contenido del CSV.

| Prueba | Resultado |
| --- | --- |
| `npm run test:cliente` | 9/9 aprobadas |
| `npm run test:servidor` | 15/15 aprobadas |
| `npm run test:integracion` | 1/1 aprobada |
| `npm run test:e2e -- --workers=1` | 22/22 aprobadas |

### Commits de implementación y pruebas

- `1cd8b56` — Modelo de hardware y perfiles.
- `d5c0751` — Comparador, API y exportación.
- `e998297` — Interfaz de preparación y caso ASIR.
- `7e7d84b` — Cobertura unitaria, integración y demostración Playwright.

La rama `fase-3-comparador` parte de `af9708c` e incluye las fases anteriores. GitHub solicitó credenciales de escritura en la comprobación de publicación. La copia Git de la Fase 3 incluye todo el historial y se conserva la de la Fase 2.

## Fase 4 — mantenimiento, vencimientos y costes

- **Mantenimiento** admite intervenciones pendientes, en curso, en espera, resueltas y canceladas. Se filtran por activo, abiertas o cerradas, técnico, prioridad y rango de fechas. Una avería recurrente significa al menos dos intervenciones de tipo Avería que no estén canceladas para el mismo activo. La ficha de inventario enlaza a su historial de reparaciones.
- Las intervenciones que requieren dejar fuera de servicio un activo lo pasan de Activo a En mantenimiento. El sistema solo recupera el estado Activo cuando él mismo inició ese mantenimiento y ya no queda ninguna intervención abierta bloqueante. Respeta las bajas administrativas y el mantenimiento manual existente. Los cambios se registran con fecha, persona y acción.
- **Licencias** mantiene las adquisiciones separadas del software instalado. Registra tipo, plazas adquiridas, equipos asignados, responsable y renovación. Un límite vacío significa sin límite explícito. Se impiden duplicados y exceso de plazas, y liberar una plaza conserva la asignación histórica. Archivar un equipo conserva su asignación hasta que se libere expresamente.
- **Certificados manuales** registra metadatos asociados a servicios, dominios o activos y admite renovaciones. La pantalla de **Garantías** reutiliza la fecha de la ficha y conserva las renovaciones. El modelo carece de campos para claves privadas, contraseñas y claves completas de activación. La comprobación de certificados es manual.
- **Avisos internos** calcula días naturales usando la fecha de Europe/Madrid. Estados: Caducado por debajo de 0, Crítico de 0 a 14, Próximo de 15 a 30, Preventivo de 31 a 90, Vigente desde 91, Sin caducidad para registros marcados y Fecha desconocida cuando no hay fecha ni marca. Hay filtros por tipo y estado y una ruta reutilizable `GET /api/operaciones/avisos`.
- **Costes** conserva valores estimados y reales por separado, en EUR con `numeric(12,2)`. Un dato vacío permanece desconocido y 0 representa cero euros. Los totales de mantenimiento incluyen costes registrados de cualquier estado, incluso si se canceló el trabajo. Los importes sin registrar se cuentan aparte.
- Se muestran pagos únicos y equivalentes recurrentes mensuales y anuales. Una suscripción mensual se multiplica por 12 para su equivalente anual. Un importe anual se divide entre 12 y se redondea una vez al céntimo para su equivalente mensual. Una licencia perpetua solo se contabiliza como pago único. Los equivalentes representan costes proyectados, sin funcionar como libro de pagos.
- Para una licencia compartida se distribuye cada importe por el número de plazas asignadas en cada ubicación actual. Los céntimos sobrantes se asignan por mayor resto proporcional y luego por ID de ubicación. La suma de cada reparto equivale al coste de su licencia. Sin asignaciones se usa Sin asignar. Los equipos asignados sin ubicación tienen su propio grupo.
- Administradores y técnicos gestionan intervenciones. La gestión de licencias, certificados, renovaciones desde estas pantallas y costes de adquisición corresponde a administradores. Se conserva la edición ordinaria de ficha autorizada por su rol. Lectores consultan los registros. Las operaciones y relaciones se filtran por organización en las consultas y las claves foráneas compuestas.
- La migración 006 añade `intervenciones`, `licencias`, `asignaciones_licencia`, `certificados` e `historial_operaciones`, además de los indicadores y costes de adquisición en `activos`. Los datos quedan disponibles con campos separados para una futura exportación. La interfaz de esta fase está en `public/operaciones.js` y la API en `src/operations-routes.js`.

### Verificación de la Fase 4

Se usaron las dependencias fijadas del proyecto, PostgreSQL 16.16 temporal y Chrome local. La integración verificó cambios de estado, averías simultáneas, baja administrativa, asignaciones y liberaciones, límites, renovaciones, costes, permisos e aislamiento. Playwright verificó la persistencia tras recargar e incluyó todas las pruebas de fases anteriores.

| Prueba | Resultado |
| --- | --- |
| `npm run test:cliente` | 9/9 aprobadas |
| `npm run test:servidor` | 18/18 aprobadas |
| `npm run test:integracion` | 1/1 aprobada |
| `npm run test:e2e -- --workers=1` | 23/23 aprobadas |

### Commits de implementación y pruebas

- `9f05112` — Modelo relacional y auditoría.
- `842b4a9` — API, semáforo y costes exactos.
- `13c281b` — Pantallas de mantenimiento, licencias, vencimientos y costes.
- `471798a` — Cobertura unitaria, integración y persistencia en navegador.

La rama `fase-4-mantenimiento` parte de `ecb4f92`. La conexión a GitHub solicitó credenciales de escritura, por lo que la fase queda respaldada mediante un archivo Git con historial completo. Se conservan las copias anteriores.

## Fase 5 — importaciones JSON y exportaciones CSV

### Importación de un equipo

- En **Nueva ficha → Importar datos del equipo desde JSON**, un administrador o técnico puede cargar un JSON UTF-8 de hasta 100 KB. El servidor comprueba tamaño, estructura, campos y tipos. Los recolectores de Windows y Linux generan un fichero local y requieren que el usuario autorice su carga. Registran la capacidad total aparente de los discos detectados en GB decimales redondeados, sin deducir espacio libre ni tipo de disco.
- La revisión busca por serie fiable y, si figura en el archivo, por código de inventario. El código solo sirve para identificar la ficha. Las series genéricas no cuentan. El nombre y la IP pueden generar un aviso de duplicado durante el guardado, pero se requiere una identificación fiable o la selección manual de una ficha. Las coincidencias múltiples requieren seleccionar el destino. Un activo archivado queda fuera de las actualizaciones.
- El alta se confirma mediante **Añadir equipo** y la actualización mediante casillas de selección. La vista señala valores nuevos, modificados, iguales o desconocidos. Un dato desconocido deja intacto el valor registrado. La revisión firmada está vinculada al usuario, a su organización y a la versión de la ficha y caduca en 15 minutos. Si la ficha cambió, se solicita otra revisión.
- La actualización aplica exclusivamente los campos técnicos aceptados. La ubicación, los datos administrativos, las relaciones y la identidad interna se conservan. Se registra la acción y el autor en el historial y se invalida la verificación al cambiar datos técnicos. Una confirmación sin cambios deja intactos el historial y la versión.
- La migración 007 amplía la acción del historial de activos. Se conservan las instantáneas y las reglas de las fases anteriores.

### Formato de los informes

- **Descargar CSV** exporta todo el inventario sin archivar. **Exportar resultados filtrados** vuelve a aplicar los filtros en el servidor a todo el inventario de la organización. **Informe CSV especializado** ofrece hardware, software instalado, equipos pendientes de verificar, garantías, caducidades, intervenciones, fichas incompletas, licencias, certificados y reparto de costes de licencias. Preparación y comparación de aulas usan el mismo formato.
- Todos los informes solicitados desde el navegador verifican la organización y el permiso de exportación en el servidor. Se usan cabeceras explícitas en español y no se vuelcan objetos internos ni credenciales. Los informes de operaciones reutilizan los cálculos de caducidad y costes de la Fase 4.
- El formato es UTF-8 con BOM, separador de punto y coma y finales CRLF. Los importes y decimales usan coma sin separador de miles, el signo negativo se conserva en valores numéricos válidos y un valor desconocido queda vacío. Las fechas naturales usan AAAA-MM-DD y los instantes incluyen UTC en formato ISO 8601. Los nombres de archivo incluyen la fecha de Europe/Madrid.
- Si Excel o LibreOffice solicitan las opciones de importación, elige UTF-8, separador de punto y coma, delimitador de texto comillas dobles y configuración regional española. Se conservan cabeceras en listados vacíos y se protegen fórmulas en columnas de texto, incluso con espacios, tabulaciones o caracteres de control al principio.

### Verificación de la Fase 5

Se usaron PostgreSQL 16.16 temporal y Chrome local, con las dependencias fijadas del proyecto. La demostración creó datos sintéticos, detectó un equipo por serie, aplicó selectivamente el cambio de 8 a 16 GB de RAM y de 256 a 512 GB de capacidad total, conservó su identidad, aula y responsable y comprobó el CSV filtrado descargado. Los formatos Windows y Linux se cubrieron con ficheros de prueba. Se verificó el recolector real en Linux; no se ejecutó PowerShell en Windows.

| Prueba | Resultado |
| --- | --- |
| `npm run test:cliente` | 9/9 aprobadas |
| `npm run test:servidor` | 23/23 aprobadas |
| `npm run test:integracion` | 1/1 aprobada |
| `npm run test:e2e -- --workers=1` | 24/24 aprobadas |

### Commits de implementación y pruebas

- `e3e91d9` — Validación JSON, diferencias y control de versión.
- `dad12f3` — Formato CSV reutilizable e informes.
- `e9dde9f` — Interfaz de revisión y descarga, y capacidad registrada por los recolectores.
- `9bcbdbc` — Confirmación de alta importada.
- `be65f4e` — Bloqueo de ficha y autoría visible.
- `089f440` — Pruebas de importación, formato y descargas.

La rama `fase-5-importaciones-csv` parte de `cf8e7cb`. GitHub siguió solicitando credenciales de escritura. Se conserva una copia Git verificada de esta fase y las copias anteriores.

## Fase 6 — panel operativo y experiencia de usuario

La rama `fase-6-dashboard` parte de `fase-5-importaciones-csv` en `3d60186`. No requiere una migración nueva ni añade dependencias. Se conservan las fases anteriores.

- El inicio de sesión lleva al panel. La barra lateral agrupada se pliega en escritorio y abre un menú de dos columnas en móvil. Hay búsqueda por nombre o IP, organización, identificador y rol. Los accesos rápidos respetan los permisos y las acciones que requieren equipos aparecen al disponer de ellos.
- `GET /api/panel` exige permiso de consulta y utiliza la organización de la sesión. Combina el inventario completo sin archivar, operaciones y consultas de PostgreSQL. Muestra seis indicadores principales y distribuciones por ubicación, sistema, memoria, tipo, entorno y estado. El detalle de las últimas seis actividades omite los datos de auditoría administrativa, autores e instantáneas. Las fichas archivadas quedan fuera de la actividad de equipos.
- La revisión pendiente suma equipos sin verificar y verificaciones de más de 90 días. La verificación caducada incluye solo estas últimas. Las fichas incompletas reutilizan los siete campos del informe de la Fase 5. El responsable se controla por separado.
- Las intervenciones abiertas excluyen resueltas y canceladas. Alta y Urgente se cuentan por separado. El coste real acumula los importes conocidos de todas las intervenciones, incluidas las cerradas, y distingue cero de ausencia de datos. Se cuentan todas las asignaciones vigentes y solo las plazas disponibles de licencias limitadas.
- Los puestos libres se calculan sobre planos configurados descontando puestos ocupados. Sin planos la capacidad es desconocida. Las caducidades usan la fecha de Madrid y el semáforo de la Fase 4. La matriz destaca los cuatro intervalos de atención y enlaza al listado completo, que también diferencia fechas desconocidas y ausencia de caducidad.
- Los enlaces de indicadores llevan a las consultas correspondientes. Los filtros de equipos y operaciones se conservan en el fragmento de la URL. La ficha de consulta se abre sobre el listado y al cerrarla se mantienen la posición y la página. Las tablas de equipos, preparación individual y operaciones admiten ordenación y páginas de 12 filas. La comparación conserva su orden de recomendación. El CSV de mantenimiento filtrado recoge el estado actual por intervención. El informe histórico conserva sus eventos.
- Se han aplicado estilos compartidos a las vistas públicas y privadas. El asistente se abre desde la cabecera. Los formularios de equipos tienen grupos y validaciones de fecha, RAM, espacio y software. La acción antes titulada Eliminar se llama Archivar. Se confirma el archivo, la restauración, la liberación de plazas y el cambio de rol.
- Archivos principales en `src/dashboard.js`, `src/server.js`, `src/export-routes.js`, `src/views/inventario.html`, `public/dashboard.js`, `public/navigation.js`, `public/styles.css`, `public/panel.js`, `public/asset-filters.js`, `public/operation-filters.js`, `public/inventario.js` y `public/operaciones.js`.

### Verificación de la Fase 6

El 17 de diciembre de 2026 se ejecutó la suite con PostgreSQL 16.16 en loopback, Chrome local y Playwright. Se corrigió una declaración de variable repetida en la prueba de integración añadida antes de la ejecución final.

| Ejecución final | Aprobadas | Fallidas | Omitidas |
| --- | ---: | ---: | ---: |
| npm run test:cliente | 10 | 0 | 0 |
| npm run test:servidor | 24 | 0 | 0 |
| npm run test:integracion | 1 | 0 | 0 |
| npm run test:e2e -- --workers=1 --reporter=list | 27 | 0 | 0 |
| Total | 62 | 0 | 0 |

La integración verifica aislamiento del panel, permisos y ausencia de información restringida. Playwright cubre inicio sin equipos, tres roles, intervenciones, navegación por indicadores, paginación, CSV filtrado, recarga, menú y errores de JavaScript. Se comprobó el ancho global a 1920×1080, 1366×768, 1280×720, 768×1024, 390×844 y 360×800. Las tablas complejas y los planos admiten desplazamiento interno.

Las evidencias están fuera del repositorio en `../../outputs/fase-6/antes` y `../../outputs/fase-6/despues`. Se revisaron las capturas y se corrigieron el solapamiento del menú móvil, el espacio de gráficos en escritorio y la densidad de filtros e informes. Los datos se generaron únicamente en inventario_test. El lanzador local `bash ../../outputs/abrir-fase-6.sh` usa las rutas de este equipo y LOCAL_ONLY=1. Se comprobó el arranque en frío, el acceso a http://127.0.0.1:3006/login, los 26 equipos de demostración y la parada con Ctrl+C.

### Commits de implementación y pruebas

- `9057c07` — API y criterios comunes de filtrado.
- `4263628` — Navegación, panel y diseño de la aplicación.
- `d318e2c` — Cobertura de panel, permisos, CSV y resoluciones.
- `a4f0f6b` — Capacidad desconocida, costes y ejecución local.
- `9bf63a8` — Ajustes visuales, validaciones y filtros.

### Límites y próximo paso recomendado

La paginación de las tablas es local y el servidor todavía lee el conjunto del inventario y de operaciones para el resumen. No se midió el rendimiento con un inventario masivo. La validación visual se realizó en Chrome con tamaños emulados. Quedan sin comprobar otros navegadores, lectores de pantalla y dispositivos físicos. El modo oscuro opcional se ha aplazado. La prueba de publicación en modo simulación sigue solicitando credenciales de GitHub. Se conserva el historial en una copia Git independiente. No se ha desplegado ni modificado main.

## Fase 7 — mejoras empresariales

Rama `fase-7-mejoras` basada en `4390fa3`. Se mantienen la aplicación sin framework, el menú de la Fase 6 y los permisos anteriores. Todas las consultas usan la organización de la sesión.

### Importación de equipos

En **Importar datos → Importar varios equipos desde CSV**, técnicos y administradores pueden descargar la plantilla, revisar un archivo y descargar los errores. El formato admite UTF-8 con o sin BOM, comas, punto y coma o tabuladores, comillas y hasta 500 registros de datos y 500 000 bytes. Son obligatorias las columnas Equipo, Tipo de equipo, Sistema operativo y Estado operativo. Se admiten las columnas del CSV de inventario. Los ID y verificaciones de origen no se trasladan.

Un archivo ilegible o con estructura de cabecera incorrecta se rechaza. Los errores de fila se presentan con número de registro lógico, contando la cabecera como 1. Se comprueban nombre, código, IP y serie fiable frente a las filas válidas del lote y los activos de la organización, incluidos archivados. Se omiten todos los registros en conflicto. La confirmación explícita crea únicamente las filas válidas y nunca actualiza fichas anteriores.

La revisión se firma durante 15 minutos para el archivo, usuario, organización y resultados. Al confirmar, el servidor repite la validación en una transacción con bloqueo por organización. Si cambia el resultado, hay que revisar de nuevo. La migración 008 incorpora una huella única de la revisión a `eventos_organizacion`. Se auditan el autor y los recuentos. Los nuevos equipos conservan su propio historial de alta.

### Etiquetas

La ficha permite imprimir un activo. En Equipos se pueden marcar hasta 50 para una hoja A4. El QR local contiene solo el origen y la ruta protegida `/q/ID`. Tras el login se acepta exclusivamente un identificador numérico y se vuelve a comprobar el acceso a la ficha sin archivar. El nombre y el código se imprimen fuera del QR.

Configurar `QR_BASE_URL` con el origen HTTPS del inventario antes de imprimir etiquetas definitivas. En producción, si falta, se intenta usar `RENDER_EXTERNAL_URL`. En pruebas se usa localhost y el puerto local. Estas etiquetas de prueba son temporales y no sirven para otro dispositivo. Se utiliza qrcode 1.5.4 y se comprueba la decodificación con jsQR 1.4.0 en pruebas.

### Presupuesto y planificación

- **Preparación → Comparar aulas → Presupuesto orientativo** utiliza los requisitos del comparador. El alcance es toda la ubicación, incluidos equipos físicos activos sin puesto. No se incluyen virtuales, archivados ni equipos inactivos. No es un cálculo del mínimo de compras para cubrir solo el déficit de puestos.
- Se presupuesta una unidad por equipo y categoría. Tipo y capacidad de disco comparten sustitución. Instalación y actualización forman un paquete de software. Liberar espacio se valora como trabajo separado. Los precios se escriben en euros y se calculan con céntimos enteros. Si faltan precios o datos por comprobar, se muestra un importe parcial conocido o pendiente. El CSV vuelve a calcular sobre los datos vigentes. No se modifica la contabilidad ni se garantiza compatibilidad física.
- **Equipos → Planificar la renovación** considera toda la organización sin archivo. Se pueden cambiar los umbrales iniciales de 5 años de antigüedad, ciclo de 6 años desde compra, 90 días de antelación y 2 averías no canceladas. El umbral de mantenimiento real es opcional. Se incluyen garantías vencidas y datos por revisar. El 29 de febrero se ajusta al 28 en años no bisiestos. El ciclo es un escenario configurable, no una fecha de sustitución aprobada. Se muestran motivos y se permite descargar CSV.
- **Informes CSV** añade JSON y Markdown para el resumen filtrado. **Avisos internos** ofrece ambos formatos con los filtros de tipo y estado. Se proyectan solo campos de informe y se codifica la puntuación de los datos en Markdown para impedir inyección de enlaces, etiquetas o filas. CSV continúa como formato principal.

### Commits y archivos relevantes

- `792d475` — `src/bulk-csv.js`, `public/lotes.js` y `src/migrations/008_revision_csv.sql`.
- `6d44e90` — `src/labels.js`, `public/print.js`, autenticación, ficha y selección de etiquetas.
- `52a9741` — `src/budget.js`, comparador, API y exportación de presupuestos.
- `1e40319` — `.github/workflows/ci.yml` con permisos de lectura, Node 24, npm ci, PostgreSQL 16 temporal y Playwright. Configurado para repositorio público, sin secretos de producción ni despliegue.
- `4a66f68` — `src/reports.js`, `src/export-routes.js` y `public/informes.js`.
- `df20892` — Pruebas adicionales de servidor, integración y navegador.
- `a834494` — Huella de revisión, validación de filas y de URL de etiquetas.
- `0abebba` — Lectura de resultados en móvil y capturas automatizadas.

### Verificación de la Fase 7

El 17 de diciembre de 2026 se ejecutaron primero las 62 pruebas existentes sin modificar y todas pasaron. Se añadieron pruebas sin retirar las anteriores. Para la ejecución final se instaló el archivo de bloqueo con npm ci en un directorio limpio y se cotejaron los archivos de código, pruebas y configuración con la rama. Se usaron PostgreSQL 16.16 local y Chrome local con Playwright. Las bases creadas por las pruebas se conservan.

| Ejecución final | Aprobadas | Fallidas | Omitidas |
| --- | ---: | ---: | ---: |
| npm run test:cliente | 10 | 0 | 0 |
| npm run test:servidor | 32 | 0 | 0 |
| npm run test:integracion | 3 | 0 | 0 |
| npm run test:e2e -- --workers=1 --reporter=list | 30 | 0 | 0 |
| Total | 75 | 0 | 0 |

La integración cuenta la prueba original y dos subpruebas. Se verificaron, entre otros casos, el reenvío simultáneo de una revisión con respuestas 201 y 409, el rechazo de cambios entre revisión y alta, los tres roles, la separación de organizaciones, los informes y la conservación de fichas. Se decodificó una etiqueta real desde el navegador y se inició sesión para volver a la ficha. Para dos equipos con ampliación de RAM a 25,15 € y sustitución de disco a 70,20 €, el CSV y la vista mostraron 190,70 €. No se duplicó el disco al cambiar capacidad y tipo.

Las evidencias locales se guardan fuera del repositorio en `../../outputs/fase-7/`. Hay diez capturas de escritorio y móvil, un PDF de impresión A4 y el registro de pruebas. Para repetir las capturas se puede definir EVIDENCIAS_7 con una carpeta de salida al ejecutar Playwright. Los datos son sintéticos.

### Pendientes y siguiente paso

El workflow está preparado y el YAML se ha leído localmente. No se ha ejecutado en GitHub. La simulación de publicación solicitó credenciales y no se subieron cambios. Se genera una copia Git independiente con todas las ramas locales. La impresión se validó en PDF, sin impresora física ni cámara de teléfono. La URL pública y las etiquetas definitivas quedan para un entorno autorizado. Sigue pendiente la ejecución nativa del recolector de Windows y la validación en otros navegadores.

Se recomienda cerrar el alcance funcional y revisar la aplicación personalmente antes de continuar con las pruebas y la seguridad. La Fase 8 requiere autorización expresa. No se ha modificado main ni se ha desplegado en Render.

## Subfase 8.1 — auditoría de permisos y dependencias

Rama fase-8-auditoria desde 362e3ad. Se conservaron las 75 pruebas anteriores y se añadió una subprueba de integración con cuentas independientes en PostgreSQL 16 local.

### Hallazgos y correcciones

| Gravedad | Hallazgo | Estado |
| --- | --- | --- |
| Crítica | npm audit señaló dos entradas críticas en Vitest y Tinypool, herramientas de desarrollo. | Corregido al actualizar Vitest a 5.1.2. |
| Media | npm audit señaló una entrada moderada en @vitest/mocker. | Corregida con la misma actualización. |
| Baja | La interfaz puede conservar controles del rol anterior hasta recargar. | El servidor vuelve a consultar el rol en cada petición y lo comprueba bajo bloqueo al escribir. Queda pendiente actualizar automáticamente la interfaz. |

La auditoría inicial de producción con npm audit --omit=dev registró cero vulnerabilidades. Tras actualizar, npm audit completo registró cero entradas. No se utilizó npm audit fix --force. La ausencia de avisos conocidos no garantiza ausencia de vulnerabilidades.

Se verificaron permisos de importación JSON y CSV, exportación, etiquetas QR, historial, auditoría y restauración. Se comprobó que las cuentas de otra organización no acceden a fichas, etiquetas, informes ni restauraciones. El historial de un activo ajeno devuelve una lista vacía. Una sesión existente obtiene permiso tras ascender de Lector a Técnico y pierde el permiso al volver a Lector.

### Pruebas reales

| Suite | Aprobadas | Fallidas | Omitidas |
| --- | ---: | ---: | ---: |
| Cliente | 10 | 0 | 0 |
| Servidor | 32 | 0 | 0 |
| Integración | 4 | 0 | 0 |
| Playwright | 30 | 0 | 0 |
| Total | 76 | 0 | 0 |

PostgreSQL 16.16 en loopback, Chrome local y Vitest 5.1.2. Las cuatro pruebas de integración incluyen el caso principal y tres subpruebas. No se eliminaron bases existentes. GitHub solicitó credenciales en la simulación de publicación.

Quedan pendientes las subfases de restauración, rendimiento y auditoría visual, sujetas a autorización. Se conserva main sin cambios y no se realizaron despliegues.

## Subfase 8.2 — integridad y recuperación

Se conserva la rama fase-8-auditoria desde aa3b1ff. La prueba 76 verificaba permisos y aislamiento. Se añadió un recorrido explícito de alta, ubicación, traslado, verificación, historial y exportación con Técnico y Lector. Se comprobó el rechazo del historial desde otra organización.

### PostgreSQL y recuperación

- PostgreSQL 16.16 local. Las pruebas existentes migran una base vacía y una estructura anterior con datos ficticios. Ambas se migran dos veces y se comprueba la conservación de identidad, historial, ubicación y verificación.
- La nueva prueba consulta el catálogo de claves foráneas, restricciones e índices válidos. Comprueba también el rechazo de una asignación de licencia entre organizaciones.
- Se ejecutaron scripts/copia.sh y scripts/restaurar.sh sobre bases nuevas con dos organizaciones, usuarios, activos, licencia, asignación e intervención. Se compararon valores completos de diez tablas, incluido el historial y los permisos. Se verificó la inserción posterior con un identificador nuevo y el rechazo de restaurar sobre la misma base existente.
- La copia excluye los datos de sesión por diseño. Las bases y los archivos temporales de ensayo se conservan. Se requiere el cliente PostgreSQL (pg_dump, pg_restore, createdb y psql) en PATH para npm run test:recuperacion.

### Concurrencia

Las pruebas existentes verifican asignaciones simultáneas al mismo puesto y traslados múltiples. Las nuevas verifican edición simultánea con versión, dos asignaciones a una licencia de una plaza y ausencia de cambios parciales ante un traslado inválido. Se observaron respuestas 200/409 para edición y 201/409 para licencia.

### Resultado final

| Suite | Aprobadas | Fallidas | Omitidas |
| --- | ---: | ---: | ---: |
| Cliente | 10 | 0 | 0 |
| Servidor | 32 | 0 | 0 |
| Integración | 6 | 0 | 0 |
| Copia y restauración | 1 | 0 | 0 |
| Playwright | 30 | 0 | 0 |
| Total | 79 | 0 | 0 |

La integración cuenta el caso principal y cinco subpruebas. Se ejecutó la suite con Vitest 5.1.2 y Chrome local. No se detectaron defectos de integridad en estos escenarios. Se añadieron pruebas sin modificar el esquema ni datos existentes.

Quedan para la subfase 8.3 el rendimiento, la auditoría visual y la actualización de permisos visibles. No se ha desplegado ni modificado main.

## Subfase 8.3 — rendimiento, interfaz y permisos

Rama fase-8-auditoria desde fe85997. Se utilizó PostgreSQL 16 local, una organización ficticia nueva con 100, 500 y 1000 activos y Chromium. Cinco mediciones por escenario, mediana en milisegundos.

| Activos | Dashboard | Inventario | Búsqueda | Filtro | Paginación | Comparador | CSV |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 78 | 66 | 50 | 44 | 113 | 5 | 7 |
| 500 | 183 | 150 | 144 | 126 | 176 | 9 | 10 |
| 1000 | 297 | 253 | 250 | 229 | 267 | 10 | 17 |

Dashboard e inventario incluyen navegación y espera de contenido. Búsqueda, filtro y paginación incluyen aplicación y vuelta al estado inicial. Comparador e informe miden la petición y consumo de respuesta, sin renderizado ni descarga física. No se hallaron demoras relevantes en estas condiciones locales. El crecimiento de la renderización completa sigue siendo una limitación para volúmenes superiores. El escenario utiliza ubicaciones sin plano; no representa la carga máxima de un plano configurado.

Se comprobó la anchura global y capturaron cinco pantallas en 1920×1080, 1366×768, 1280×720, 768×1024, 390×844 y 360×800. Las pruebas anteriores cubren navegación de teclado, formulario, plano, estados vacíos, QR y PDF A4. Se inspeccionaron capturas de escritorio y móvil. No se confirmaron defectos visuales adicionales que requieran modificar el diseño. Firefox instalado no se pudo iniciar mediante Playwright y WebKit no está instalado. No se contabilizan como ejecuciones aprobadas.

El defecto de sincronización de roles quedó corregido. Las API sin sesión devuelven 401 y la navegación protegida conserva su flujo de login. Ante 403 el cliente consulta /api/me una vez para las peticiones simultáneas. Si cambia el rol o la organización recarga la interfaz, sin repetir la operación original. Si no cambia, conserva el resultado 403. La recarga descarta un borrador de edición abierto. Se actualizó una expectativa de integración de 302 a 401 por el nuevo contrato de API.

### Pruebas y evidencias

80 pruebas únicas de regresión aprobadas (10 cliente, 32 servidor, 6 integración, 1 recuperación, 31 Playwright), ninguna fallida u omitida. Una prueba independiente de medición y capturas aprobada; se repitió la prueba de sincronización de permisos tras añadir las capturas y una comprobación adicional de 403 estable. Los intentos iniciales de medición se corrigieron porque la navegación por fragmento conservaba el inventario anterior.

Evidencias en ../../outputs/fase-8-3, incluyendo rendimiento.json, capturas por pantalla y resolución, PDF A4 y permisos-antes.png / permisos-despues.png. Las bases ficticias se conservan. Se detiene la subfase 8.3 y queda pendiente la 8.4.

## Subfase 8.4 — auditoría final y correcciones puntuales

Se trabajó sobre fase-8-auditoria a partir de 6e2eedb. El informe consolidado está en docs/AUDITORIA_FASE_8.md e incluye hallazgos, riesgos, resultados, rendimiento, restauración y comandos de publicación futura.

- Seguridad: configuración explícita de redes de proxy de confianza en producción (TRUSTED_PROXY_CIDRS), desactivada por defecto. Se conservan cookies Secure en producción y se comprobó la regeneración de sesión, cookies locales y rate limit con X-Forwarded-For falsificado. La configuración de red real se debe comprobar en el despliegue autorizado. Se revisó innerHTML y el historial de Git por patrones de secretos sin detectar credenciales reales.
- PostgreSQL: se comprobó el código único por organización, series genéricas repetibles, normalización de series fiables y separación de organizaciones. Se conserva el esquema y los controles vigentes de nombres e IP.
- Interfaz: Ficha y Editar visibles según rol, menú de acciones secundarias, tamaños de página 12/25/50/100, filtros avanzados, ubicación y RAM separadas. Nueva ficha presenta campos obligatorios, selección de tipo sin preselección y reutilización de ubicaciones existentes. Importar datos concentra los dos mecanismos previos. Se aclara el criterio de IVA del presupuesto.
- Permisos: al cambiar de rol se conserva transitoriamente el borrador de edición de un activo consultable en la misma organización y cuenta. Se bloquea el guardado y se muestra aviso si el nuevo rol es Lector. La API sigue verificando los permisos.
- Pruebas reales: 10 cliente, 33 servidor, 7 integración (repetida con el caso nuevo), 1 recuperación y 31 Playwright. Total de 82 aprobadas, 0 fallidas, 0 omitidas. Se usaron PostgreSQL 16.16 local y Chromium. Las limitaciones de Firefox y WebKit siguen documentadas.
- Evidencias: ../../outputs/fase-8-4. Se conserva el historial y se prepara el bundle completo.

Fase 8 cerrada. La Fase 9 requiere autorización expresa. Main y Render permanecen sin cambios.

## Subfase 9.1 — datos opcionales de demostración

Rama fase-9-documentacion desde 5166b9f. El comando npm run demo:seed ejecuta scripts/seed-demo.js con DEMO_DATABASE_URL explícita. Solo crea una base nueva inventario_demo o inventario_demo_<sufijo> en PostgreSQL local fuera de producción. Aplica las migraciones existentes, utiliza una transacción para los datos y conserva las restricciones, relaciones y disparadores de historial. Rechaza una segunda ejecución sobre la misma base.

Se generaron tres aulas con planos de 4×5, 60 activos Windows/Linux, configuraciones variadas, dos equipos en mantenimiento, diez pendientes de revisión, licencias con asignaciones, garantías, certificados e intervenciones. Las cuentas ficticias comparten una contraseña de ensayo generada o definida mediante DEMO_PASSWORD.

Comprobaciones específicas con PostgreSQL 16 y Chromium en inventario_demo_91b: tres roles autenticados, dashboard con 60 equipos, 58 activos, 2 en mantenimiento y 10 pendientes. El comparador ASIR devuelve 20, 12 y 10 puestos compatibles (0, 0 y 10 pendientes). El presupuesto orientativo de 480 € resulta de 8 ampliaciones de RAM × 25 € y 4 discos × 70 €. La aplicación usa los precios introducidos sin ajustar automáticamente el IVA. Se comprobó el CSV del presupuesto. El CSV de inventario tiene 60 filas. La primera ejecución falló por una suma de fecha sin tipo explícito, corregida y repetida en una base nueva. La base anterior se conserva. No se repitió la suite de auditoría por petición del usuario. La última regresión completa sigue siendo la de 82 pruebas aprobadas de la subfase 8.4.

Guía de inicio en [DEMOSTRACION.md](DEMOSTRACION.md).

### Publicación y pruebas de la rama fase-9-documentacion

- **Local.** Las 82 pruebas de la subfase 8.4 incluyen recuperación. En la 9.1 se hicieron las comprobaciones de demostración descritas arriba.
- **GitHub Actions.** En la [ejecución de 3f3fb48](https://github.com/StoneCrescent74/Trabajo-de-Javier-inventario-sysadmin/actions/runs/50261141688) pasaron cliente, servidor e integración. Playwright 1.56.1 no pudo instalar Chromium en Ubuntu 26.04 y las pruebas de navegador quedaron sin ejecutar. Se fija Ubuntu 24.04 conservando todos los pasos. El resultado de cada commit se consulta en el [historial de la rama](https://github.com/StoneCrescent74/Trabajo-de-Javier-inventario-sysadmin/actions/workflows/ci.yml?query=branch%3Afase-9-documentacion). La recuperación se prueba solo en local.
- **Producción.** Pendiente de verificación. Cuando se autorice el despliegue habrá que comprobar HTTPS, conexión a PostgreSQL y acceso con sesión en el entorno real.
