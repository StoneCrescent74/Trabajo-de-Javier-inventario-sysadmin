# Documentación técnica

## Arquitectura

Inventario SysAdmin es una aplicación monolítica: el navegador usa HTML, CSS y JavaScript servido desde `public/` y `src/views/`; Express en `src/server.js` atiende páginas y API; PostgreSQL almacena usuarios, organizaciones, activos, sesiones y operaciones. `pg` usa consultas parametrizadas y transacciones. La autenticación se basa en bcrypt, express-session y connect-pg-simple. El frontend no usa un framework.

Las decisiones de organización y rol se cargan desde la membresía persistida. `withOrganization` serializa escrituras por organización, vuelve a validar el permiso dentro de la transacción y configura el actor que registran los triggers. Las claves foráneas compuestas y los filtros por `organizacion_id` evitan referencias cruzadas entre organizaciones. El inicializador `src/db-init.js` aplica, con bloqueo y seguimiento de checksum, las migraciones ordenadas de `src/migrations/`.

## Modelo de datos PostgreSQL

- `usuarios` mantiene email y hash bcrypt. `session` almacena sesiones persistentes, con índice por caducidad.
- `organizaciones` contiene el espacio de trabajo; `miembros` relaciona cada usuario con una organización y el rol `Administrador`, `Tecnico` o `Lector`. `eventos_organizacion` audita altas, roles y otras acciones administrativas.
- `activos` mantiene identidad estable (`id`, `usuario_id`, `organizacion_id`), datos de hardware/software, responsable, estado, fechas, verificación, entorno, etiquetas, garantía, costes de adquisición, versión optimista, ubicación, puesto, código de inventario y posible anfitrión de máquina virtual. `usuario_id` se conserva como dato histórico aunque la autorización actual se delimita por organización.
- `ubicaciones` normaliza país, región, localidad, edificio, planta y espacio, además de filas, columnas y primer número de puesto. Las restricciones impiden duplicar ubicaciones por organización o asignar el mismo puesto dos veces; claves foráneas y triggers validan el plano y el anfitrión físico.
- `historial` guarda instantáneas JSONB anterior/posterior, fecha, autor, acción y datos de traslado. `historial_operaciones` audita cambios de intervenciones, licencias, asignaciones, certificados y garantías.
- `perfiles_preparacion` guarda requisitos reutilizables; las mediciones de hardware y virtualización permanecen en `activos`.
- `intervenciones` registra estado, prioridad, clase, técnico, fecha, condición fuera de servicio y costes. Un trigger sincroniza el estado del activo cuando el mantenimiento bloqueante lo inició la aplicación.
- `licencias` y `asignaciones_licencia` conservan límites, periodicidad, costes, asignaciones activas e historial de liberación. `certificados` guarda metadatos de servicio/dominio/activo y vencimiento, nunca secretos criptográficos.
- `migraciones` registra identificador y SHA-256 de cada script aplicado.

### Unicidad, integridad y concurrencia

`activos` tiene `activo_codigo_unico`, índice único parcial sobre `(organizacion_id, lower(codigo_inventario))` cuando el código no es NULL. Los nombres, IP y series fiables se validan en la aplicación bajo bloqueo por organización y solo contra activos no archivados; no se afirma que tengan índices únicos SQL. Se conservan duplicados históricos. Otros controles incluyen el puesto único diferible por organización/ubicación, la asignación de licencia activa y límites de plazas validados bajo bloqueo. La versión de ficha detecta ediciones obsoletas; la API responde conflicto en vez de sobrescribir silenciosamente.

Los datos heredados sin autor o fecha verificable permanecen desconocidos. La unicidad de la serie no se usa como clave primaria. Las importaciones vuelven a validar sus revisiones al confirmar.

### Migraciones

| Migración | Evolución |
| --- | --- |
| `001_base.sql` | Usuarios, sesiones, activos básicos, historial de activos, fechas y campos técnicos. |
| `002_organizaciones.sql` | Organizaciones, membresías/roles, propietario organizativo, campos de gestión y auditoría de activo. |
| `003_auditoria_organizacion.sql` | Registro de eventos administrativos por organización. |
| `004_ubicaciones.sql` | Ubicaciones normalizadas, planos, puestos, anfitrión virtual y traslado. |
| `005_comparador.sql` | Mediciones de almacenamiento/virtualización y perfiles de preparación. |
| `006_operaciones.sql` | Mantenimiento, licencias, asignaciones, certificados, garantías y costes/auditoría operativa. |
| `007_auditoria_importaciones.sql` | Acciones de historial para importaciones JSON. |
| `008_revision_csv.sql` | Huella única de revisión para confirmar lotes CSV sin repetición. |

