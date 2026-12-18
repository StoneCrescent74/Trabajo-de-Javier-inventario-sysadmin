# Defensa de Inventario SysAdmin

## Guion funcional de cinco minutos

Preparación: inicia la base local recién creada siguiendo [DEMOSTRACION.md](DEMOSTRACION.md), abre `http://127.0.0.1:3009/login` y ten a mano la contraseña que imprimió `npm run demo:seed`. La demo es sintética; no uses cuentas ni datos reales. El recorrido recomendado para la defensa del **12 de enero** está diseñado para no modificar datos antes de mostrar el comparador.

### 0:00–0:40 | Organización y roles

1. Entra como `admin@demo.example.test`. Muestra en el dashboard el inventario de 60 equipos y la organización de demostración.
2. Explica que Administrador gestiona usuarios, organización, ubicaciones, archivo y operaciones; Técnico mantiene fichas, traslados e intervenciones; Lector consulta y exporta.
3. Cierra sesión y repite el acceso con `tecnico@demo.example.test` y `lector@demo.example.test`. Muestra que la interfaz cambia y que el servidor vuelve a validar cada permiso; las peticiones sin permiso responden `403`.

### 0:40–1:30 | Aulas y planos

1. Vuelve a Administrador y abre **Ubicaciones**. Hay tres aulas, cada una con un plano de 4 × 5 y veinte puestos.
2. Señala la ocupación y explica que el puesto pertenece a la ubicación y que PostgreSQL evita asignaciones duplicadas. El historial conserva autor y traslados.

### 1:30–2:30 | Comparador ASIR

1. Abre **Preparación → Comparar aulas** y carga **Caso ASIR**.
2. Presenta el resultado: aula 101, **20/20** puestos compatibles; aula 102, **12/20** (ocho requieren ampliación); aula 103, **10/20** (diez están pendientes de datos o verificación).
3. Aclara que el resultado se calcula con requisitos y fichas registradas. El equipo no se inspecciona automáticamente y una verificación caducada puede cambiar el informe.

### 2:30–3:20 | Presupuesto

1. En aula 102 introduce 25 € por ampliación de RAM y 70 € por disco.
2. Muestra el total orientativo de **480 €**: ocho ampliaciones × 25 € y cuatro discos × 70 €.
3. Explica que es una estimación por categorías con precios introducidos; no valida compatibilidad física, no representa una factura y no ajusta automáticamente el IVA. Descarga el CSV del presupuesto si hay tiempo.

### 3:20–4:20 | Mantenimiento y licencias

1. Abre **Operaciones → Mantenimiento** y muestra los estados, prioridades e historial de una intervención ficticia.
2. Consulta licencias y asignaciones, y después garantías/certificados con sus vencimientos. Las licencias y certificados son registros administrativos; no almacenan claves privadas ni realizan comprobaciones externas.
3. Indica que una intervención fuera de servicio puede poner un activo en mantenimiento y que el historial guarda autor y acción.

### 4:20–5:00 | Exportación y cierre

1. Abre **Informes** o **Equipos** y descarga el CSV de inventario. La demo genera 60 filas de activos.
2. Cierra con el aislamiento por organización, los tres niveles RBAC, migraciones PostgreSQL y el historial auditable. Menciona las pruebas: 81 en GitHub Actions y 82 en la ejecución local que incluye recuperación.

## Explicación técnica para preguntas

- **Aislamiento:** la organización se deriva de la membresía asociada a la sesión. Las consultas filtran por organización y las escrituras vuelven a revisar rol dentro de una transacción serializada.
- **Datos y trazabilidad:** `activos` tiene identidad estable y versión; triggers PostgreSQL escriben instantáneas JSONB en `historial`. Intervenciones, licencias, asignaciones y certificados tienen auditoría operativa.
- **Puestos:** ubicaciones normalizadas guardan dimensiones y número inicial. Restricciones, claves compuestas y triggers validan puesto, organización y anfitrión. Las máquinas virtuales no ocupan puestos físicos.
- **Unicidad:** código de inventario tiene índice único parcial normalizado por organización. Nombre, IP y series fiables se validan en la aplicación bajo bloqueo; no se imponen como claves SQL y se conservan duplicados históricos.
- **Importación:** JSON aplica campos técnicos seleccionados tras revisión firmada y control de versión; CSV masivo valida y confirma altas nuevas sin actualizar fichas existentes.
- **Exportación:** los informes se construyen en servidor sobre datos vigentes y respetan permisos. CSV tiene protección de fórmulas; JSON y Markdown contienen campos de informe.
- **Recuperación:** `scripts/copia.sh` genera dump custom y checksum; `scripts/restaurar.sh` restaura solo en una base nueva `ensayo_*`. Se excluyen filas de sesión. El CSV no sustituye al backup.

## Preguntas que conviene responder con límites claros

- ¿Es un despliegue de producción? No: existe un Blueprint Render, pero el entorno real no se ha verificado.
- ¿Render gratuito es permanente? No: la base PostgreSQL gratuita caduca a los 30 días. Hace falta un backup externo verificado y una restauración ensayada.
- ¿El presupuesto incluye IVA? No. Se presenta la suma de precios introducidos sin ajustar automáticamente el IVA.
- ¿El comparador prueba cada equipo? No. Usa mediciones y verificaciones registradas; no ejecuta pruebas de hardware ni detecta dispositivos.
- ¿El CSV recupera la aplicación? No. Para relaciones, historial y auditoría se requiere backup PostgreSQL.
- ¿La IA genera decisiones? Copilot asistió en iteraciones de implementación y revisión; el sistema de consulta local funciona con reglas explícitas. Las decisiones del producto y la aceptación de cambios se verificaron con código y pruebas.

Consulta la [guía técnica](tecnica.md) para el modelo, la matriz RBAC, los endpoints y el historial de refactorizaciones; y la [guía de entrega](entrega.md) para repetir la demo y la recuperación.