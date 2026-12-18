# Documentación técnica

## Arquitectura

La aplicación se organiza en tres partes:

- **Frontend:** páginas HTML y estilos servidos desde `public/`; `src/views/inventario.html` es la vista protegida del inventario. JavaScript del navegador gestiona formularios, filtros, tabla, descarga y llamadas HTTP.
- **Backend:** un servidor Express en `src/server.js` sirve las páginas, valida los datos, gestiona sesiones y expone la API.
- **Base de datos:** PostgreSQL almacena usuarios, sesiones y equipos. El servidor accede mediante `pg`; las consultas usan parámetros para separar los datos de las instrucciones SQL.

En local, Compose ejecuta PostgreSQL 16 y publica el puerto del contenedor `5432` en `127.0.0.1:5433`. Los datos sobreviven al reinicio del contenedor gracias al volumen `postgres_data`.

## Comunicación

1. El navegador solicita una página a Express. Los archivos públicos se sirven desde `public/`; la vista del inventario requiere una sesión.
2. El JavaScript de inventario realiza peticiones `fetch` a `/api/activos` para leer, crear, editar o eliminar equipos.
3. Express comprueba la sesión y valida los campos. A continuación consulta PostgreSQL mediante el pool de `pg`.
4. PostgreSQL devuelve los datos; Express responde con JSON, CSV o una redirección, según la ruta.
5. El navegador actualiza la tabla. El filtrado por estado de la interfaz se hace con `filterAssets` en el cliente.

Las consultas de equipos siempre filtran también por el identificador de usuario de la sesión. Por tanto, conocer el identificador de otro equipo no permite leerlo, editarlo ni borrarlo desde la API.

## Estructura del proyecto

| Ruta | Función |
| --- | --- |
| `compose.yaml` | Define PostgreSQL 16, el puerto local y el volumen persistente. |
| `package.json` / `package-lock.json` | Dependencias y comandos reproducibles del proyecto. |
| `.env.example` | Plantilla de configuración local; no es el archivo de secretos. |
| `.gitignore` | Excluye `.env`, dependencias y resultados generados. |
| `public/index.html` | Página inicial con enlaces de registro e inicio de sesión. |
| `public/registro.html` | Formulario para crear una cuenta. |
| `public/login.html` | Formulario de inicio de sesión. |
| `public/forms.js` | Muestra mensajes según el resultado de registro o acceso. |
| `public/styles.css` | Estilos de las páginas y del inventario, incluidos ajustes para móvil. |
| `public/asset-filters.js` | Función de filtrado por estado compartida con las pruebas unitarias. |
| `public/inventario.js` | Carga y dibuja equipos, procesa formularios y acciones de la tabla y descarga CSV. |
| `src/server.js` | Configura Express, sesiones, rutas HTTP, API, CSV y escucha en el puerto configurado. |
| `src/config.js` | Lee las variables de entorno y carga `.env` fuera de producción. |
| `src/asset-validation.js` | Valida los campos de los equipos y define tipos y estados admitidos. |
| `src/db-init.js` | Crea las tablas e índices de la base principal si no existen. |
| `src/ampliacion.sql` | Amplía activos e instala el historial. |
| `src/test-db-init.js` | Crea `inventario_test` si falta y prepara allí el mismo esquema, sin vaciar la base existente. |
| `src/views/inventario.html` | Formulario, filtros y tabla del inventario autenticado. |
| `tests/unit/cliente.test.js` | Prueba la función real de filtro del cliente. |
| `tests/unit/servidor.test.js` | Prueba la función real de validación del servidor. |
| `tests/e2e/inventario.spec.js` | Prueba flujos de uso con navegador Chromium y PostgreSQL. |
| `playwright.config.js` | Configura Chromium, servidor de pruebas en `3001` e informe HTML. |

## Modelo de datos PostgreSQL

El esquema se crea con `npm run db:init` para desarrollo o mediante el inicializador E2E para la base aislada.

### `usuarios`

| Campo | Tipo | Restricciones |
| --- | --- | --- |
| `id` | `SERIAL` | Clave primaria. |
| `email` | `TEXT` | Obligatorio y único. La aplicación normaliza el correo a minúsculas antes de guardarlo. |
| `password_hash` | `TEXT` | Obligatorio; contiene el hash bcrypt, no la contraseña en texto claro. |

La restricción `UNIQUE` sobre `email` también crea el índice único que impide cuentas duplicadas.

### `activos`

