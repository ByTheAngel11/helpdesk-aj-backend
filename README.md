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

# Helpdesk AJ — Backend

Backend de una plataforma de soporte al cliente y gestión de tickets.

## Tecnologías

- Node.js y TypeScript.
- Express.
- PostgreSQL 16.
- Prisma 6.19.3.
- Socket.IO.
- Docker Compose.
- Zod.
- Node Test Runner.

## Arquitectura

Monolito modular basado en arquitectura hexagonal, con separación de dominio, aplicación, adaptadores e infraestructura.

## Requisitos

- Node.js 22 o superior.
- Docker y Docker Compose.
- Git.

## Instalación

Clonar el repositorio:

```bash
git clone https://github.com/ByTheAngel11/helpdesk-aj-backend.git
cd helpdesk-aj-backend
```

Instalar dependencias:

```bash
npm ci
```

Crear el archivo de configuración:

```powershell
Copy-Item .env.example .env
```

Configurar las credenciales de PostgreSQL y las contraseñas de las cuentas de demostración.

Iniciar PostgreSQL:

```bash
docker compose up -d
```

Preparar la base de datos:

```bash
npx prisma validate
npx prisma generate
npx prisma migrate deploy
npm run db:seed
```

Las restricciones complementarias ya están incluidas en la migración inicial. No deben agregarse nuevamente.

## Ejecución

```bash
npm run dev
```

Servidor: http://localhost:3000

Comprobación: http://localhost:3000/health

## Cuentas de demostración

| Rol | Correo |
|---|---|
| Administrador | admin@helpdeskaj.test |
| Agente | agente@helpdeskaj.test |
| Cliente | cliente@helpdeskaj.test |

Las contraseñas se establecen en el archivo .env antes de ejecutar el seed por primera vez.

## Pruebas manuales

Copiar tests/manual/core.example.http como tests/manual/core.http.

Configurar las credenciales locales y ejecutar las peticiones mediante la extensión REST Client de Visual Studio Code.

## Pruebas automatizadas

Crear una base de datos independiente:

```bash
docker compose exec postgres psql -U helpdesk -d postgres -c "CREATE DATABASE helpdeskaj_test;"
```

Ajustar el usuario de PostgreSQL si corresponde.

Crear el archivo de configuración:

```powershell
Copy-Item .env.test.example .env.test
```

Configurar DATABASE_URL para la base helpdeskaj_test.

Ejecutar:

```bash
npm test
```

La base de pruebas se reinicia antes de cada ejecución.

No utilizar la base de desarrollo para ejecutar las pruebas automatizadas.

### Resultados de la etapa 1

- 25 peticiones manuales iniciales satisfactorias.
- 22 casos automatizados satisfactorios.
- 23 pruebas contabilizadas por Node Test Runner.
- 0 pruebas fallidas.

Se verificaron autenticación, permisos por rol, creación de tickets, políticas SLA, capacidad de agentes, ciclo de vida y auditoría.

## Compilación

```bash
npm run build
npm start
```

## Funcionalidades disponibles

- Autenticación y sesiones.
- Administración de usuarios y categorías.
- Gestión y ciclo de vida de tickets.
- Asignación automática y manual.
- Transferencia de tickets.
- Disponibilidad de agentes.
- Registro de ciclos SLA.
- Historial y auditoría.
- API de conversaciones y mensajería humana.
- Infraestructura de comunicación mediante Socket.IO.

## Funcionalidades pendientes

- Motor de flujos del bot.
- Sesiones de invitados y verificación de correo.
- Consulta de pedidos.
- Cálculo de SLA en horario laboral.
- Alertas de vencimiento.
- Entrega de notificaciones y correo electrónico.
- Archivos adjuntos.
- Búsqueda mediante Elasticsearch.
- Despliegue completo mediante Docker Compose.

## Seguridad

Los archivos .env, .env.test y las pruebas manuales con credenciales no deben incluirse en el repositorio.

No exponer el sistema públicamente sin completar las medidas de seguridad pendientes.

## Frontend

https://github.com/ByTheAngel11/helpdesk-aj-frontend