Para un entorno con datos, detener el servicio, verificar destino, obtener y validar un dump, restaurarlo en una base de ensayo y revisar la migración antes de aplicar `npm run db:init`. Las migraciones modifican el esquema; no deben probarse directamente sobre producción sin backup y autorización.

## Autenticación y controles

El registro crea una organización y una cuenta Administrador. La contraseña se almacena como hash bcrypt. Al iniciar sesión se regenera el ID de sesión y connect-pg-simple persiste la sesión en PostgreSQL. Las cookies son HttpOnly y SameSite=Lax; en producción son Secure. Las rutas privadas exigen sesión. Las escrituras verifican Origin, permisos y organización, usan parámetros SQL y validación de entrada; también hay límites de intentos y solicitudes. El secreto de sesión debe tener al menos 32 caracteres y no coincidir con marcadores de ejemplo. `TRUSTED_PROXY_CIDRS` se configura solo si se verifica la red real del proxy.

## Matriz de permisos RBAC

| Operación | Administrador | Técnico | Lector |
| --- | --- | --- | --- |
| Consultar panel, fichas, ubicaciones, preparación, operaciones e historial | Sí | Sí | Sí |
| Exportar informes, CSV/JSON/Markdown y etiquetas | Sí | Sí | Sí |
| Crear/editar fichas, verificar, trasladar e importar equipos | Sí | Sí | No |
| Gestionar intervenciones de mantenimiento | Sí | Sí | No |
| Archivar y restaurar activos | Sí | No | No |
| Configurar ubicaciones, usuarios, roles y organización | Sí | No | No |
| Gestionar licencias, asignaciones, renovaciones, certificados, garantías y costes de adquisición | Sí | No | No |
| Guardar/editar perfiles de preparación | Sí | Sí | No |

Las operaciones no permitidas se rechazan en API con `403`; la interfaz puede ocultar acciones, pero no es el control de seguridad. Las sesiones abiertas reciben los permisos vigentes de la base y el cliente refresca la vista si detecta un cambio de rol.

## Endpoints

Todas las rutas `/api` privadas requieren sesión y se limitan a la organización autenticada. Las siguientes familias resumen la API implementada; los permisos se verifican en cada endpoint.

| Familia y rutas representativas | Permiso mínimo | Función |
| --- | --- | --- |
| `GET /api/me`, `GET /api/paises`, `GET /api/paises/:codigo` | Consultar | Sesión, perfil y catálogo geográfico. |
| `GET/POST /api/activos`, `PUT /api/activos/:id` | Consultar / Editar | Listar, crear y editar fichas. |
| `GET /api/activos/:id/historial`, `GET /api/archivados`, `POST /api/activos/:id/verificar` | Consultar / Editar | Historial, archivo y verificación. |
| `DELETE /api/activos/:id`, `POST /api/activos/:id/restaurar` | Archivar (Administrador) | Archivar o restaurar sin borrar físicamente. |
| `GET /api/panel`, `GET /api/auditoria`, `GET/POST/PATCH /api/usuarios`, `PATCH /api/organizacion` | Consultar / Administrar | Dashboard, auditoría y administración del espacio de trabajo. |
| `GET/POST/PUT /api/ubicaciones`, `POST /api/traslados/previsualizar`, `POST /api/traslados` | Consultar / Administrar / Editar | Planos y traslados. |
| `POST /api/comparacion`, `POST /api/comparacion/exportar`, `GET/POST/PUT /api/perfiles-preparacion`, `POST /api/presupuesto[/csv]` | Consultar / Exportar / Editar | Comparador, perfiles y estimación. |
| `/api/operaciones`, `/api/operaciones/avisos`, `/api/operaciones/historial/:entidad/:id` | Consultar | Mantenimiento, vencimientos e historial. |
| `/api/operaciones/intervenciones` y `/:id` | Editar | Alta y edición de intervenciones. |
| `/api/operaciones/licencias`, asignaciones, liberaciones y renovaciones | Administrar | Gestión de licencias y plazas. |
| `/api/operaciones/certificados`, renovaciones, `/garantias/:id` y `/adquisiciones/:id` | Administrar | Certificados, garantías y costes de adquisición. |
| `/api/importaciones/equipo/*`, `/api/importaciones/lote/*` | Editar | Previsualizar, revisar errores y confirmar importaciones JSON/CSV. |
| `/api/activos/exportar`, `/api/exportaciones/:informe`, `/api/exportaciones/:kind.:format`, `/api/renovacion[/csv]`, `/etiquetas` | Exportar | Informes, renovaciones y hojas de etiquetas. |
| `GET /q/:id` | Sesión para ficha | Resolución QR con comprobación de acceso a la ficha. |

