# Propuesta de revisión de Inventario SysAdmin

Tras la evaluación inicial hemos orientado el proyecto al mantenimiento de las aulas de un instituto. Queremos saber si el alcance y la demostración que proponemos son suficientes para que puedas valorar el proyecto de ASIR.

## Qué problema resolvemos

Antes de una práctica de virtualización, el administrador necesita saber qué equipos tienen memoria suficiente, qué versiones de software hay instaladas y qué diferencias existen entre aulas. Ahora puede filtrar el inventario por ubicación, hardware, sistema operativo, software y estado, comparar configuraciones por sala y exportar las fichas a CSV.

## Qué podemos demostrar en clase

1. Registrar dos PC de 8 GB en el aula 101 y uno de 16 GB en la 102. Comparar sus procesadores, discos, RAM y versiones de software.
2. Trasladar un PC de la 101 a la 102 y ampliar su RAM a 16 GB. Comprobar que conserva el mismo ID y que cambian los recuentos por aula.
3. Abrir el historial y explicar cómo un disparador de PostgreSQL guarda los valores anteriores y nuevos en la misma transacción que la actualización.
4. Mostrar cómo se valida la ficha y por qué otro usuario no puede modificarla aunque conozca el ID. Revisar la prueba automatizada que lo comprueba.
5. Abrir un CSV en el asistente local y preguntar «menos de 16 GB». Explicar cómo interpreta el umbral, cuenta las coincidencias y descarta el archivo sin modificar la base.

La recogida de datos es manual. Las salas se obtienen de las fichas de los equipos y la distribución se representa mediante barras. Podemos explicar estas decisiones y sus limitaciones siguiendo la [guía de defensa](defensa.md).

¿Con esta demostración y una explicación individual del código por parte de los cuatro cubriríamos los criterios de evaluación? Si falta algún requisito, ¿qué tarea concreta de administración te gustaría que pudiéramos resolver?
