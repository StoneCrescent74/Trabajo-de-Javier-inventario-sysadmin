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
| `tipo` | `TEXT` | Obligatorio; `CHECK` permite `Servidor` o `Máquina virtual`. |
| `direccion_ip` | `INET` | Obligatorio; la aplicación comprueba que sea una dirección IP válida. |
| `sistema_operativo` | `TEXT` | Obligatorio; la aplicación limita su longitud a 120 caracteres. |
| `estado` | `TEXT` | Obligatorio; `CHECK` permite `Activo`, `En mantenimiento` o `Baja`. |

La relación es de uno a muchos: un usuario puede tener varios activos y cada activo pertenece a un usuario. Al borrar un usuario, PostgreSQL elimina sus activos relacionados. Existe un índice explícito `idx_activos_usuario_id` para las consultas por propietario.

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
| `DELETE` | `/api/activos/:id` | Autenticado | Elimina un activo propio; responde `204` si se borra y `404` si no pertenece al usuario o no existe. |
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

El endpoint de exportación consulta solo los activos del usuario autenticado y los ordena por identificador descendente. El CSV contiene las columnas `nombre`, `tipo`, `ip`, `sistema_operativo` y `estado`. PostgreSQL devuelve la IP sin máscara CIDR mediante `host(...)`. `csv-stringify` genera la cabecera y escapa valores que podrían interpretarse como fórmulas en una hoja de cálculo. La respuesta se envía como `text/csv; charset=utf-8` con el nombre `inventario.csv`.

En el navegador, el botón de descarga solicita el endpoint, crea temporalmente un objeto Blob y descarga el archivo.

## Pruebas automatizadas

El proyecto tiene **8 pruebas automatizadas superadas**:

- **Cliente: 3 pruebas con Vitest.** Comprueban que `Todos` devuelve la lista completa, `Activo` solo devuelve activos y `En mantenimiento` devuelve los equipos de ese estado. Importan la función de producción `filterAssets`.
- **Servidor: 4 pruebas con Vitest.** Comprueban IP válida, IP inválida, campo obligatorio vacío y estado no permitido. Importan la función de producción `validateAsset`.
- **E2E: 1 escenario con Playwright y Chromium.** Comprueba registro e inicio de sesión, creación de equipo, cambio de estado manteniendo la IP, contenido descargado del CSV, cierre de sesión y protección de rutas, separación entre dos usuarios y eliminación de un equipo. El escenario contiene varias aserciones, aunque Vitest/Playwright lo contabilizan como un test.

`npm run test:e2e` ejecuta primero `src/test-db-init.js` y luego Playwright. El inicializador crea `inventario_test` si todavía no existe y crea las tablas que falten. No borra los datos de esa base en ejecuciones posteriores; las cuentas y activos de prueba pueden permanecer allí. La configuración de Playwright inicia otro servidor en `127.0.0.1:3001` con esa base.

Para ejecutar las pruebas:

```bash
npm run test:cliente
npm run test:servidor
npx playwright install chromium
npm run test:e2e
```

PostgreSQL debe estar iniciado y `DATABASE_URL` debe estar configurada. La prueba E2E usa `inventario_test`, no la base normal `inventario`.

## Despliegue previsto en Render

El repositorio todavía no define una configuración automática de Render ni empaqueta la aplicación en un contenedor. Un despliegue previsto sería:

1. Crear una base PostgreSQL y un servicio web Node.js en Render, conectados al mismo proyecto.
2. Configurar el comando de instalación `npm ci` y el comando de inicio `npm start`.
3. Añadir al entorno del servicio la URL interna de PostgreSQL como `DATABASE_URL`, un `SESSION_SECRET` generado para producción y `NODE_ENV=production`. Usar el puerto proporcionado por la plataforma.
4. Crear el esquema una vez con `npm run db:init`, ejecutándolo desde un entorno autorizado que pueda conectarse a esa base. El servidor no crea automáticamente las tablas al arrancar.
5. Verificar el registro, el inicio de sesión y la exportación usando la URL HTTPS asignada por Render, y añadirla al README.

La URL y las credenciales de producción no deben guardarse en el repositorio ni publicarse en la documentación.

## Mantenimiento y mejoras posibles

- Mantener `package-lock.json` actualizado junto a `package.json` y usar `npm ci` en instalaciones reproducibles.
- Aplicar actualizaciones de dependencias y revisar los avisos de seguridad antes de desplegar.
- Hacer copias de seguridad y comprobar restauraciones de PostgreSQL.
- Añadir paginación o búsqueda si crece el inventario.
- Añadir límites de intentos de inicio de sesión, protección CSRF y políticas de contraseña más completas.
- Ampliar la limpieza de datos E2E si se desea que `inventario_test` quede vacío tras cada ejecución.
- Añadir un proceso de migraciones para cambios futuros del esquema.
