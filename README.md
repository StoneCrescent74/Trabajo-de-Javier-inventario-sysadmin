# Inventario SysAdmin

Inventario SysAdmin es una aplicación web multiusuario para organizar activos informáticos por organización, mantener su ubicación y trazabilidad, evaluar la preparación de aulas y planificar actuaciones técnicas. La aplicación está implementada y probada localmente. El despliegue de producción en Render no está verificado; la configuración de Render no equivale a una publicación operativa.

Documentación relacionada: [demostración local](docs/DEMOSTRACION.md), [guía de entrega](docs/entrega.md), [documentación técnica](docs/tecnica.md), [defensa](docs/defensa.md) y [revisión del proyecto](docs/revision.md). El estado y las pruebas por fase están registrados en [ESTADO_PROYECTO.md](docs/ESTADO_PROYECTO.md).

## Funcionalidades

- Inventario de PC, portátiles, servidores y máquinas virtuales con identidad, especificaciones, responsable, estado, entorno, fechas, etiquetas y notas. Conserva historial de cambios, verificación, archivo y restauración.
- Organizaciones con aislamiento de datos y roles Administrador, Técnico y Lector. Las operaciones se autorizan también en el servidor, no solo en la interfaz.
- Ubicaciones estructuradas por país, región, localidad, edificio, planta y espacio; planos de aula, disponibilidad de puestos, traslados e historial.
- Comparador de aulas para el caso ASIR y perfiles reutilizables. El presupuesto orientativo de la demo puede sumar 480 €; muestra los precios introducidos sin ajustar automáticamente el IVA.
- Registro de mantenimiento e intervenciones, garantías, licencias y asignaciones, certificados y avisos de vencimiento. Los certificados se registran manualmente; no se guardan claves privadas ni secretos de activación.
- Importación selectiva de un equipo desde JSON y revisión/importación por lotes CSV. La importación de lotes crea fichas nuevas; no actualiza en bloque las existentes.
- Etiquetas imprimibles con códigos QR que contienen únicamente una ruta protegida del activo.
- Informes y exportación CSV, JSON y Markdown, además de etiquetas imprimibles. La exportación respeta organización y permisos.
- Asistente local basado en reglas para consultas sencillas del inventario o un CSV elegido por el usuario; no envía esos datos a un modelo externo.

Las comparaciones, estimaciones y verificaciones dependen de datos mantenidos por usuarios. El producto no descubre equipos, certifica compatibilidad física, ejecuta mantenimiento ni calcula el IVA.

## Arquitectura y stack

Aplicación monolítica con servidor Node.js y Express, interfaz HTML/CSS/JavaScript sin framework, y PostgreSQL. `pg` gestiona consultas y transacciones; bcrypt protege contraseñas; express-session y connect-pg-simple almacenan sesiones; csv-stringify y Papa Parse procesan informes; qrcode produce etiquetas. Vitest ejecuta pruebas unitarias, Node test cubre integración y recuperación, y Playwright automatiza Chromium. Compose proporciona PostgreSQL local.

El backend obtiene organización y rol de la sesión y de PostgreSQL, vuelve a comprobar permisos al escribir y serializa cambios por organización. El esquema evoluciona con migraciones numeradas en `src/migrations/`; el inicializador las aplica mediante `npm run db:init`.

## Requisitos

Node.js 22 recomendado (mínimo compatible: 18), npm, PostgreSQL 16 y Git. Para levantar PostgreSQL con Compose se necesita Docker Compose o Podman Compose. Playwright requiere Chromium. Para los scripts de copia y recuperación se necesitan `pg_dump`, `pg_restore`, `createdb`, `psql` y `sha256sum`.

## Variables de entorno

Parte de [`.env.example`](.env.example). No contiene credenciales de producción; el valor de `SESSION_SECRET` es deliberadamente un marcador que debe reemplazarse.