| Campo | Tipo | Restricciones |
| --- | --- | --- |
| `id` | `SERIAL` | Clave primaria. |
| `usuario_id` | `INTEGER` | Obligatorio; clave foránea a `usuarios.id`, con `ON DELETE CASCADE`. |
| `nombre` | `TEXT` | Obligatorio; la aplicación limita su longitud a 120 caracteres. |
| `tipo` | `TEXT` | Obligatorio; `CHECK` permite `Servidor`, `PC`, `Portátil` o `Máquina virtual`. |
| `direccion_ip` | `INET` | Opcional. Acepta IPv4 o IPv6. |
| `sistema_operativo` | `TEXT` | Obligatorio; la aplicación limita su longitud a 120 caracteres. |
| `estado` | `TEXT` | Obligatorio; `CHECK` permite `Activo`, `En mantenimiento` o `Baja`. |

La relación es de uno a muchos: un usuario puede tener varios activos y cada activo pertenece a un usuario. La referencia al historial impide borrar físicamente activos con eventos, incluso en cascada. Existe un índice explícito `idx_activos_usuario_id` para las consultas por propietario.

### `session`

La tabla la utiliza `connect-pg-simple` para persistir sesiones:

| Campo | Tipo | Restricciones |
| --- | --- | --- |
| `sid` | `VARCHAR` | Clave primaria de la sesión. |
| `sess` | `JSON` | Contenido serializado de la sesión. |
| `expire` | `TIMESTAMP(6)` | Fecha de expiración. |

El inicializador crea el índice `IDX_session_expire` sobre `expire`.

Las restricciones de tipos, estados, campos vacíos, longitudes e IP se comprueban en parte en la aplicación. No todas ellas están duplicadas como restricciones SQL.

## Autenticación y protección

- El registro normaliza y valida el correo, exige una contraseña de al menos 8 caracteres y limita su tamaño a 72 bytes, compatible con bcrypt.
- bcrypt guarda la contraseña con coste 12; nunca se almacena el texto original.
- Al iniciar sesión, el servidor compara la contraseña con el hash y regenera el identificador de sesión.
- La sesión se guarda en PostgreSQL. La cookie `inventario.sid` es `httpOnly`, usa `SameSite=Lax` y dura hasta 24 horas. En producción también se configura como `secure` y Express confía en un proxy.
- `requireAuthentication` protege la vista `/inventario` y las rutas de datos y exportación. Si falta sesión, el navegador se redirige a `/login`.
- Las operaciones sobre activos condicionan la consulta SQL por `usuario_id`. Para un identificador de otro usuario, las rutas de edición y borrado responden `404`.
- `POST /logout` destruye la sesión y elimina la cookie.

## Endpoints HTTP

| Método | Ruta | Acceso | Función |
| --- | --- | --- | --- |
| `GET` | `/` | Público | Devuelve la página inicial. |
| `GET` | `/registro` | Público | Muestra el formulario de registro. |
| `POST` | `/registro` | Público | Valida y crea un usuario; después redirige al inicio de sesión. |
| `GET` | `/login` | Público | Muestra el formulario de acceso. |
| `POST` | `/login` | Público | Verifica credenciales, inicia sesión y redirige al inventario. |
| `GET` | `/inventario` | Autenticado | Devuelve la vista del inventario. |
| `POST` | `/logout` | Sin requisito de autenticación en la ruta | Destruye la sesión actual, si existe, y redirige al inicio de sesión. |
| `GET` | `/api/activos` | Autenticado | Devuelve los activos del usuario como JSON. Acepta `?estado=` opcional; `Todos` equivale a no filtrar. |
| `POST` | `/api/activos` | Autenticado | Valida y crea un activo; responde `201` con JSON. |
| `PUT` | `/api/activos/:id` | Autenticado | Valida y actualiza un activo propio; responde `404` si no existe para ese usuario. |
| `GET` | `/api/activos/:id/historial` | Autenticado | Cambios propios, del más reciente al más antiguo. |
| `DELETE` | `/api/activos/:id` | Autenticado | Archiva un activo propio y responde `204` si se archiva y `404` si no pertenece al usuario o no existe. |
| `GET` | `/api/activos/exportar` | Autenticado | Descarga el inventario propio como CSV. |

La interfaz carga `/api/activos` sin parámetro y aplica el filtro con JavaScript en el navegador. La API también admite el parámetro de estado para otros clientes.

## Variables de entorno