Registro e inicio de sesión están en `POST /registro` y `POST /login`; `POST /logout` destruye la sesión. Las respuestas API distinguen falta de autenticación (`401`), permiso insuficiente (`403`), recurso ajeno/inexistente (`404`) y conflicto de versión o revisión (`409`).

## Variables de entorno y ejecución

La plantilla está en [`.env.example`](../.env.example). En local se usa `DATABASE_URL`, `SESSION_SECRET`, `NODE_ENV` y `PORT`; `QR_BASE_URL` define el origen de las etiquetas y `TRUSTED_PROXY_CIDRS` solo se establece tras validar proxies. `TEST_DATABASE_URL`, `DEMO_DATABASE_URL` y `DEMO_PASSWORD` son específicas de pruebas/demo. La instalación y comandos se detallan en [README](../README.md).

## Informes y formatos

Los informes se proyectan explícitamente por organización, con cabeceras españolas. CSV usa UTF-8 con BOM, punto y coma y protección frente a fórmulas; JSON y Markdown contienen campos de informe, no objetos internos completos. El presupuesto usa céntimos enteros y precios introducidos; no añade IVA automáticamente. El comparador vuelve a evaluar datos vigentes al exportar. Los QR contienen origen y ruta protegida, no una copia de la ficha.

## Desarrollo asistido por IA y refactorizaciones

Se utilizó GitHub Copilot en Visual Studio Code de forma iterativa: cada incremento se revisó localmente y se contrastó con pruebas, migraciones y recorridos de navegador. El historial Git deja las entregas identificables por commit, no solo por una descripción retrospectiva.

| Fase / commits representativos | Iteración y refactorización registrada |
| --- | --- |
| Fase 1: `46ca788`, `1e9ce9b`, `5bd2540` | Separación de organización, permisos y control de versión; migraciones desde cuentas individuales y pruebas de aislamiento. |
| Fases 2–3: `9473d3e`, `acb809c`, `1cd8b56`, `d5c0751` | Ubicaciones/planos y comparador se extrajeron a módulos propios (`locations`, `classroom-*`, `preparation-hardware`) con rutas y validación separadas. |
| Fases 4–5: `9f05112`, `842b4a9`, `e3e91d9`, `dad12f3` | Operaciones pasaron a tablas/rutas dedicadas; importación selectiva y generación CSV se centralizaron con revisión y control de versiones. |
| Fases 6–7: `9057c07`, `4263628`, `792d475`, `52a9741`, `4a66f68` | Panel, navegación, importación masiva, presupuesto y formatos se separaron en módulos de dominio reutilizables. |
| Fase 8: `7ac3bd9`, `346c981`, `393c9d6`, `8a0b8fa` | Refuerzo de dependencias, restauración/concurrencia, sincronización de roles, límites y confianza explícita en proxy; ajustes puntuales guiados por pruebas. |
| Fase 9: `3f3fb48`, `6b14c29` | Seed reproducible solo para demo local y ajuste de CI a Ubuntu 24.04 después del fallo de instalación de Chromium en Ubuntu 26.04. |

Este registro describe iteraciones comprobables en el historial; la asistencia de IA no sustituye revisión humana, pruebas ni aprobación de despliegue.

## Copias y recuperacion

`scripts/copia.sh` crea un dump PostgreSQL en formato custom, excluye filas de `session`, comprueba que el archivo se puede listar con `pg_restore` y genera SHA-256. `scripts/restaurar.sh` valida checksum, exige nombre nuevo `ensayo_*`, restaura en transacción y muestra recuentos iniciales. La prueba `npm run test:recuperacion` compara datos relacionados y verifica que no se sobrescribe una base. Requiere utilidades cliente PostgreSQL y credenciales configuradas fuera del repositorio. Los detalles operativos están en [entrega.md](entrega.md#copias-y-recuperacion).

## Pruebas y estado de despliegue

La regresión final de CI tiene 81 pruebas (10 cliente, 33 servidor, 7 integración, 31 Playwright); la ejecución local de 82 agrega la prueba de recuperación. La base de datos de Render gratuita caduca a los 30 días; el servicio y la base de producción continúan pendientes de verificación. Véase [README](../README.md#render-y-ciclo-de-vida-de-postgresql) y [estado del proyecto](ESTADO_PROYECTO.md).