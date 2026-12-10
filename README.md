# Helpdesk AJ — Backend

Backend de Helpdesk AJ: plataforma de soporte al cliente con chat web, tickets, atención automatizada, agentes, SLA y tienda de demostración.

## Tecnologías

- Node.js 22 y TypeScript.
- Express 5 y Zod.
- Socket.IO.
- PostgreSQL 16 y Prisma ORM 6.19.3.
- Elasticsearch 8 (un solo nodo local).
- Nodemailer + SMTP.
- Busboy para cargas `multipart/form-data`.
- Docker Compose.

La aplicación utiliza un monolito modular con arquitectura hexagonal. PostgreSQL es la fuente de verdad; Elasticsearch mantiene índices derivados y reconstruibles.

## Requisitos

- Node.js 22 o superior.
- npm.
- Docker Engine y Docker Compose para el despliegue integrado.
- Un servidor SMTP para entregar códigos OTP y avisos de resolución.

## Configuración local

1. Clona el repositorio y entra al directorio.
2. Instala dependencias:

```bash
npm ci
```

3. Crea el archivo `.env`:

```powershell
Copy-Item .env.example .env
```

4. Configura PostgreSQL, secretos, Elasticsearch y SMTP.

Genera secretos nuevos; no reutilices los valores de ejemplo:

```bash
openssl rand -hex 32
openssl rand -base64 32
```

- El primer valor se utiliza como `OTP_HASH_SECRET`.
- El segundo se utiliza como `EMAIL_PAYLOAD_ENCRYPTION_KEY` y debe representar exactamente 32 bytes.

5. Inicia PostgreSQL y Elasticsearch. Puedes utilizar los servicios de Docker Compose sin iniciar el backend:

```bash
docker compose up -d postgres elasticsearch
```

6. Prepara la base de datos:

```bash
npx prisma validate
npx prisma generate
npx prisma migrate deploy
npm run db:seed
```

7. Inicia el backend:

```bash
npm run dev
```

API: `http://localhost:3000`

Comprobación: `http://localhost:3000/health`

Si `SMTP_HOST` está configurado, se inicia el trabajador de correo. Si `ELASTICSEARCH_URL` está configurado, se inicia el trabajador de indexación.

## Despliegue completo con Docker Compose

1. Configura las variables de `.env.example` en un archivo `.env`.
2. Define `DATABASE_URL_DOCKER` para que apunte al servicio `postgres` de Docker. Si la contraseña contiene caracteres especiales, codifícala para URL en esta variable.
3. Configura `OTP_HASH_SECRET` y `EMAIL_PAYLOAD_ENCRYPTION_KEY`.
4. Configura SMTP si se enviarán códigos y avisos por correo.
5. Construye y levanta los servicios:

```bash
docker compose up -d --build
```

El contenedor del backend aplica las migraciones mediante `prisma migrate deploy` antes de iniciar.

Inicializa los datos de demostración una sola vez:

```bash
docker compose exec backend npm run db:seed
```

Servicios:

| Servicio | Dirección |
|---|---|
| Backend | `http://localhost:3000` |
| PostgreSQL | `localhost:5432` |
| Elasticsearch | `http://localhost:9200` |

Volúmenes persistentes: `postgres_data`, `elasticsearch_data` y `helpdesk_storage`.

Para detener los servicios:

```bash
docker compose down
```

Para detenerlos y eliminar también los datos persistidos:

```bash
docker compose down -v
```

Este último comando elimina las bases de datos y los archivos guardados.

## Cuentas de demostración

| Rol | Correo |
|---|---|
| Administrador | `admin@helpdeskaj.test` |
| Agente | `agente@helpdeskaj.test` |
| Cliente | `cliente@helpdeskaj.test` |

Las contraseñas se establecen mediante `SEED_ADMIN_PASSWORD`, `SEED_AGENT_PASSWORD` y `SEED_CUSTOMER_PASSWORD`. El seed exige contraseñas de al menos 12 caracteres.

## API implementada

Todas las rutas utilizan el prefijo `/api`.

### Sesiones de usuario

| Método | Ruta | Acceso |
|---|---|---|
| POST | `/auth/register` | Público |
| POST | `/auth/login` | Público |
| GET | `/auth/me` | Usuario |
| POST | `/auth/logout` | Usuario |

Las sesiones se mantienen en el servidor y utilizan cookies HttpOnly. Las contraseñas nuevas se almacenan con Argon2id; bcrypt se conserva únicamente para migrar las cuentas semilla que todavía lo utilicen.

### Invitados

| Método | Ruta | Acceso |
|---|---|---|
| POST | `/guest/sessions` | Público |
| GET | `/guest/sessions/me` | Invitado |
| PATCH | `/guest/sessions/me` | Invitado |
| POST | `/guest/sessions/me/verifications` | Invitado |
| POST | `/guest/sessions/me/verifications/confirm` | Invitado |
| DELETE | `/guest/sessions/me` | Invitado |

Los invitados utilizan una cookie independiente. Pueden iniciar una conversación anónima; para recuperar el historial o consultar información privada deben verificar su correo mediante OTP.

Los códigos OTP se almacenan mediante HMAC y los datos temporales de correo se cifran antes de persistirse en `email_deliveries`.

### Conversaciones y bot

| Método | Ruta | Acceso |
|---|---|---|
| POST | `/guest/conversations` | Invitado |
| GET | `/guest/conversations` | Invitado verificado |
| GET | `/guest/conversations/:id` | Invitado verificado |
| GET | `/guest/conversations/:id/messages` | Invitado verificado |
| POST | `/guest/conversations/:id/messages` | Invitado propietario |
| GET | `/guest/bot/flows` | Invitado |
| POST | `/guest/conversations/:id/bot/start` | Invitado propietario |
| GET | `/guest/conversations/:id/bot/state` | Invitado propietario |
| POST | `/guest/conversations/:id/bot/respond` | Invitado propietario |
| POST | `/guest/conversations/:id/escalate` | Invitado propietario |

