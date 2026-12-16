# Defensa de Inventario SysAdmin

**Caso práctico.** Antes de instalar un entorno de virtualización, queremos localizar los PC con 8 GB, comparar dos aulas y justificar qué equipos recibieron memoria. Usad una cuenta de demostración. El [mapa de archivos y rutas](tecnica.md) complementa este guion.

## 1. Infraestructura y acceso

- `compose.yaml` configura PostgreSQL y su volumen. `.env.example` indica los valores que espera `src/config.js`. El secreto firma la cookie. Guardad los valores reales en el entorno. `.gitignore` evita incorporar secretos y resultados locales. `package.json` define comandos y dependencias y el archivo de bloqueo fija las versiones para npm ci.
- Desde `public/index.html` se llega a registro o login. Los formularios HTML envían POST. `public/forms.js` traduce parámetros de la URL a mensajes. El servidor decide si concede acceso.
- En `src/server.js`, el registro calcula el hash con bcrypt e inserta correo y hash en usuarios. UNIQUE evita duplicados. El login busca id y hash por correo, compara la contraseña y regenera la sesión. connect-pg-simple guarda la sesión en PostgreSQL. Al cerrar sesión se destruye y se limpia la cookie.
- `requireAuthentication` comprueba la sesión antes de servir `src/views/inventario.html` o consultar la API. La vista está fuera de public para impedir que el servidor estático la entregue directamente.

**¿Qué pasa si cambio el ID en la URL?** La sesión identifica al propietario. UPDATE y archivo exigen coincidencia de id y usuario_id. Si ninguna fila coincide devuelven 404. La consulta del historial comprueba el propietario mediante JOIN y devuelve una lista vacía si no coincide.

## 2. Modelo y escritura

- `initializeDatabase` en `src/db-init.js` prueba la conexión con SELECT 1, crea las tablas si faltan e indexa la caducidad de sesiones y el propietario de activos. Ejecuta `ampliacion.sql` como un bloque. ALTER amplía los tipos y añade columnas. Se sustituyen la restricción de tipo y el disparador sin vaciar tablas. Los equipos antiguos quedan con detalles desconocidos.
- `validateAsset` comprueba IP con isIP, tipos, estados y campos obligatorios. `validateDetails` limita longitudes, comprueba RAM, acepta ubicaciones parciales y separa cada línea por la barra vertical. Ordenar las instalaciones evita diferencias por el orden de entrada.
- POST toma usuario_id de la sesión. INSERT recibe los cinco datos originales y después los campos en el orden de extraFields. Los marcadores $1, $2 y siguientes separan datos de SQL. NULLIF convierte cadenas vacías en NULL y el cast convierte la RAM en entero. RETURNING devuelve la ficha sin otra consulta.
- PUT comprueba el identificador con parseAssetId. UPDATE modifica la fila existente. En cada CASE, un parámetro omitido conserva el valor y una cadena vacía lo limpia. Si añadís un campo, revisad el orden de extraFields y de los parámetros en ambas consultas.
- `registrar_cambio` se ejecuta tras insertar o actualizar. OLD y NEW son las filas anterior y nueva. IS DISTINCT FROM detecta cambios incluso con NULL. El disparador inserta ambas instantáneas en historial dentro de la misma transacción. Si falla el registro, también falla la escritura. DELETE ejecuta UPDATE archivado=true y devuelve 204. El historial sigue accesible por API con el ID propio.

**¿Por qué no usar la IP o la serie como clave?** DHCP puede cambiar la IP y una máquina virtual puede carecer de serie. El ID permanece estable al trasladar o ampliar. La serie se puede buscar y no se exige que sea única.

## 3. Interfaz y análisis

- `public/inventario.js` carga JSON con loadAssets. El SELECT limita por usuario, excluye archivados, admite estado opcional y ordena por id descendente. host extrae la dirección de INET sin prefijo. fillLocations recoge destinos ocupados sin repetirlos. Elegir uno copia sus tres valores al formulario.
- Al editar, el manejador de la tabla busca la ficha actual por ID y rellena los controles. FormData se convierte a JSON y editingAssetId decide entre POST y PUT. resetAssetForm vuelve al alta. setFormMessage muestra errores. Tras guardar se vuelve a consultar el servidor.
- refresh recoge criterios y llama a filterAssets en `public/asset-filters.js`. matches busca fragmentos sin distinguir mayúsculas. roomName forma la ruta y hardware reúne los componentes. Los filtros se combinan con AND. Buscar 8 es una coincidencia textual, no una comparación numérica.
- renderAssets limpia la tabla y crea filas con appendCell y createActionButton. textContent muestra los valores como texto. `public/styles.css` adapta la cuadrícula a pantallas estrechas.
- groupRooms usa un Map por destino y otro por configuración. Cada barra representa la fracción de equipos visibles en ese espacio. El perfil sigue el orden marca, modelo, CPU, RAM, GPU, discos, SO y software. Un guion indica dato desconocido. Serie, nombre e IP identificarían individuos y por eso se excluyen.
- showHistory pide los eventos. El JOIN enlaza activo_id con activos.id y ORDER BY h.id DESC presenta primero la última entrada. El índice compuesto facilita esa lectura. describeChange compara campos y presenta fecha y valores de origen y destino.

