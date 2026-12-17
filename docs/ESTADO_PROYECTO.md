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
- Fases 2 a 12 — pendientes de autorización y ejecución. Incluyen ubicaciones y traslados, preparación de aulas, mantenimiento y vencimientos, importaciones y exportaciones, dashboard, mejoras adicionales, auditoría, documentación, despliegue autorizado y evaluación.

## Errores conocidos y límites

- No se ha verificado el despliegue ni la instancia de Render. La configuración existente declara PostgreSQL gratuito y despliegue automático desde main. No ejecutar el Blueprint ni publicar en main sin autorización.
- La auditoría anterior y las fechas de creación originales pueden carecer de autor o fecha. No se inventan.
- La unicidad de activos se controla en la API con bloqueo, sin índice único que pudiera impedir conservar duplicados históricos. Las escrituras SQL externas deben respetar esa política.
- El control de concurrencia cubre la edición de fichas. La verificación sigue siendo manual.
- La documentación histórica de entrega describe el modelo anterior. Se revisará en la fase de documentación.
- La prueba de migración se realizó con datos sintéticos, PostgreSQL 19 y una copia del esquema anterior. Falta ensayo con PostgreSQL 16 y una copia autorizada del entorno real antes de cualquier despliegue.

## Restricciones permanentes

No activar PostgreSQL gratuito de Render, publicar en main, desplegar sin autorización, eliminar datos existentes, contratar servicios de pago ni avanzar fases sin petición. Mantener compatibilidad con Windows y Linux, las protecciones existentes y el alcance académico.

## Próximo paso recomendado

Solicitar la Fase 2 cuando el equipo esté listo. Diseñar ubicaciones con identidad estable y traslados trazables, conservando el ID del activo y usando el autor y la acción preparados en esta fase.
