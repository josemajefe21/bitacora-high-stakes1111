# Seguridad y permisos

## 1. Principios

1. **Autenticado** no implica acceso: hace falta `approved` (o superadmin).
2. **Workspace** exige membresía `active`.
3. **Admin de workspace** ≠ superadmin global.
4. **Sin auto-escalada**: un usuario no puede cambiar su propio `role`/`status`.
5. **Eventos de ticket inmutables**.
6. **Pending** no opera bitácoras ni workspace.

Fuente de verdad local: `firestore.rules`.  
Copia de referencia del ruleset en producción (histórico): `deployed-firestore.rules`.

## 2. Estado de despliegue (crítico)

| Hecho | Detalle |
|-------|---------|
| Deploy ruleset 2026-12-02 | Idéntico al archivo local **anterior** a los cambios de workspace |
| Reglas nuevas (membership, events, etc.) | **NO desplegadas** |
| Acción requerida | Aprobación explícita antes de `firebase deploy --only firestore:rules` |
| Política | Nunca desplegar rules / indexes / merge a `main` sin aprobación |

Hasta desplegar, producción sigue con el modelo de permisos previo; el cliente nuevo puede fallar en rutas `workspaces/**` si las reglas cloud no las contemplan.

## 3. Identidad y helpers

| Función | Significado |
|---------|-------------|
| `signedIn()` | `request.auth != null` |
| `isOwner(userId)` | uid == path |
| `isSuperAdminByEmail()` | email (lower) == `corraljm21@gmail.com` |
| `isSuperAdminByUid()` | existe `system/admins/{uid}` |
| `isSuperAdmin()` | email **OR** doc admins |
| `isApproved()` | superadmin **OR** `users/{uid}.status == 'approved'` |
| `keepsPrivileges()` | update no altera `status` ni `role` |
| `isActiveMember(wid)` | approved + member doc `status == 'active'` |
| `isWsAdmin(wid)` | active member + `access == 'admin'` |
| `isWsWriter(wid)` | active member + `access` in `admin` \| `member` (**no** `observer`) |

## 4. Matriz por colección

### 4.1 `system/admins/{uid}`

| Op | Quién |
|----|-------|
| read | superadmin |
| write | **nadie** (cliente) |

### 4.2 `users/{userId}`

| Op | Condición |
|----|-----------|
| read | owner o superadmin |
| create | owner; email = token; superadmin→`superadmin`+`approved`; resto→`user`+`pending` |
| update | superadmin **o** (owner **y** `keepsPrivileges`) |
| delete | superadmin |

### 4.3 `users/{uid}/bitacoras` y `trash`

| Op | Condición |
|----|-----------|
| read | owner o superadmin |
| write | owner **y** approved |

### 4.3b `users/{uid}/notifications`

| Op | Condición |
|----|-----------|
| read / delete | **solo owner** |
| create | approved + `read == false` (p.ej. invitaciones/recordatorios) |
| update | owner y solo campo `read` |

### 4.3c `usernames/{username}`

| Op | Condición |
|----|-----------|
| read | approved |
| create | approved + `uid == auth` + `username ==` id del doc |
| update / delete | approved + dueño (`resource.data.uid == auth`) |

Sin email en el documento. Reglas de formato (3–24, `[a-z0-9_]`) en cliente (`js/identity/usernames.js`).

### 4.4 `adminNotifications`

- create: approved, no superadmin, kind `recovery`, campos acotados, `createdAt == request.time`
- read/delete: superadmin
- update: solo marcar `read: true`

### 4.5 `workspaces/{workspaceId}`

| Op | Condición |
|----|-----------|
| read | active member o superadmin |
| create | approved + `createdBy == auth.uid` |
| update/delete | ws admin o superadmin |

### 4.6 `members/{memberId}`

| Op | Condición |
|----|-----------|
| read | active member, superadmin, o el propio `memberId` (invitado pendiente) |
| create | ws admin/superadmin + `uid == memberId` |
| update | ws admin/superadmin **o** invitado que solo cambia `invited→active` / `invited→disabled` **sin** alterar `access` |
| delete | ws admin o superadmin |

El invitado **no** puede auto-promoverse a admin; solo activar o declinar la membresía precreada.

### 4.6b `invitations/{invitationId}`

| Op | Condición |
|----|-----------|
| read | ws admin/superadmin o destinatario (`toUid`) |
| create / delete | ws admin/superadmin |
| update | admin/super **o** destinatario con invitación `pending` → `accepted`/`rejected` |

### 4.7 `settings`, `categories`

| Op | Condición |
|----|-----------|
| read | active member o superadmin |
| write | ws admin o superadmin |

### 4.8 `bitacoras` y `entries` (institucionales)

| Recurso | read | create/update | delete |
|---------|------|---------------|--------|
| bitácora meta | active member/super | **writer** (admin/member) | ws admin/super |
| entries | active member/super | **writer** | ws admin/super |

