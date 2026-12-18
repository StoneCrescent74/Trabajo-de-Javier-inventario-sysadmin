# Revisión final de Inventario SysAdmin

## Estado

Inventario SysAdmin es una aplicación web multiusuario para inventariar activos por organización, gestionar ubicaciones y planos, conservar historial, comparar aulas y registrar mantenimiento, licencias, garantías y certificados. Incluye importación JSON/CSV, etiquetas QR y exportación CSV/JSON/Markdown.

La evolución funcional está cerrada tras nueve fases. El commit `6b14c29` fija Ubuntu 24.04 para CI y documenta la demo; el seed opcional crea localmente 60 activos, tres aulas y tres roles. La última regresión completa local documentada es de 82 aprobadas. GitHub Actions ejecuta 81: la prueba de recuperación PostgreSQL se ejecuta por separado en local. El despliegue Render no está verificado y no debe describirse como producción activa.

## Evidencia y registro de iteraciones

La aplicación y la documentación evolucionaron en incrementos revisables, con pruebas sobre PostgreSQL 16 y Chromium. Git conserva implementaciones y refactorizaciones por fase:

| Área | Iteraciones representativas | Resultado |
| --- | --- | --- |
| Organizaciones y permisos | `46ca788`, `1e9ce9b`, `5bd2540` | Separación multi-organización, roles, aislamiento y control de versión. |
| Ubicaciones y comparador | `9473d3e`, `acb809c`, `1cd8b56`, `d5c0751` | Módulos de ubicación, planos, traslados y preparación; API separada por dominio. |
| Operaciones e informes | `9f05112`, `842b4a9`, `dad12f3`, `4a66f68` | Modelo de operaciones, costes, exportaciones e informes reutilizables. |
| Importación, interfaz y CI | `e3e91d9`, `792d475`, `9057c07`, `1e40319` | Revisión JSON/CSV, panel, refactor de rutas e integración de CI. |
| Auditoría | `7ac3bd9`, `346c981`, `393c9d6`, `8a0b8fa` | Dependencias, recuperación, concurrencia, sincronización de roles y proxy de confianza. |
| Cierre | `3f3fb48`, `6b14c29` | Demo reproducible y corrección de runner Ubuntu para instalación de Chromium. |

GitHub Copilot se utilizó como apoyo iterativo en Visual Studio Code. Las propuestas se contrastaron con el código, pruebas unitarias, integración, E2E y verificaciones de recuperación. Los commits identifican cambios y comprobaciones; la autoría asistida no se presenta como sustituto de revisión técnica ni como prueba automática de corrección.

## Alcance verificado

- Tres roles con autorización aplicada por el servidor y aislamiento por organización.
- PostgreSQL con migraciones 001–008, historial de activos y operaciones, y relaciones de ubicación/licencias bajo restricciones.
- Comparador ASIR local: aulas con 20/20, 12/20 y 10/20 resultados compatibles; la última aula mantiene diez casos pendientes de datos/verificación.
- Presupuesto reproducible de 480 € para ocho ampliaciones de RAM y cuatro discos con los importes de demo, sin ajuste automático de IVA.
- Seeds ficticios y procedimientos de backup/restore, sin usar datos de producción.
- CI: 10 pruebas cliente, 33 servidor, 7 integración y 31 Playwright, 81 total. Regresión local: las mismas 81 más una prueba de recuperación, 82 total.

Las cifras de CI deben leerse contra el run correspondiente al commit que se presenta. La prueba de recuperación local requiere utilidades de PostgreSQL y no forma parte del workflow de GitHub Actions.

## Riesgos y límites pendientes

| Prioridad | Riesgo o límite | Acción recomendada |
| --- | --- | --- |
| Alta | Render no está desplegado/verificado y su PostgreSQL gratuito caduca a los 30 días. | No publicar sin autorización; confirmar plan vigente, backups externos, restauración ensayada, HTTPS, `DATABASE_URL` y topología de proxy. |
| Alta | La precisión del comparador, avisos y renovaciones depende de datos y verificaciones manuales. | Designar responsables de mantenimiento de datos y revisar incertidumbres antes de compras o cambios operativos. |
| Media | Código tiene unicidad SQL parcial; nombre, IP y serie se validan en aplicación. | Mantener escrituras exclusivamente por la API; si se habilitan integraciones SQL externas, definir controles transaccionales equivalentes. |
| Media | Se midió en PostgreSQL local y Chromium, no bajo carga de producción. Firefox/WebKit y dispositivos físicos no quedaron verificados. | Ejecutar una matriz de navegadores y pruebas de capacidad acordes al entorno aprobado. |
| Media | El presupuesto es indicativo, no comprueba compatibilidad física ni ajusta IVA. | Revisar especificaciones y condiciones fiscales fuera de la aplicación antes de autorizar una compra. |
| Media | Backups contienen datos y hashes; las sesiones se excluyen deliberadamente. | Cifrar, restringir acceso, conservar copias separadas y repetir restauraciones tras cambios de esquema. |

## Recomendación de operación

La siguiente acción no es añadir funciones: es obtener autorización para el entorno objetivo y ensayar el ciclo de vida completo de datos con una copia restaurable. Antes de usar datos reales, definir quién administra altas y roles, quién revisa las fichas y cómo se monitorizan backups, vencimientos y actualizaciones de dependencias. El blueprint por sí solo no constituye despliegue ni respaldo.

Para la presentación, usa la [demostración local](DEMOSTRACION.md) y el [guion de defensa de cinco minutos](defensa.md). La [documentación técnica](tecnica.md) contiene el esquema actual, matriz RBAC, grupos de endpoints y refactorizaciones; el [README](../README.md) contiene instalación, pruebas y Render.