Los clientes registrados utilizan las rutas `/conversations` y `/bot` existentes. Los mensajes se persisten en PostgreSQL antes de publicarse por Socket.IO. `clientMessageId` permite evitar duplicaciones.

### Tickets y agentes

Se mantienen las rutas existentes para creación, consulta, gestión de estados, prioridades, transferencias, asignación, disponibilidad, historial y categorías.

Los invitados verificados pueden consultar sus tickets y solicitar reaperturas mediante:

- `GET /guest/tickets`
- `GET /guest/tickets/:id`
- `GET /guest/tickets/:id/history`
- `PATCH /guest/tickets/:id/reopen`

Las asignaciones conservan la capacidad máxima y los bloqueos transaccionales implementados. La desconexión de un agente no elimina sus asignaciones.

### Pedidos y productos

| Método | Ruta | Acceso |
|---|---|---|
| GET | `/products` | Público |
| GET | `/orders` | Cliente registrado |
| GET | `/orders/:code` | Cliente registrado |
| GET | `/guest/orders` | Invitado verificado |
| GET | `/guest/orders/:code` | Invitado verificado |

Los pedidos son simulados. La consulta de un invitado exige correo verificado y coincidencia con el propietario del pedido.

### Administración del bot

Rutas disponibles para ADMIN bajo `/bot/admin`:

- `GET /flows`
- `POST /flows`
- `GET /flows/:id`
- `POST /flows/:id/versions`
- `PUT /versions/:id/nodes`
- `POST /versions/:id/publish`
- `PATCH /flows/:id/status`

La publicación valida el nodo inicial, los destinos y la conectividad del flujo. Las versiones publicadas no se modifican; las conversaciones conservan la versión con la que comenzaron.

### Administración SLA

Rutas disponibles para ADMIN bajo `/sla/admin`:

- `GET /policies`
- `PATCH /policies/:priority`
- `GET /business-hours`
- `PUT /business-hours`
- `GET /settings`
- `PATCH /settings`
- `GET /cycles`

Los cambios de calendario y zona horaria comparten el bloqueo utilizado por el evaluador SLA. Las políticas actualizadas se aplican a los nuevos ciclos; los ciclos existentes conservan sus objetivos registrados salvo los cambios de prioridad contemplados por el caso de uso.

### Archivos adjuntos

| Método | Ruta | Acceso |
|---|---|---|
| POST | `/attachments` | Usuario autorizado |
| GET | `/attachments/:id` | Usuario autorizado |
| POST | `/guest/attachments` | Invitado propietario |
| GET | `/guest/attachments/:id` | Invitado verificado y propietario |

La carga utiliza `multipart/form-data` con un único archivo en el campo `file` y exactamente uno de los campos `ticketId` o `messageId`.

Se permiten JPG, PNG y PDF de hasta 5 MB. Se valida la firma del contenido, se generan claves internas aleatorias y los archivos se almacenan fuera de directorios públicos. Las descargas verifican la autorización sobre el ticket o conversación.

### Base de conocimiento y búsqueda

Rutas de conocimiento bajo `/knowledge`:

- `GET /knowledge`
- `GET /knowledge/:id`
- `POST /knowledge` (ADMIN)
- `PATCH /knowledge/:id` (ADMIN)
- `PATCH /knowledge/:id/status` (ADMIN)

Cada alta, modificación o desactivación genera un trabajo de indexación.

Búsqueda:

- `GET /search?q=...`
- `GET /guest/search?q=...`
- `POST /search/reindex` (ADMIN)

El backend consulta Elasticsearch para artículos, tickets resueltos e historiales de conversaciones resueltas. Antes de devolver tickets y conversaciones, vuelve a comprobar los permisos en PostgreSQL. Los índices son derivados y se pueden reconstruir desde la información transaccional.

### Notificaciones

Se conservan las rutas existentes bajo `/notifications` para consultar y marcar notificaciones como leídas. Las notificaciones se persisten antes de emitirse mediante Socket.IO.

## Pruebas

Pruebas unitarias:

```bash
npm run test:unit
```

Pruebas de integración:

1. Crea una base independiente `helpdeskaj_test`.
2. Copia `.env.test.example` a `.env.test`.
3. Configura `DATABASE_URL` para la base de pruebas.
4. Ejecuta:

```bash
npm test
```

El proceso de integración reinicia únicamente la base `helpdeskaj_test`. Nunca configures la base de desarrollo para este comando.

Compilación:

```bash
npm run build
```

## Seguridad y operación

- No subir `.env`, `.env.test`, credenciales SMTP, contraseñas ni secretos al repositorio.
- En producción se validan los orígenes de las solicitudes que modifican información.
- Las cookies de producción utilizan `HttpOnly`, `Secure` y `SameSite=Lax`; el sistema debe exponerse mediante HTTPS.
- No se publican rutas físicas de archivos.
- Los errores inesperados se responden mediante el manejador centralizado.
- Elasticsearch no sustituye la autorización de PostgreSQL.
- El servicio local de Elasticsearch tiene la seguridad desactivada y sus puertos se enlazan a `127.0.0.1`; no lo expongas directamente a redes externas.
- Los fallos de SMTP no revierten la resolución de tickets.

## Repositorio frontend

https://github.com/ByTheAngel11/helpdesk-aj-frontend