**¿Cómo detectar un aula heterogénea?** Quitad los filtros y abrid la distribución. Dos perfiles en una sala indican diferencias en los datos registrados. Revisad los valores desconocidos antes de decidir una compra.

## 4. Exportación, pruebas y demostración

El botón pide el inventario propio completo sin archivados. El SELECT conserva el alias ip. escapeFormulaAfterWhitespace protege prefijos de fórmula tras espacios y escape_formulas cubre prefijos directos. csv-stringify entrecomilla celdas con comas o saltos de línea. El navegador verifica el tipo de respuesta, crea un enlace temporal al Blob y libera su URL. Importad el CSV como UTF-8 con separador coma.

1. Registrad PC01 y PC02 en Norte / 0 / 101 con 8 GB. Usad el selector para reutilizar la sala. Añadid PC03 con 16 GB en Norte / 0 / 102. Indicad Firefox | 128 en los tres.
2. Comparad los recuentos y filtrad por Linux y 8 GB. Quitad los filtros. Editad PC01, elegid 102 y cambiad la RAM a 16.
3. Mostrad el historial de PC01 y verificad los dos cambios. Descargad el CSV y localizad su ID. La distribución debería mostrar un equipo en 101 y dos en 102.
4. Ejecutad `npm run test:cliente`, `npm run test:servidor` y `npm run test:e2e`. Las pruebas unitarias de tests/unit ejercitan filtros, agrupación y validación. En tests/e2e/inventario.spec.js los ayudantes crean cuentas únicas, inician sesión y dan de alta equipos. Playwright prueba persistencia, permisos, CSV, traslado, historial y reutilización de salas.
5. `src/test-db-init.js` usa getDatabaseUrls para verificar destino y credenciales. createTestDatabase consulta pg_database y crea inventario_test solo si falta. main aplica el mismo esquema. `playwright.config.js` inicia Express en el puerto 3001 con esa base y Chromium.

**¿Qué limitaciones defenderíais?** La captura es manual. Las ubicaciones se deducen de las fichas y no aparecen salas vacías. Un error ortográfico puede dividir un aula. El software es texto estructurado. Para gestionar licencias o renombrar aulas en bloque convendría separar ubicaciones, programas e instalaciones mediante claves externas. Para muchos miles de equipos trasladaríamos filtros y paginación al servidor. Las instantáneas ocupan espacio y un administrador de base de datos puede modificarlas. Dos ediciones simultáneas pueden sobrescribirse aunque ambas queden registradas.

## Demostración adicional del asistente

En el panel Asistente, preguntad «resumen» y luego «menos de 16 GB». Descargad el inventario, abrid el CSV desde el panel y buscad «buscar Firefox». Mostrad el nombre de la fuente y pulsad el botón para borrar la conversación. La consulta siguiente volverá a usar el inventario completo.

En `public/asistente.js`, onchange lee el archivo con File.text y Papa Parse separa filas y columnas respetando comillas y saltos de línea. Express sirve la biblioteca desde una ruta fija. El archivo queda en memoria en el navegador. El formulario llama a answer, que reconoce patrones y filtra las filas. message presenta texto sin interpretar HTML. resetChat borra el diálogo y descarta el archivo.

**¿Cómo evita inventar resultados?** Aplica reglas explícitas. El umbral de RAM solo cuenta valores positivos conocidos. Una consulta no reconocida devuelve ejemplos. Admite una consulta simple cada vez, sin combinar condiciones ni recordar preguntas anteriores. El CSV es de consulta y nunca escribe en PostgreSQL.

## Prueba de ubicación geográfica

Escribid E, seleccionad España, Andalucía y Sevilla. Guardad la ficha, reutilizad la ubicación y cambiad el país a Portugal. Explicad por qué se limpian la región y localidad anteriores. Las sugerencias proceden de una copia local de GeoNames. El servidor entrega la lista por país y el navegador filtra las localidades, sin compartir las pulsaciones con un proveedor externo. Véase [funciones y rutas](tecnica.md#autocompletado-geográfico).
