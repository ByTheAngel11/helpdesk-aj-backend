# Helpdesk AJ — base inicial Prisma

Derivado de `HelpdeskAJ_ModeloRelacional_v1.0.md`. Es una **base de datos inicial**, no el Helpdesk funcional.

## Versión

Se fija **Prisma 6.19.0** para usar la configuración clásica `url = env("DATABASE_URL")` en `schema.prisma`. Prisma 7 cambia esta configuración; no actualizar automáticamente de versión mayor.

## Preparación

1. Crear PostgreSQL y la base `helpdeskaj`.
2. `cd backend`
3. `cp .env.example .env` (en PowerShell: `Copy-Item .env.example .env`). Modificar `DATABASE_URL` y contraseñas de cuentas demo.
4. `npm install`
5. `npx prisma validate`
6. `npx prisma migrate dev --name initial --create-only`
7. Abrir `prisma/migrations/<marca>_initial/migration.sql` y **agregar al final** el contenido de `prisma/constraints.sql`.
8. `npx prisma migrate dev` para aplicar la migración completa.
9. `npx prisma generate`
10. `npx tsx prisma/seed.ts`

**No ejecutar `prisma db push`**: omitiría las restricciones complementarias versionadas.

## Importante

- `constraints.sql` es un complemento para adjuntar a una migración generada, **no** constituye por sí solo una migración inicial completa.
- El frontend, backend Express, adaptadores hexagonales y `docker-compose.yml` **todavía no están implementados** en este paquete.
- Las asignaciones y transferencias necesitan transacciones SERIALIZABLE/reintentos o bloqueos en su código de aplicación; el esquema por sí mismo no asegura el límite bajo concurrencia.
- `ticket_id` de `conversations` es opcional hasta escalar; el caso de uso debe crear ticket, conversación vinculada y primer SLA atómicamente.
- La asociación de pedidos requiere comprobación de titularidad, aun cuando el correo del invitado se haya verificado.
- Las versiones de flujos se validarán en la aplicación para asegurar destinos de la misma versión y publicación segura.
- Las cuentas demo utilizan correos `.test`; sus contraseñas deben configurarse fuera del repositorio.

## Estado de verificación

Se revisaron nombres y relaciones de forma estática. **No se ejecutaron `prisma validate`, migraciones ni tests contra PostgreSQL**, ya que el entorno de preparación no pudo descargar las dependencias desde npm.
