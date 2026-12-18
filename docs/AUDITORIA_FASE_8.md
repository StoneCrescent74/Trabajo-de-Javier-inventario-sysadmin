# Auditoría de Inventario SysAdmin — Fase 8

Proyecto académico de segundo de ASIR. Rama fase-8-auditoria, basada en la Fase 7 (362e3ad).

## Subfase 8.1 — Permisos y dependencias

Se verificó el aislamiento de organizaciones, roles, importaciones, exportaciones, QR, historial y restauraciones. La API reevaluaba el rol en cada petición y dentro de las transacciones de escritura. La interfaz podía conservar controles del rol anterior.

npm audit detectó dos entradas críticas de desarrollo (Vitest y Tinypool) y una moderada (@vitest/mocker). Se actualizó Vitest a 5.1.2 y la auditoría posterior notificó cero entradas. La auditoría de producción también notificó cero. No se usó npm audit fix --force. La ejecución local aprobó 76 pruebas.

## Subfase 8.2 — Integridad y recuperación

Las migraciones se ejecutaron sobre una base vacía y otra con datos ficticios previos, verificando la repetición sin duplicar registros. Se comprobaron restricciones, claves foráneas e índices válidos, asignaciones simultáneas, conflictos de versión, límites de licencias y reversión de traslados inválidos. El recorrido de alta, ubicación, traslado, verificación, historial y exportación quedó cubierto.

Se ejecutaron scripts/copia.sh y scripts/restaurar.sh en bases nuevas con datos sintéticos. Se compararon diez tablas completas, incluyendo organizaciones, miembros, activos, historial, licencias e intervenciones. Se comprobó una inserción posterior y se rechazó restaurar sobre la misma base existente. Las sesiones se excluyen deliberadamente de la copia. Se aprobaron 79 pruebas.

## Subfase 8.3 — Rendimiento y adaptación

PostgreSQL 16 local y Chromium, cinco mediciones por escenario. Valores expresados en medianas de milisegundos.

| Activos | Dashboard | Inventario | Búsqueda | Filtro | Paginación | Comparador API | CSV API |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 78 | 66 | 50 | 44 | 113 | 5 | 7 |
| 500 | 183 | 150 | 144 | 126 | 176 | 9 | 10 |
| 1000 | 297 | 253 | 250 | 229 | 267 | 10 | 17 |

Dashboard e inventario incluyen navegación y espera de contenido. Búsqueda, filtro y paginación incluyen aplicación y vuelta al estado inicial. Comparador y CSV miden petición y lectura de respuesta. Los datos corresponden a ubicaciones sin plano y no representan carga simultánea ni rendimiento de producción. No se justificó una refactorización de rendimiento.

Se comprobaron seis tamaños de pantalla (1920×1080, 1366×768, 1280×720, 768×1024, 390×844 y 360×800). Las pruebas verificaron ausencia de desplazamiento horizontal global y navegación por teclado. Firefox instalado no se pudo iniciar mediante Playwright. WebKit carecía de ejecutable. Se aprobaron 80 pruebas de regresión y una medición independiente. Se diferenció 401 de 403 y se actualizó el rol visible tras consultar la membresía, aunque se perdía el borrador al recargar.

## Subfase 8.4 — Seguridad e integridad

| Hallazgo | Gravedad | Corrección o decisión |
| --- | --- | --- |
| Confianza por número de saltos de proxy sin verificar topología | Alta potencial en despliegue | Confianza desactivada por defecto. Se permite configurar exclusivamente IP y CIDR explícitos mediante TRUSTED_PROXY_CIDRS, rechazando comodines y prefijos cero. |
| Recarga al cambiar rol pierde borrador | Media | Se conserva temporalmente la edición de un activo consultable dentro de la misma cuenta y organización. Se recupera tras recargar, con aviso y campos deshabilitados si el usuario pasa a Lector. |
| Acciones secundarias ocupan espacio y tipo Servidor preseleccionado | Baja | Menú nativo desplegable, tipo obligatorio sin preselección, filtros avanzados, paginación 25/50/100 (se conserva 12) y columnas separadas. |
| Dudas sobre IVA de presupuesto | Baja | Se indica que el cálculo suma los precios introducidos sin ajustar IVA. |

Se revisaron las plantillas y JavaScript en busca de innerHTML. No se encontraron usos en public o src. La etiqueta QR usa escape de texto, las consultas están parametrizadas y el login regenera el identificador de sesión. Se verifican cookies HttpOnly/SameSite=Lax en local, cambio de identificador al volver a autenticar y rate limit resistente a cambios de X-Forwarded-For enviados por el cliente local. Secure sigue configurado en producción.

