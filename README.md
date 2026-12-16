# Inventario SysAdmin

[Guía de uso, comprobaciones y recuperación de la entrega final](docs/entrega.md) · [Aplicación en Render](https://inventario-sysadmin-asir.onrender.com)

[Resumen, autocrítica y preguntas para revisión externa](docs/revision.md)

La ubicación ofrece sugerencias de país, región y localidad. Prueba España → Andalucía → Sevilla. Los tres campos son opcionales.

## Ampliación para aulas

Consulta la [guía de defensa para cuatro estudiantes](docs/defensa.md) y el [esquema técnico](docs/tecnica.md). En instalaciones existentes, guarda una copia de seguridad, detén la aplicación, comprueba DATABASE_URL y ejecuta `npm run db:init` antes de `npm start`. La migración conserva los registros y requiere permiso para alterar tablas y crear funciones. No reconstruye cambios anteriores.

La ubicación, planta y sala se pueden rellenar por separado o dejar en blanco. Escribe directamente en Ubicación o edificio o copia una ubicación existente. En software escribe una instalación por línea, por ejemplo `LibreOffice | 24.8`. Para trasladar un equipo usa **Editar** y cambia el destino. **Historial** muestra los cambios. **Eliminar** archiva la ficha y la oculta. Para conservarla visible utiliza el estado **Baja**.

## Descripción

Inventario SysAdmin es una aplicación web sencilla para que un administrador de sistemas registre y consulte los equipos de su entorno. Cada usuario tiene su propio inventario, donde puede gestionar PC, portátiles, servidores y máquinas virtuales, revisar su estado y descargar los datos en CSV.

## Objetivo y utilidad

La aplicación permite mantener en un mismo lugar datos básicos de los equipos: nombre, tipo, dirección IP, sistema operativo y estado. Puede servir como ejercicio de administración y desarrollo web, y como inventario pequeño para un laboratorio o entorno de prácticas. No pretende sustituir una plataforma de gestión de activos completa.

## Funcionalidades

- Registro de usuarios e inicio y cierre de sesión.
- alta, edición y archivo de PC, portátiles, servidores y máquinas virtuales.
- Estados disponibles: Activo, En mantenimiento y Baja.
- Filtrado de la lista por estado en el navegador.
- Aislamiento de los equipos por usuario.
- Exportación del inventario propio a `inventario.csv`.
- Hay 31 pruebas implementadas: 8 unitarias de cliente, 6 de servidor y 17 E2E con Chromium.

## Arquitectura

El navegador muestra las páginas y envía peticiones a un servidor Node.js con Express. El servidor valida los datos, gestiona las sesiones y consulta PostgreSQL. La base guarda las cuentas, los equipos y las sesiones. La guía de [documentación técnica](docs/tecnica.md) explica con más detalle la arquitectura, el modelo de datos, las rutas, la autenticación y la exportación CSV.

## Tecnologías

- **Node.js y npm:** ejecutan el servidor y gestionan las dependencias.
- **Express:** sirve las páginas y proporciona la API HTTP.
- **HTML, CSS y JavaScript:** forman la interfaz, el formulario y la tabla del inventario.
- **PostgreSQL 16:** almacena usuarios, sesiones y equipos.
- **node-postgres (`pg`):** conecta Node.js con PostgreSQL.
- **bcrypt:** guarda las contraseñas como hashes.
- **express-session y connect-pg-simple:** mantienen sesiones en PostgreSQL.
- **csv-stringify:** crea el archivo CSV.
- **Vitest:** ejecuta las pruebas unitarias.
- **Playwright y Chromium:** automatizan la prueba de extremo a extremo.
- **Podman y Compose:** ejecutan PostgreSQL en un contenedor local.

## Requisitos

- Linux, Node.js 18 o posterior y npm.
- Podman instalado y un proveedor Compose disponible para `podman compose` (por ejemplo, `podman-compose` o `docker-compose`).
- OpenSSL para generar una clave de sesión local.
- Conexión a Internet la primera vez para instalar paquetes y Chromium.
- El puerto `5433` disponible para PostgreSQL y el puerto `3000` disponible para la aplicación. La prueba E2E usa además el puerto `3001`.

## Instalación y ejecución local en Linux

1. Abre una terminal en la carpeta del proyecto.
2. Inicia PostgreSQL con Podman Compose:

   ```bash
   podman compose -f compose.yaml up -d
   ```

   El archivo Compose publica PostgreSQL solo en `127.0.0.1:5433` y conserva sus datos en el volumen `postgres_data`.

   Si en tu equipo utilizas el comando clásico `docker-compose` conectado al socket de Podman, puedes usar `docker-compose -f compose.yaml up -d` en su lugar. En una instalación rootless de Podman, puede ser necesario activar primero el socket y definir `DOCKER_HOST` según la configuración local de Podman.

3. Crea el archivo local de configuración:

   ```bash
   cp .env.example .env
   ```

4. Genera un valor para `SESSION_SECRET`:

   ```bash
   openssl rand -hex 32
   ```

   Copia el resultado en `SESSION_SECRET` dentro de `.env`. No uses el texto marcador del ejemplo en un despliegue. El `DATABASE_URL` de la plantilla ya apunta a la base local `inventario`; si cambias los valores de PostgreSQL en `compose.yaml`, actualiza también esa URL.

5. Instala las dependencias fijadas por el archivo de bloqueo:

   ```bash
   npm ci
   ```

6. Crea las tablas e índices que falten en la base indicada por `DATABASE_URL`:

   ```bash
   npm run db:init
   ```

7. Arranca la aplicación:

   ```bash
   npm start
   ```

8. Abre [http://localhost:3000](http://localhost:3000), regístrate e inicia sesión.

Para detener la aplicación, pulsa `Ctrl+C`. Para detener PostgreSQL sin borrar su volumen, ejecuta `podman compose -f compose.yaml down`.
Si has iniciado el servicio con `docker-compose`, puedes detenerlo con `docker-compose -f compose.yaml down`.

## Configuración de `.env`

La aplicación utiliza estas variables:

| Variable | Uso |
| --- | --- |
| `DATABASE_URL` | URL de conexión a PostgreSQL. En local debe coincidir con las credenciales y la base configuradas en `compose.yaml`. |
| `SESSION_SECRET` | Clave privada usada para firmar las sesiones. Genera un valor propio; no lo publiques ni lo subas al repositorio. |
| `NODE_ENV` | Entorno de ejecución. Usa `development` en local y `production` en producción. |
| `PORT` | Puerto HTTP de la aplicación; por defecto es `3000`. |
| `TEST_DATABASE_URL` | Opcional. URL de la base `inventario_test` para las pruebas E2E; si no se indica, se usa el mismo servidor y credenciales de `DATABASE_URL` con el nombre de base `inventario_test`. |

En producción las variables se configuran en el panel del proveedor, no en un archivo `.env`. El proyecto ignora `.env` mediante `.gitignore`.

## Pruebas

Instala Chromium una vez por equipo:

```bash
npx playwright install chromium
```

Para la prueba E2E, PostgreSQL debe estar iniciado y `.env` debe tener `DATABASE_URL` configurada. La prueba prepara la base separada `inventario_test`; no usa la base normal `inventario`.

Ejecuta cada suite con:

```bash
npm run test:cliente
npm run test:servidor
npm run test:e2e
```

Los comandos ejecutan 8 pruebas de cliente, 6 de servidor y 17 de navegador. La suite E2E usa el puerto 3001 y la base inventario_test. Para abrir el informe HTML generado por Playwright, ejecuta el siguiente comando.

```bash
npx playwright show-report
```

También puedes ejecutar una sola E2E por su nombre, por ejemplo `npm run test:e2e -- --grep "registra un usuario"`.

## Despliegue

El despliegue en Render está pendiente, así que todavía no hay una URL pública. El procedimiento previsto es configurar `npm ci` como Build Command y `npm run db:init && npm start` como Start Command. Los pasos y las variables necesarias se describen en la [guía técnica](docs/tecnica.md#despliegue-previsto-en-render).

## Asistente local

Tras actualizar dependencias con `npm ci`, abre **Asistente de inventario**. Consulta los equipos de tu cuenta o un CSV UTF-8 de hasta 1 MB con cabeceras como `nombre,ram_gb,espacio,estado`. Usa «resumen», «aula 101», «menos de 16 GB», «buscar Firefox», «en mantenimiento» o «cómo trasladar». El asistente usa reglas locales y muestra hasta 20 nombres por consulta. Consulta la [propuesta para el profesor](docs/propuesta-profesor.md).

## Demostración en Render

[Configurar la demo desde ampliacion-asir](https://render.com/deploy?repo=https://github.com/StoneCrescent74/Trabajo-de-Javier-inventario-sysadmin/tree/ampliacion-asir)

Revisa que ambos recursos indiquen Free antes de confirmar. El archivo render.yaml enlaza Express con una base PostgreSQL nueva en Frankfurt, genera la clave de sesión y deshabilita el acceso externo a la base. El inicio aplica el esquema. La comprobación de salud usa /login. Las actualizaciones del servicio se despliegan manualmente.

Cuando el servicio esté Live, abre su URL HTTPS, crea una cuenta de prueba y usa datos ficticios. El registro es público y cada cuenta tiene un inventario independiente. Prueba a buscar por nombre o IP y a guardar una oficina sin aula. La demo no copia los datos locales. [La base gratuita caduca a los 30 días](https://render.com/docs/free). El CSV exporta fichas, sin cuentas ni historial.
