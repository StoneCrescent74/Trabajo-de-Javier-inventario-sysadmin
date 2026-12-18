# Demostración local de Inventario SysAdmin

Este seed es opcional, genera datos ficticios y utiliza las migraciones existentes. Crea una base nueva con nombre inventario_demo o inventario_demo_<sufijo>. Rechaza un destino existente, conexiones que no sean locales y el entorno de producción. No se integra en el inicio normal de la aplicación.

## Crear una demostración nueva en Linux Mint

Desde el repositorio, con PostgreSQL 16 local arrancado y una cuenta PostgreSQL que pueda crear bases, ejecuta npm ci si todavía no has instalado las dependencias.

```bash
export NODE_ENV=development
export DEMO_DATABASE_URL=postgres://fase2@127.0.0.1:55441/inventario_demo_ejemplo
npm run demo:seed
```

La URL corresponde a la instancia temporal de este proyecto. En otra instalación, adapta usuario, contraseña y puerto a PostgreSQL local. El sufijo debe identificar una base que aún no exista. La contraseña ficticia común se genera y se muestra al terminar. Puedes definir DEMO_PASSWORD antes del seed para utilizar una contraseña conocida de ensayo. No la reutilices en cuentas reales.

Para abrir la demostración, utiliza la misma URL de la base recién creada.

```bash
export DATABASE_URL="$DEMO_DATABASE_URL"
export SESSION_SECRET="$(openssl rand -hex 32)"
export LOCAL_ONLY=1 PORT=3009
npm start
```

Abre http://127.0.0.1:3009/login. Detén el servidor con Ctrl+C cuando termines.

| Cuenta ficticia | Rol |
| --- | --- |
| admin@demo.example.test | Administrador |
| tecnico@demo.example.test | Técnico |
| lector@demo.example.test | Lector |

## Recorrido del profesor

- Inicia sesión con Administrador y abre el dashboard. Hay 60 equipos, 58 activos, 2 en mantenimiento y 10 pendientes de revisión.
- Abre Ubicaciones. Las tres aulas tienen planos de 4 filas y 5 columnas, con puestos ocupados.
- En Preparación, pulsa Cargar caso ASIR y compara. El aula 101 tiene 20 puestos compatibles. El aula 102 tiene 12 compatibles y 8 que necesitan ampliaciones. El aula 103 tiene 10 compatibles y 10 pendientes de datos o verificación.
- En el presupuesto del aula 102, introduce 25 € para RAM y 70 € para disco. El resultado orientativo es 480 € (8 ampliaciones de RAM y 4 discos). El programa utiliza los importes introducidos sin ajustar IVA. Descarga el CSV.
- En Equipos, exporta el inventario CSV de 60 filas. Consulta licencias, garantías, certificados e intervenciones.
- Cierra sesión y repite la consulta con Técnico y Lector para mostrar las diferencias de permisos.

Los nombres de equipos, identificadores, direcciones reservadas para documentación, licencias y certificados representan ejemplos. Las fechas relativas al día de la generación permiten mostrar vencimientos y verificaciones vigentes al crear una nueva demostración. Si dejas pasar más de 90 días sin verificar los equipos, los resultados del comparador cambian legítimamente. Puedes crear otra base con sufijo diferente.

## Base verificada en este equipo

La base inventario_demo_91b se creó en PostgreSQL 16 local en el puerto 55441. Se verificaron los tres accesos con Chromium, los indicadores del dashboard, el caso ASIR, el cálculo y CSV del presupuesto y las 60 filas del CSV del inventario. La segunda ejecución del seed rechazó el nombre existente. El primer intento encontró una ambigüedad de tipo en las fechas relativas; se corrigió con conversiones explícitas y se conservó la base inicial de ensayo sin datos de demostración.

## Publicación posterior

En el repositorio local actual, cuando dispongas de credenciales de escritura:

```bash
cd "/home/usuario/Documents/Codex/2026-12-17/instrucciones-de-continuidad-del-proyecto-este/work/inventario"
git status --short --branch
git switch fase-9-documentacion
git push --dry-run origin fase-9-documentacion
git push -u origin fase-9-documentacion
```

Con GitHub CLI, si hace falta autenticar Git, ejecuta gh auth login y gh auth setup-git previamente. Los comandos publican exclusivamente la rama de trabajo y conservan sus commits.