| Variable | Obligatoria | Valor o comportamiento |
| --- | --- | --- |
| `DATABASE_URL` | Sí | URL PostgreSQL. En local, apunta a `inventario` en el puerto `5433`. |
| `SESSION_SECRET` | Sí | Clave privada de firma. Debe ser distinta por instalación y no debe publicarse. |
| `NODE_ENV` | No | Por defecto `development`. En `production` no se carga `.env`, se activa la confianza en el proxy y las cookies son `secure`. |
| `PORT` | No | Puerto de escucha, por defecto `3000`. Playwright lo establece en `3001` para su servidor de pruebas. |
| `TEST_DATABASE_URL` | No | Variable opcional para indicar explícitamente la URL de `inventario_test`; debe usar el mismo host, puerto y credenciales que `DATABASE_URL`. Si falta, se deriva cambiando el nombre de la base a `inventario_test`. |

Fuera de producción, `src/config.js` carga `.env` con dotenv. En producción las variables deben configurarse en el entorno del servicio. No se debe desplegar el marcador de `SESSION_SECRET` de `.env.example`.

## Exportación CSV

El endpoint de exportación consulta solo los activos del usuario autenticado y los ordena por identificador descendente. El CSV empieza con las columnas `nombre`, `tipo`, `ip`, `sistema_operativo` y `estado`. Siguen marca, modelo, serie, procesador, ram_gb, gpu, almacenamiento, software, edificio, planta, espacio, pais, region, localidad, id, creado_en, modificado_en y verificado_en. PostgreSQL devuelve la IP sin máscara CIDR mediante `host(...)`. `csv-stringify` genera la cabecera y escapa valores que podrían interpretarse como fórmulas en una hoja de cálculo. La respuesta se envía como `text/csv; charset=utf-8` con el nombre `inventario.csv`.

En el navegador, el botón de descarga solicita el endpoint, crea temporalmente un objeto Blob y descarga el archivo.

## Pruebas automatizadas

La suite incluye 8 pruebas unitarias de cliente, 6 de servidor y 19 de navegador. Consulta la [guía de entrega](entrega.md) para los flujos de aceptación.

`npm run test:e2e` ejecuta primero `src/test-db-init.js` y luego Playwright. El inicializador crea `inventario_test` si todavía no existe y crea las tablas que falten. No borra los datos de esa base en ejecuciones posteriores; las cuentas y activos de prueba pueden permanecer allí. La configuración de Playwright inicia otro servidor en `127.0.0.1:3001` con esa base.

Para ejecutar las pruebas:

```bash
npm run test:cliente
npm run test:servidor
npx playwright install chromium
npm run test:e2e
```

Se puede ejecutar una sola prueba E2E pasando su nombre como filtro. Por ejemplo:

```bash
npm run test:e2e -- --grep "registra un usuario"
```

PostgreSQL debe estar iniciado y `DATABASE_URL` debe estar configurada. La prueba E2E usa `inventario_test`, no la base normal `inventario`.

## Despliegue previsto en Render

Producción pendiente de verificación. El archivo `render.yaml` describe una configuración prevista. Antes de usarla se requiere autorización y revisar la base de datos elegida. No activar PostgreSQL gratuito de Render.

1. Crear una base PostgreSQL y un servicio web Node.js en Render, conectados al mismo proyecto.
2. Configurar **Build Command** como `npm ci` y **Start Command** como `npm run db:init && npm start`.
3. Añadir al entorno del servicio la URL interna de PostgreSQL como `DATABASE_URL`, un `SESSION_SECRET` generado para producción y `NODE_ENV=production`. Usar el puerto proporcionado por la plataforma.
4. Verificar el registro, el inicio de sesión y la exportación usando la URL HTTPS asignada por Render, y añadirla al README.

La URL y las credenciales de producción no deben guardarse en el repositorio ni publicarse en la documentación.

## Proceso de desarrollo mediante inteligencia artificial

Utilizamos GitHub Copilot en Visual Studio Code para desarrollar la aplicación poco a poco. Después de cada cambio revisamos el código y comprobamos el resultado con la aplicación o las pruebas. Copilot fue una ayuda durante el trabajo; las decisiones y comprobaciones se hicieron revisando el proyecto.

Durante el desarrollo encontramos estos problemas:

- **`docker-compose` no conectaba con Podman.** El comando no encontraba el servicio de contenedores de Podman. Lo solucionamos activando el socket de Podman y configurando `DOCKER_HOST` para que `docker-compose` utilizara ese socket. Lo comprobamos volviendo a ejecutar Compose y verificando que PostgreSQL arrancaba y quedaba disponible en el puerto local configurado.
- **La dirección IP aparecía con `/32` al editar un equipo.** PostgreSQL guarda los valores `INET` con su máscara, y la aplicación recibía esa representación al leer el equipo. Usamos `host(direccion_ip)` en las consultas para devolver la IP sin la máscara. Lo comprobamos editando un equipo y verificando que el campo mostraba la IP original, y que se conservaba al guardar el cambio de estado.
- **Las pruebas podían utilizar la base principal.** Para evitar mezclar datos de prueba con los datos normales, separamos `inventario_test` de `inventario`. El inicializador de pruebas prepara la base de pruebas y Playwright configura el servidor E2E para conectarse a ella. Lo comprobamos revisando la URL de base que recibe ese servidor y ejecutando la prueba E2E contra `inventario_test`, sin cambiar la configuración de la base principal.

## Mantenimiento y mejoras posibles

- Mantener `package-lock.json` actualizado junto a `package.json` y usar `npm ci` en instalaciones reproducibles.
- Aplicar actualizaciones de dependencias y revisar los avisos de seguridad antes de desplegar.
- Hacer copias de seguridad y comprobar restauraciones de PostgreSQL.
- Añadir paginación o búsqueda si crece el inventario.
- Añadir límites de intentos de inicio de sesión, protección CSRF y políticas de contraseña más completas.
- Ampliar la limpieza de datos E2E si se desea que `inventario_test` quede vacío tras cada ejecución.
- Añadir un proceso de migraciones para cambios futuros del esquema.

## Extensión del esquema

`usuarios (1) ── (N) activos (1) ── (N) historial`. Las sesiones se mantienen en la tabla original. Ver [SQL ejecutable](../src/ampliacion.sql) y [recorrido de las consultas](defensa.md).

| Tabla | Campos | Tipo y uso |
|---|---|---|
| activos | marca, modelo, serie, procesador, gpu, almacenamiento | TEXT opcional. Almacenamiento admite varios discos con capacidad y tecnología. |
| activos | ram_gb | INTEGER positivo opcional |
| activos | software | TEXT opcional con pares de programa y versión ordenados |
| activos | edificio, planta, espacio | TEXT opcional. Cada campo es independiente. |
| activos | archivado | BOOLEAN obligatorio, inicialmente falso |
| historial | id, activo_id | BIGSERIAL PK e INTEGER FK a activos.id |
| historial | fecha | TIMESTAMPTZ del servidor |
| historial | antes, despues | JSONB con la fila completa. Solo antes admite NULL. |

## Autocompletado geográfico

Tres columnas TEXT opcionales de activos, pais, region y localidad, amplían la dirección. El CSV las incluye entre espacio e id. La migración deja los valores anteriores sin asignar. El historial conserva las columnas nuevas desde la siguiente escritura.

`src/geografia.js` agrupa las localidades por código de país en memoria al arrancar. GET /api/paises devuelve nombres en español y códigos. GET /api/paises/:codigo devuelve pares de localidad y región. Ambas rutas exigen sesión. `public/geografia.js` usa listas HTML nativas. loadPlaces descarta respuestas antiguas cuando cambia el país. suggestCities filtra por región y prefijo sin tildes y ofrece localidades en bloques de 100 al desplazarse. Cambiar país limpia región y ciudad. Cambiar región limpia la ciudad. El catálogo orienta la entrada, no valida domicilios. Datos de [GeoNames](https://www.geonames.org/) mediante [cities.json](https://www.npmjs.com/package/cities.json), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Se han seleccionado nombres, agrupado localidades y traducido regiones españolas.

## Operaciones de la entrega final

| Operación | Resultado |
|---|---|
| POST /api/activos/:id/verificar | Registra la revisión de un equipo propio sin archivar. |
| GET /api/archivados | Lista los equipos archivados de la sesión. |
| POST /api/activos/:id/restaurar | Recupera la ficha propia con el mismo identificador. |

Las columnas creado_en, modificado_en y verificado_en son TIMESTAMPTZ. Para registros anteriores se recuperan las fechas disponibles en el historial. Las desconocidas quedan sin asignar. La IP admite NULL. Las descargas de inventario y preparación usan UTF-8 con BOM.

Las escrituras exigen Origin del mismo sitio. En Render se utiliza RENDER_EXTERNAL_URL. En otra instalación detrás de un proxy hay que conservar el host y protocolo externos. El límite por dirección de origen es de 10 accesos fallidos y 40 registros por 15 minutos. Los contadores son por proceso y se reinician al reiniciar el servicio. Una misma salida a Internet puede agrupar a varios alumnos.