| Variable | Uso |
| --- | --- |
| `DATABASE_URL` | Conexión PostgreSQL de la aplicación. |
| `SESSION_SECRET` | Secreto de firma de sesión, único por instalación y de al menos 32 caracteres. |
| `NODE_ENV` | `development` local; `production` en el servicio desplegado. |
| `PORT` | Puerto HTTP, por defecto `3000`. |
| `QR_BASE_URL` | Origen HTTPS que se incorpora en QR de etiquetas definitivas; vacío en local. |
| `TRUSTED_PROXY_CIDRS` | Redes CIDR explícitamente confiables detrás de proxy. Mantener vacío hasta validar la topología real. |
| `TEST_DATABASE_URL` | Opcional: destino separado para las pruebas E2E; debe ser PostgreSQL local de pruebas. |
| `DEMO_DATABASE_URL` | Destino local nuevo `inventario_demo` o `inventario_demo_<sufijo>` para crear datos ficticios. |
| `DEMO_PASSWORD` | Opcional: contraseña de ensayo del seed; si se omite, se genera una aleatoria y se muestra al terminar. |

No subas `.env`, URLs con credenciales, contraseñas, volcados ni claves a Git. En producción, configura los valores en el proveedor. Render genera `SESSION_SECRET`; configura `DATABASE_URL` desde la base asociada. `QR_BASE_URL` debe apuntar al origen público correcto antes de imprimir etiquetas permanentes.

## Instalación local en Linux

Desde la raíz del repositorio:

```bash
docker compose -f compose.yaml up -d
cp .env.example .env
openssl rand -hex 32
```

Pega el resultado de OpenSSL en `SESSION_SECRET` dentro de `.env`. El Compose local publica PostgreSQL solo en `127.0.0.1:5433`; su usuario y contraseña son únicamente para desarrollo. Continúa:

```bash
npm ci
npm run db:init
npm start
```

## Instalación local en Windows

Instala Git, Node.js 22, PostgreSQL 16 y Docker Desktop con Compose, o Podman Desktop con Compose. En PowerShell, desde la raíz del repositorio:

```powershell
docker compose -f compose.yaml up -d
Copy-Item .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Con Podman Desktop, sustituye `docker compose` por `podman compose`.

Sustituye el marcador de `SESSION_SECRET` en `.env` por el valor generado y ejecuta:

```powershell
npm ci
npm run db:init
npm start
```

Abre <http://localhost:3000>. Para ejecutar el recolector, abre PowerShell en `public` y ejecuta `./recolectar-windows.ps1`, de acuerdo con la política de ejecución del centro. El JSON generado se revisa antes de importarlo; no se transmite automáticamente.

## Demostración con datos ficticios

El seed crea una base nueva local y rechaza destinos existentes; no forma parte del arranque normal. Consulta [DEMOSTRACION.md](docs/DEMOSTRACION.md) para el procedimiento completo. En Linux:

```bash
set -a
. ./.env
set +a
export DEMO_DATABASE_URL="${DATABASE_URL%/*}/inventario_demo_ejemplo"
npm run demo:seed
export DATABASE_URL="$DEMO_DATABASE_URL"
export SESSION_SECRET="$(openssl rand -hex 32)"
export LOCAL_ONLY=1 PORT=3009
npm start
```

En PowerShell, desde la raíz, carga `.env` en la sesión, crea la base demo nueva y arranca el servidor:

```powershell
Get-Content .env | Where-Object { $_ -match '^\s*[^#].*=' } | ForEach-Object {
	$key, $value = $_ -split '=', 2
	Set-Item -Path "Env:$($key.Trim())" -Value $value.Trim()
}
$env:DEMO_DATABASE_URL = $env:DATABASE_URL -replace '/[^/]+$', '/inventario_demo_ejemplo'
npm run demo:seed
$env:DATABASE_URL = $env:DEMO_DATABASE_URL
$env:LOCAL_ONLY = '1'
$env:PORT = '3009'
npm start
```

Abre <http://127.0.0.1:3009/login>. El seed contiene 60 equipos distribuidos en tres aulas de 20 puestos y tres cuentas con roles distintos: `admin@demo.example.test`, `tecnico@demo.example.test` y `lector@demo.example.test`. La contraseña de ensayo se imprime al crear el seed, salvo que se haya definido `DEMO_PASSWORD`.

El recorrido está preparado para mostrar 20/20 puestos compatibles en el aula 101, 12/20 en la 102 y 10/20 en la 103; el presupuesto orientativo de la 102 suma 480 € con los precios introducidos; después se revisan mantenimiento/licencias y se descarga el CSV de inventario. Los datos son sintéticos.

## Pruebas

En GitHub Actions, la regresión de producto consta de 81 pruebas aprobadas: 10 de cliente, 33 de servidor, 7 de integración y 31 Playwright. La suite local completa consta de 82 aprobadas, incluidas las mismas 81 y una prueba de copia/restauración PostgreSQL que no se ejecuta en Actions.

Para repetirlas localmente, inicia una instancia PostgreSQL aislada y configura `DATABASE_URL`/`TEST_DATABASE_URL` para las bases de prueba. No apuntes las pruebas a datos de producción:

```bash
npm ci
npx playwright install chromium
npm run test:cliente
npm run test:servidor
npm run test:integracion
npm run test:e2e
npm run test:recuperacion
```

`npm run test:e2e` inicializa `inventario_test` y lanza Playwright en el puerto `3001`. La prueba de recuperación requiere herramientas PostgreSQL de cliente. Las bases creadas por las pruebas pueden permanecer en el servidor local.

## Render y ciclo de vida de PostgreSQL

`render.yaml` describe un servicio web Node.js y PostgreSQL 16 en el plan gratuito, con despliegue automático configurado desde `main`. **La aplicación y la base de producción no están verificadas ni se consideran desplegadas por el hecho de que exista este Blueprint.** No ejecutes el Blueprint ni publiques en `main` sin autorización explícita. Antes de activar el servicio, valida HTTPS, proxies de confianza, migraciones, backups, permisos y recuperación.

**Aviso de caducidad:** la base PostgreSQL gratuita de Render caduca a los 30 días según el plan gratuito y puede dejar de estar disponible/eliminar sus datos. No la uses como almacenamiento permanente. Antes de la fecha límite, guarda y verifica un backup completo fuera de Render. Para recrearla tras caducar: crea una base PostgreSQL nueva, detén temporalmente el servicio web antes de que inicialice el destino vacío y restaura el dump en esa base nueva con `pg_restore`; después actualiza `DATABASE_URL`, arranca el servicio y verifica que `npm run db:init` reconoce las migraciones restauradas. Restaura primero en una base de ensayo y no ejecutes `pg_restore` sobre una base ya inicializada o con datos. Si no existe un backup previo, no se puede recuperar automáticamente el contenido de la base caducada; habrá que regenerar los datos o restaurar una copia externa. Revisa el plazo y las condiciones vigentes del proveedor antes de operar.

## Copias de seguridad y restauracion

Los scripts usan variables estándar de libpq (`PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE` y autenticación local protegida por `.pgpass` o el gestor de credenciales). Ejecuta el backup en un directorio privado que no esté dentro del repositorio:

```bash
export PGDATABASE=inventario
bash scripts/copia.sh /ruta/privada
```

El script crea un dump custom, excluye únicamente los datos de la tabla de sesiones, valida que `pg_restore` pueda leerlo y genera un `.sha256`. Para un ensayo de restauración en una base nueva cuyo nombre empiece por `ensayo_`:

```bash
bash scripts/restaurar.sh /ruta/privada/inventario-XXXXXXXX.dump ensayo_asir
```

Verifica el checksum, los recuentos y una muestra de usuarios, activos e historial antes de aceptar la copia. La restauración no sobrescribe una base existente y las sesiones no se restauran. Protege y cifra los dumps: contienen datos personales y hashes de contraseñas. Conserva una copia separada de la infraestructura donde se ejecuta la aplicación.