Se revisaron los blobs versionados de las ramas locales y sus antecesores (312 blobs antes de los cambios de 8.4), mediante patrones de claves privadas, tokens de proveedores, conexiones con usuario/contraseña y asignaciones de secretos. Las coincidencias de conexión correspondían a ejemplos locales y CI. Las demás correspondían a marcadores, datos sintéticos de pruebas y variables de importación. No se detectaron credenciales de producción ni claves privadas en el alcance revisado. Una búsqueda por patrones no acredita la ausencia de todo secreto posible.

PostgreSQL conserva el índice único parcial de código de inventario por organización y sin distinción de mayúsculas. Se comprobó que la API recorta el código, rechaza duplicados dentro de la organización y acepta el mismo código en una distinta. Las series fiables se normalizan y comprueban bajo bloqueo de organización, las genéricas quedan excluidas de esa comprobación. Se mantienen los controles existentes de nombres e IP por organización y activos no archivados. No se crean restricciones globales ni se agregan migraciones sin evidencia de necesidad.

## Verificaciones pendientes para un despliegue autorizado

Antes de usar Render, comprobar los proxies y CIDR reales, cómo sobrescriben o añaden X-Forwarded-For y X-Forwarded-Proto, y que no existe un camino directo que eluda el límite. Configurar TRUSTED_PROXY_CIDRS con los valores confirmados, verificar que req.ip corresponde al cliente, hacer pruebas de cabeceras falsificadas, comprobar HTTPS y cookies Secure y confirmar el origen público usado en las escrituras. La aplicación mantiene una sola instancia y el limitador en memoria. Reinicios o múltiples réplicas requieren reevaluar el límite. No se ha desplegado.

Referencias de configuración:
- [Express detrás de proxies](https://expressjs.com/en/guide/behind-proxies/)
- [Protección de Render y cabeceras reenviadas](https://render.com/articles/how-render-handles-ddos-attacks)
- [Express session](https://expressjs.com/en/resources/middleware/session/)

También están pendientes una ejecución real de GitHub Actions, verificación nativa del recolector Windows, impresión física y escaneo con teléfono, lectores de pantalla y dispositivos físicos. Firefox y WebKit siguen pendientes por limitaciones de entorno. El rendimiento de grandes planos y cargas concurrentes no se ha medido.

## Publicación posterior desde Linux Mint

Ejecutar en el repositorio local actual cuando la publicación esté autorizada y exista acceso de escritura. El remoto origin está configurado. Los comandos conservan los commits de la rama y no tocan main.

```bash
cd "/home/usuario/Documents/Codex/2026-12-17/instrucciones-de-continuidad-del-proyecto-este/work/inventario"
git status --short --branch
git switch fase-8-auditoria
git log -1 --oneline
git remote -v
git push --dry-run origin fase-8-auditoria
git push -u origin fase-8-auditoria
```

Si se usa GitHub CLI, autenticar previamente con gh auth login y gh auth setup-git. Si se usa otra credencial de Git, configurarla localmente mediante el mecanismo de autenticación autorizado. No registrar tokens en los comandos ni en archivos del repositorio.

## Resultado final de pruebas

PostgreSQL 16.16 local y Chromium, Vitest 5.1.2. Se ejecutó la suite completa con los cambios de seguridad e interfaz. La integración se repitió tras añadir el caso de código de inventario y serie fiable.

| Suite | Aprobadas | Fallidas | Omitidas |
| --- | ---: | ---: | ---: |
| Cliente | 10 | 0 | 0 |
| Servidor | 33 | 0 | 0 |
| Integración | 7 | 0 | 0 |
| Recuperación | 1 | 0 | 0 |
| Playwright | 31 | 0 | 0 |
| Total de pruebas únicas | 82 | 0 | 0 |

Se preservan las 80 pruebas de la subfase anterior. Las pruebas de navegador se ajustaron a las acciones desplegables y al tipo de equipo obligatorio. Se ampliaron las comprobaciones de paginación, sesión, cabeceras reenviadas y mantenimiento del borrador. El caso nuevo de integración y el caso nuevo unitario completan las 82 pruebas únicas.

Se revisaron capturas del inventario, ficha, presupuesto y cambio de rol. Las evidencias de la subfase 8.4 se guardan fuera del repositorio en ../../outputs/fase-8-4. Se conserva el registro de la suite completa y la integración ampliada. La prueba de medición independiente de la subfase 8.3 no se añade a la cuenta de regresión de 8.4.
