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
| read | active member o superadmin |
| create | ws admin/superadmin + `uid == memberId` |
| update | ws admin/superadmin **y** `auth.uid != memberId` (no auto-edit privilegios) |
| delete | ws admin o superadmin |

### 4.7 `settings`, `categories`

| Op | Condición |
|----|-----------|
| read | active member o superadmin |
| write | ws admin o superadmin |

### 4.8 `bitacoras` y `entries`

| Recurso | read | create/update | delete |
|---------|------|---------------|--------|
| bitácora meta | member/super | active member | (write = member) |
| entries | member/super | active member | **solo** ws admin/super |

### 4.9 `tickets` y `events`

| Op | Tickets | Events |
|----|---------|--------|
| read | member/super | member/super |
| create | member + `createdByUid == auth` + `workspaceId` match | member + `actorUid == auth` + `at == request.time` + `id == eventId` |
| update | active member | **false** |
| delete | ws admin/super | **false** |

### 4.10 `recurringTemplates`

read: member/super · write: active member.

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
| Usuario approved sin membresía | Bitácoras personales; no workspace |
| Member active | Tickets, entries, recurrentes (uso), lectura settings |
| Ws admin | + miembros, settings, categories, borrar tickets/entries, migrationRuns |
| Superadmin | Bypass membership; users; system admins read; notifications |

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

- `ARQUITECTURA.md`, `MODELO_DE_DATOS.md`
- `tests/rules/workspace.rules.test.js`
- Firebase console → Rules (producción) — verificar hash/fecha tras deploy
