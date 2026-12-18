# Guía de entrega

Inventario SysAdmin organiza activos y operaciones de una organización con permisos por rol, historial y preparación de aulas. La aplicación es funcional y tiene pruebas locales y CI; Render está configurado como opción, pero su despliegue no se ha verificado. No se deben cargar datos personales o de producción en la demostración.

Documentación complementaria: [README e instalación](../README.md), [demostración reproducible](DEMOSTRACION.md), [arquitectura técnica](tecnica.md) y [defensa del 12 de enero](defensa.md).

## Preparar la demostración

Sigue [DEMOSTRACION.md](DEMOSTRACION.md) para crear una base local nueva. `npm run demo:seed` solo acepta una base local `inventario_demo` o `inventario_demo_<sufijo>`, rechaza bases existentes y no se ejecuta en producción. Se crean 60 equipos distribuidos en tres aulas de 20 puestos, junto con licencias, certificados, intervenciones, garantías y tres cuentas ficticias:

| Cuenta | Rol |
| --- | --- |
| `admin@demo.example.test` | Administrador |
| `tecnico@demo.example.test` | Técnico |
| `lector@demo.example.test` | Lector |

La contraseña se genera durante el seed y se imprime en la terminal, a menos que se haya definido `DEMO_PASSWORD`. No se publica en esta guía ni se reutiliza en sistemas reales. Accede a `http://127.0.0.1:3009/login` cuando el servidor local de demo esté levantado.

## Recorrido de presentación

La [defensa](defensa.md) contiene el guion minuto a minuto de cinco minutos. El orden visible es: roles Administrador/Técnico/Lector; planos y aulas 101, 102 y 103 (20/20, 12/20 y 10/20); comparador ASIR; presupuesto de 480 €; mantenimiento, licencias y certificados; descarga de CSV. El presupuesto usa las tarifas configuradas, sin ajuste automático de IVA.

Para que el comparador siga mostrando el resultado previsto, usa la base recién generada: las verificaciones y vencimientos son relativos a la fecha del seed. El recorrido no depende de modificar los datos: una modificación técnica invalida la verificación y puede cambiar los resultados. Para repetirlo, crea otra base con sufijo nuevo.

## Copias y recuperacion

Las copias de PostgreSQL no son equivalentes a exportar el inventario CSV: el dump conserva relaciones, roles, auditoría, operaciones e historial. Los scripts requieren las utilidades cliente PostgreSQL y credenciales administradas fuera del repositorio. Usa un directorio privado, nunca una ruta servida por la aplicación.

En Linux o macOS, configura `PGHOST`, `PGPORT`, `PGUSER` y `PGDATABASE` para el servidor correcto y usa `.pgpass` con permisos protegidos o el gestor de credenciales. Para crear y ensayar la copia:

```bash
bash scripts/copia.sh /ruta/privada
bash scripts/restaurar.sh /ruta/privada/inventario-XXXXXXXX.dump ensayo_asir
```

La ruta real del dump la imprime el primer comando y el archivo `.sha256` debe permanecer junto a él. El segundo comando valida el checksum, exige una base nueva con prefijo `ensayo_` y no sobrescribe bases existentes. Comprueba los recuentos, usuarios, activos, historial, permisos y operaciones antes de aceptar la recuperación. Las sesiones no se restauran. Protege y cifra el dump porque contiene datos y hashes de contraseñas.

En Windows, instala las herramientas cliente de PostgreSQL y ejecuta estos scripts desde WSL o Git Bash; no se ha documentado ni probado aquí una variante PowerShell. Consulta [README](../README.md#copias-de-seguridad-y-restauracion) para detalles del formato y [prueba de recuperación](../README.md#pruebas).

## Suite de pruebas

GitHub Actions ejecuta 81 pruebas: 10 de cliente, 33 de servidor, 7 de integración y 31 Playwright. La comprobación local completa suma 82 al incluir la prueba de copia/restauración PostgreSQL, que requiere `pg_dump`, `pg_restore`, `createdb`, `psql` y `sha256sum`. Consulta el run del commit concreto antes de presentar resultados.

```bash
npm ci
npx playwright install chromium
npm run test:cliente
npm run test:servidor
npm run test:integracion
npm run test:e2e
npm run test:recuperacion
```

Las pruebas E2E usan Chromium, el puerto `3001` y una base de pruebas separada. No las apuntes a la base de demo ni a producción.

## Operación en Render

El Blueprint configura despliegue automático desde `main` y PostgreSQL gratuito. No está verificado en producción y no debe activarse sin autorización. **La base de datos gratuita de Render caduca a los 30 días.** Mantén backups verificados fuera del proveedor; cuando la base caduque, crea una nueva, actualiza `DATABASE_URL`, aplica migraciones y restaura un dump previo. Sin copia externa, los datos de la instancia caducada no se recuperan por recrear el servicio. El procedimiento, restricciones y estado se explican en el [README](../README.md#render-y-ciclo-de-vida-de-postgresql).