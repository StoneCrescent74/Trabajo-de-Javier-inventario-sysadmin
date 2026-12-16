# Inventario SysAdmin · Informe para revisión externa

> Revisión histórica anterior a la entrega. La [guía actual](entrega.md) sustituye las prioridades y limitaciones que ya se han resuelto.


**Proyecto de cuatro estudiantes de ASIR.** El profesor consideró demasiado básica la primera versión, que permitía registrar servidores y máquinas virtuales con nombre, IP, sistema operativo y estado. Pidió mayor utilidad para un administrador real y una defensa que demuestre comprensión del código. Queremos conservar la sencillez y justificar cada decisión.

[Aplicación de demostración](https://inventario-sysadmin-asir.onrender.com/) · [Código de la rama ampliacion-asir](https://github.com/StoneCrescent74/Trabajo-de-Javier-inventario-sysadmin/tree/ampliacion-asir) · [Guía técnica](tecnica.md) · [Guion de defensa](defensa.md)

## Qué decisión permite tomar

Un profesor pide un aula donde todo el alumnado pueda ejecutar máquinas virtuales. El técnico necesita identificar qué puestos están disponibles, qué equipos requieren una ampliación y si todos tienen instalada la misma versión de VirtualBox. La aplicación centraliza las fichas para que pueda decidir qué mover o actualizar y comprobar después lo que cambió. También sirve para oficinas y particulares, que pueden omitir toda la ubicación.

## Recorrido de una intervención

1. **Localizar.** Buscar por nombre o IP y combinar estado, ubicación, hardware, número de serie, sistema operativo y programa o versión. Los filtros de texto buscan fragmentos. La disponibilidad real depende de que alguien actualice las fichas.
2. **Comparar.** Abrir distribución por ubicación. Cada barra representa una proporción de los equipos visibles. Debajo se agrupan modelos, CPU, RAM, GPU, almacenamiento, sistema operativo y software iguales. El número de perfiles distintos ayuda a detectar aulas heterogéneas. Una barra grande indica más equipos, no mejor rendimiento.
3. **Diagnosticar.** El asistente local admite consultas sencillas como «menos de 16 GB» o «buscar Firefox» sobre el inventario completo o un CSV externo de hasta 1 MB. El umbral descarta memoria desconocida. Presenta hasta 20 nombres y el total. No combina condiciones complejas ni aplica los filtros de la tabla. Usa reglas de JavaScript y Papa Parse, sin modelo generativo, entrenamiento ni envío de los CSV a terceros.
4. **Registrar.** El técnico realiza la intervención fuera de la aplicación y actualiza la ficha. Puede registrar PC, portátiles, servidores y máquinas virtuales. Anota marca, modelo, serie, CPU, RAM, GPU, discos y programas con sus versiones. El destino admite país, región, localidad, edificio, planta y espacio. Se puede escribir a mano, elegir sugerencias, copiar un destino o vaciarlo.
5. **Comprobar.** El equipo conserva su ID aunque cambien IP y destino. El historial muestra cuándo y qué cambió. El botón Eliminar archiva el equipo, mientras que Baja lo mantiene visible. El CSV exporta todos los equipos propios sin archivar, incluso con filtros activos. No restaura cuentas ni historial.

**Demostración preparada.** Se cargaron doce equipos ficticios con dos aulas, una sala docente, un CPD y máquinas virtuales sin ubicación. En PC-101-01 se registró el paso de 8 a 16 GB y en PORT-DOC-01 un traslado al aula 202. Cada usuario tiene su propio inventario. Una cuenta nueva comienza vacía.

## Cómo funciona por dentro

- HTML, CSS y JavaScript en el navegador. El formulario envía JSON mediante fetch a Express. Los resultados se representan con textContent. No hay un framework de interfaz ni servicios separados.
- Node.js y Express validan IP, tipos, estados, longitudes, RAM y el formato de software. Las consultas SQL son parametrizadas. El propietario se obtiene de la sesión, sin confiar en un identificador enviado por el navegador. Las contraseñas usan bcrypt. Hay sesiones PostgreSQL y cookies HttpOnly, SameSite=Lax y Secure en producción.
- PostgreSQL relaciona usuarios, activos e historial. INET guarda la IP. Un disparador AFTER INSERT OR UPDATE guarda instantáneas JSONB de la fila anterior y posterior en la misma transacción. Si falla la escritura del historial, falla la modificación. Las claves de usuario y equipo permiten consultar el historial propio mediante JOIN.
- El catálogo GeoNames se distribuye con cities.json. El servidor entrega las localidades del país seleccionado. El navegador filtra por región y por las primeras letras. La lista admite nombres fuera del catálogo. La aplicación almacena los nombres como texto.
- Render ejecuta Express con una base PostgreSQL independiente de la local. El esquema se inicializa al arrancar. La rama de revisión es ampliacion-asir. Vitest comprueba funciones y Playwright recorre la aplicación con Chromium y PostgreSQL aislado. La prueba geográfica cubre sugerencias, persistencia, copia, edición, historial y exportación. Estas pruebas no miden carga, accesibilidad completa ni recuperación ante desastres.

## Autocrítica priorizada

| Prioridad | Limitación y consecuencia | Mejora acotada y prueba de aceptación |
|---|---|---|
| 1 | La captura es manual. Una ficha antigua puede inducir a elegir mal un aula. La IP obligatoria dificulta registrar portátiles apagados o con DHCP. | Añadir fecha de última verificación independiente de la edición e IP opcional. Probar que una ficha sin IP se puede verificar y que corregir un nombre no actualiza la verificación. |
| 2 | Una cuenta tiene su inventario. Cuatro técnicos tendrían que compartir credenciales para operar sobre las mismas fichas y no quedaría constancia individual del autor. | Introducir un espacio compartido, miembros con lectura o edición y autor en historial. Probar que un lector no puede editar ni con una petición directa y que otra organización no puede leer los equipos. |
| 3 | Ubicaciones y software se guardan como texto. Dos grafías de una sala dividen el recuento. Los campos vacíos pueden hacer coincidir rutas de distinto significado. Buscar 8 también encuentra 128. | Dar ID a las ubicaciones, estructurar instalaciones por programa y versión y ofrecer filtros numéricos. Comprobar que dos aulas 101 de sedes distintas quedan separadas y que RAM menor que 16 distingue 8 de 128 y de desconocida. |
| 4 | El archivo lógico no tiene pantalla de recuperación. El CSV no sustituye una copia de seguridad. La base gratuita de demostración es temporal. | Añadir restauración por propietario y ensayar pg_dump y pg_restore en otra base. Verificar los ID y el número de eventos antes y después. |
| 5 | La web pública tiene alta abierta. No se han implementado límites específicos de intentos de acceso, revocación por dispositivo ni protección explícita mediante tokens CSRF. | Antes de usar datos reales, limitar intentos, restringir altas en modo centro y probar que solicitudes de modificación sin autorización se rechazan. Mantener la demo con datos ficticios. |
| 6 | Se carga todo el inventario, se duplican instantáneas completas y dos ediciones consecutivas pueden sobrescribirse. Las barras no reflejan puestos físicos ni capacidad libre. | Medir con 1.000 fichas, paginar y añadir control de versión. Comprobar que una edición obsoleta devuelve conflicto. Añadir puestos o capacidad solo si el centro lo necesita. |

**Mi valoración.** El punto más defendible es demostrar una intervención completa con trazabilidad y aislamiento entre cuentas. El más débil es la fiabilidad de los datos operativos. Registrar 16 GB no demuestra que el equipo esté encendido, tenga espacio libre o permita virtualización. La app tampoco descubre dispositivos, instala software, monitoriza recursos ni certifica licencias. Para la siguiente entrega priorizaría verificación de fichas y un informe de preparación por aula con tres resultados por equipo (cumple, no cumple, faltan datos). Es más fácil de validar y defender que añadir muchas funciones inconexas.

## Pregunta para Claude o DeepSeek

Actúa como profesor de ASIR y administrador de sistemas de un instituto. Revisa este informe y, si tienes acceso, el código de la rama indicada. Distingue lo comprobado en código de lo descrito por el equipo. Identifica tres riesgos que hayamos pasado por alto y ordena cinco mejoras por utilidad, esfuerzo, riesgo y facilidad de defensa. Propón un único incremento realizable por cuatro estudiantes en dos semanas, con reparto, cambios mínimos de esquema, migración sin pérdida de datos y pruebas de aceptación. Incluye seis preguntas de defensa que exijan razonar sobre SQL, sesiones, redes, concurrencia, copias y decisiones de diseño. Explica qué funcionalidades descartarías y por qué. Evita recomendar una reescritura sin justificar qué problema concreto resolvería.