`observer` puede leer; **no** escribe entradas ni metadatos.

### 4.9 `tickets` y eventos de ticket (`tickets/.../events`)

| Op | Tickets | Events de ticket |
|----|---------|------------------|
| read | member/super | member/super |
| create | writer + `createdByUid == auth` + `workspaceId` match | writer + `actorUid == auth` + `at == request.time` + `id == eventId` |
| update | writer | **false** |
| delete | ws admin/super | **false** |

### 4.9b Agenda `events`, `responses`, `history`

| Recurso | read | write |
|---------|------|-------|
| `events/{id}` | active member/super | create/update: writer (+ `createdByUid` en create); delete: admin/super |
| `responses/{uid}` | active member/super | writer **y** `auth.uid == responseUid` |
| `history/{id}` | active member/super | create: writer + `actorUid`; update/delete: **false** |

### 4.10 `dailyPlans`, `recurrences`, `recurringTemplates`

| Recurso | read | write |
|---------|------|-------|
| `dailyPlans` | member/super | writer y `uid` del plan = auth (create/update/delete propio) |
| `recurrences` | member/super | writer |
| `recurringTemplates` | member/super | writer |

### 4.11 `migrationRuns`

read: member/super · write: ws admin/super.

## 5. Controles de aplicación (además de rules)

| Control | Dónde |
|---------|-------|
| Máquina de estados / validación completar-espera-cancelar | `js/tickets/stateMachine.js` |
| Transacciones de contador de códigos | `js/tickets/service.js` |
| Escape XSS en render | `js/core/escape.js` |
| Emulator solo localhost + `?emulator=1` | `firebase-config.js` |
| Headers seguridad Vercel | `X-Content-Type-Options`, `X-Frame-Options`, `X-XSS-Protection` |
| SW sin fallback HTML a assets | `sw.js` v12 |

Las rules son la **última línea**; la app no debe confiar solo en UI.

## 6. Roles operativos (producto)

| Rol | Capacidades típicas |
|-----|---------------------|
| Usuario pending | Auth sí; datos de bitácora/workspace no |
| Usuario approved sin membresía | Bitácoras personales; claim `@username`; no institución |
| **Observer** active | Lectura de institución (tickets, agenda, bitácoras); **sin** escritura |
| **Member** active (writer) | Tickets, entries, agenda, planes propios, recurrentes |
| **Admin** ws | + invitaciones, miembros, settings, categories, borrar tickets/entries, migrationRuns |
| Superadmin | Bypass membership; users; system admins read; adminNotifications |

## 6b. Estado de despliegue (Agenda / identidad)

Las reglas locales ya contemplan `usernames`, `notifications`, `invitations`, Agenda, `observer` y `isWsWriter`.  
**Siguen sin desplegarse a producción sin aprobación explícita** (mismo gate que el ruleset workspace).

## 7. Amenazas mitigadas

- Privilege escalation en propio `users/{uid}` → `keepsPrivileges`.
- Miembro editándose a sí mismo como admin → update member denegado si `auth.uid == memberId`.
- Reescritura de historial de ticket → events update/delete false.
- Pending filtrado → `isApproved` en writes sensibles.
- Superadmin dual (email fijo + lista UID) → rotación sin redeploy de email-only.

## 8. Amenazas / deudas pendientes

- Reglas nuevas **aún no en producción**.
- Validación fina de forma de ticket (enums, tamaños) mayormente en cliente, no en rules.
- Email superadmin hardcodeado en rules (complementado por `system/admins`).
- Evidencias: sin Storage rules documentadas en este cambio.
- Indexes compuestos: revisar `firestore.indexes.json` antes de queries nuevas en prod.

## 9. Checklist antes de desplegar rules

1. Diff `firestore.rules` vs `deployed-firestore.rules`.
2. Correr `npm test` en `tests/` (unit + rules con emuladores).
3. Dry-run / peer review.
4. **Aprobación explícita** del dueño del proyecto.
5. Deploy solo rules (o rules+indexes si aplica) — sin merge a `main` no autorizado.
6. Actualizar `deployed-firestore.rules` y anotar fecha en `CHANGELOG.md` / `PRUEBAS_Y_RESULTADOS.md`.

## 10. Qué no se cambió

- Modelo de aprobación de usuarios personales.
- Prohibición de escritura cliente en `system/admins`.
- Superadmin por email (se **añadió** OR por UID).

## 11. Referencias

- `ARQUITECTURA.md`, `MODELO_DE_DATOS.md`, `AGENDA_E_INSTITUCIONES.md`
- `tests/rules/workspace.rules.test.js`, `tests/rules/identity.rules.test.js`
- Firebase console → Rules (producción) — verificar hash/fecha tras deploy
