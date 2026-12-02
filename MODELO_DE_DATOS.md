# Modelo de datos — Bitácora High Stakes

## 1. Visión general

Conviven dos mundos:

| Mundo | Ruta raíz | Forma |
|-------|-----------|--------|
| Personal (producción actual) | `users/{uid}/bitacoras/{id}` | Documento único (entries embebidas) |
| Workspace / Institución | `workspaces/{wid}/…` | Colecciones y subcolecciones |

**Institución ≡ Workspace.** En producto se habla de “institución”; en Firestore la raíz sigue siendo `workspaces/{wid}`.

Workspace inicial: **`cannavital`**. Prefijo de tickets: **`CV`** → `CV-0001`, `CV-0002`, …

Zona horaria operativa: **`America/Argentina/Tucuman`** (días civiles, aging, agenda y planes).

## 2. Preservado (personal)

### `users/{uid}`

| Campo | Descripción |
|-------|-------------|
| `email` | Email Auth |
| `role` | `user` \| `superadmin` |
| `status` | `pending` \| `approved` |
| `username` / `usernameNormalized` | Handle público `@…` (opcional hasta claim) |
| `displayName`, `color`, `avatarUrl` | Perfil visible en institución |
| (otros) | Perfil legacy |

### `users/{uid}/notifications/{noteId}`

Notificaciones **in-app** (no push). Solo el dueño lee/marca/borra.

| Campo | Notas |
|-------|-------|
| `type` | `invitation`, `agenda_invite`, `reminder`, `info`, … |
| `title`, `body`, `href` | UI |
| `workspaceId`, `invitationId`, `eventId`, `ticketId` | vínculos opcionales |
| `read` | boolean |
| `createdAt` | serverTimestamp |

### `users/{uid}/bitacoras/{id}`

Documento monolítico con:

- Metadatos: `name`, `color`, `floraStart`, `cepas`, `tipoCultivo`, …
- `entries`: `{ vege: [], flora: [], general: [] }`
- `problems`: array de problemas legacy
- Timestamps `createdAt` / `updatedAt`

**Cambios en guardado (sin cambiar la ruta):**

- Cada entrada tiene `id` (`entry_*`).
- Al editar se preserva `createdAt`.
- Mismo día: diálogo **añadir** vs **reemplazar**.
- Dirty-flag + autosave; `localStorage` acotado al contexto.
- `problemEntries` lee `bitacora.problems`.
- Historial/problemas con `escapeHtml`.

### `users/{uid}/trash/{trashId}`

Papelera personal (sin cambios de modelo conceptual).

## 3. Sistema / admin

### `system/admins/{uid}`

Documento marcador: el uid es superadmin aunque el email no coincida con el hardcode.

- Lectura: solo superadmin.
- Escritura cliente: **denegada** (provisión fuera de app).

### `adminNotifications/{noteId}`

Notificaciones de recuperación (create restringido; update solo `read`).

## 4. Workspace / Institución — árbol

```
workspaces/{wid}
  members/{uid}
  invitations/{invitationId}
  settings/{settingId}          # counters | aging | general
  categories/{categoryId}
  bitacoras/{bitacoraId}        # bitácoras INSTITUCIONALES (única fuente de verdad)
    entries/{entryId}
  tickets/{ticketId}
    events/{eventId}            # historial de ticket (no confundir con Agenda)
  events/{eventId}              # Agenda operativa
    responses/{uid}
    history/{historyId}
  dailyPlans/{planId}           # id = {uid}_{YYYY-MM-DD}
  recurrences/{recurrenceId}    # recurrencias de Agenda
  recurringTemplates/{templateId}  # plantillas → tickets
  migrationRuns/{runId}
```

### Directorio global de usernames

```
usernames/{normalized}   # id = username normalizado (sin @); NO guarda email
```

## 5. Documento workspace

`workspaces/{wid}`

| Campo | Ejemplo / notas |
|-------|-----------------|
| `id` | `cannavital` |
| `name` | `CannaVital` |
| `createdBy` | uid del creador |
| `createdAt` | serverTimestamp |
| `codePrefix` | `CV` |

Creación vía `ensureWorkspace`: seed de miembro admin, counters, aging, general, categorías iniciales.

## 6. Miembros

`workspaces/{wid}/members/{uid}`

| Campo | Valores |
|-------|---------|
| `uid` | = id del doc |
| `displayName`, `username`, `email` | Perfil |
| `access` | `admin` \| `member` \| `observer` |
| `status` | `active` \| `invited` \| `disabled` |
| `areas` | string[] |
| `joinedAt`, `addedBy`, `invitationId` | auditoría |

Solo miembros `active` cuentan como acceso operativo (`isActiveMember`).  
`admin`/`member` escriben (`isWsWriter`); `observer` solo lee.

### Invitaciones `invitations/{invitationId}`

| Campo | Notas |
|-------|-------|
| `toUid`, `toUsername` | destinatario (lookup vía `usernames/`) |
| `fromUid`, `access` | quién invita y rol propuesto |
| `status` | `pending` \| `accepted` \| `rejected` |
| `workspaceId`, `createdAt`, `respondedAt` | |

Al invitar se precrea `members/{uid}` con `status: invited`. Al aceptar, el invitado pasa `invited → active` (sin cambiar `access`).

## 7. Settings

### `settings/counters`

| Campo | Uso |
|-------|-----|
| `ticketSeq` | Secuencia atómica en transacción al crear ticket |
| `updatedAt` | |

Códigos: `formatTicketCode('CV', seq)` → `CV-0001`.

### `settings/aging`

Bandas por defecto (días de inactividad):

| maxDays | level |
|---------|-------|
| 2 | `verde` |
| 5 | `amarillo` |
| 9 | `naranja` |
| 14 | `rojo` |
| ∞ | `rojo_intenso` |

Opcional: overrides `byPriority` / `byCategory`.

### `settings/general`

| Campo | Valor |
|-------|-------|
| `timezone` | `America/Argentina/Tucuman` |

## 8. Categorías

`workspaces/{wid}/categories/{categoryId}`

Seed inicial (ids): `cultivo`, `control_calidad`, `infraestructura`, `mantenimiento`, `limpieza`, `proveedores`, `administracion`, `documentacion`, `investigacion`, `capacitacion`, `logistica`, `tecnologia`, `organizacion`, `general`.

Campos: `id`, `name`, `active`, `createdAt`.

## 9. Bitácoras institucionales (workspace)

**Única fuente de verdad compartida:** viven solo en `workspaces/{wid}/bitacoras/{id}` (+ `entries`). No hay copia espejo por integrante.

### Incorporación personal → institucional

| Modo | Efecto |
|------|--------|
| `copy` (default) | Clona al workspace; la bitácora personal **sigue intacta** |
| `transfer` | Igual + marca personal con `institutionalTransfer` / `archivedPersonal` (solo el propietario) |

### Metadatos `bitacoras/{bitacoraId}`

| Campo | Notas |
|-------|-------|
| `id`, `name`, `color` | |
| `source` | `workspace` |
| `workspaceId` | institución dueña |
| `migratedFrom` | path personal si aplica |
| `meta` | floraStart, cepas, tipoCultivo |
| `importedAt`, `importedBy`, `createdByUid` | migración / alta |

### `entries/{entryId}`

| Campo | Notas |
|-------|-------|
| `id`, `stage` | vege \| flora \| general |
| `date` | YYYY-MM-DD |
| `mood`, `tasks`, `issues`, `notes` | |
| `didWater`, `waterAmount`, `nutrients`, `ph`, `ec` | |
| `createdAt`, `updatedAt` | |
| `createdBy` | null si migrado sin autor conocido |
| `importedBy`, `legacy` | trazabilidad migración |

Ids migrados: `legacy_{bitacoraId}_{stage}_{date}_{index}`.

## 10. Tickets

`workspaces/{wid}/tickets/{ticketId}`

### Tipos

`tarea`, `actividad_realizada`, `problema`, `control`, `seguimiento`, `mejora`, `investigacion`, `contacto`, `mantenimiento`, `decision`.

### Estados

Abiertos: `pendiente`, `en_proceso`, `en_espera`, `bloqueado`, `en_revision`.  
Cerrados: `completado`, `cancelado`.

### Prioridades

`baja`, `media`, `alta`, `critica`.

### Campos principales

| Campo | Rol |
|-------|-----|
| `code` | `CV-####` |
| `title`, `description` | |
| `type`, `categoryId`, `subcategory`, `priority`, `status` | |
| `workspaceId`, `bitacoraId`, `entryId`, `sector` | vínculos |
| `createdByUid`, `assigneeUid` | |
| `executorUids`, `collaboratorUids`, `closedByUid` | |
| `participantUids` | denormalizado para queries/UI |
| `createdAt`, `createdAtClient` | server + cliente |
| `startedAt`, `lastActivityAt`, `lastProgressAt` | aging |
| `dueDate`, `nextReviewAt`, `executionDate` | fechas civiles |
| `resolvedAt`, `result`, `blockReason`, `cancelReason` | cierre / espera |
| `evidences`, `relatedTicketIds` | |
| `archived`, `rev`, `lastEventId` | |
| `legacy` | si vino de problema personal |

### Avance de `lastProgressAt`

Solo eventos en `PROGRESS_EVENTS`: `inicio`, `avance`, `cambio_estado`, `bloqueo`, `espera`, `resolucion`, `reapertura`.  
Ediciones de meta **no** avanzan progreso.

### Eventos `tickets/{id}/events/{eventId}`

| Campo | Notas |
|-------|-------|
| `id`, `type` | creacion, inicio, avance, … |
| `actorUid` | obligatorio = auth |
| `at` | serverTimestamp (reglas) |
| `atClient`, `payload` | detalle |

**Inmutables:** update/delete denegados en reglas.

## 11. Recurrentes de tickets

`recurringTemplates/{templateId}`

| Campo | Notas |
|-------|-------|
| `frequency` | `daily` \| `weekly` \| `biweekly` \| `monthly` |
| `nextRunDate` | YYYY-MM-DD |
| `active` | boolean |
| `title`, `type`, `categoryId`, `priority`, `assigneeUid` | plantilla → ticket |

Ocurrencias: id `rec_{templateId}_{date}` (idempotente).

**Limitación:** generación solo al abrir la app (`maxCatchUp` por defecto 3); no hay cron servidor.

## 11b. Directorio `usernames/{normalized}`

| Campo | Notas |
|-------|-------|
| `uid` | dueño del handle |
| `username` | = id del doc (normalizado) |
| `displayName`, `color`, `avatarUrl` | visibles; **sin email** |

Normalización: minúsculas, sin `@`, 3–24 chars `[a-z0-9_]`. Claim atómico por transacción.

## 11c. Agenda — `events/{eventId}`

Independiente del calendario técnico de bitácora y de `tickets/.../events`.

| Campo | Notas |
|-------|-------|
| `title`, `description`, `categoryId` | |
| `kind` | `individual` \| `colectiva` (una actividad colectiva = un evento) |
| `workMode` | `presencial` \| `externo` \| `remoto` |
| `createdByUid`, `organizerUid` | |
| `invitedUids`, `confirmedUids`, `actualParticipantUids` | |
| `scheduledDate`, `scheduledTime`, `allDay`, `location` | |
| `status` | `planificado` \| `confirmado` \| `en_curso` \| `realizado` \| `cancelado` \| `reprogramado` |
| `recurrenceId`, `reminders`, `ticketId`, `bitacoraId` | vínculos opcionales |
| `result`, `executionDate`, `archived`, `rev` | cierre / versión |

### `events/{id}/responses/{uid}`

| Campo | Notas |
|-------|-------|
| `uid`, `status` | `pending` \| `accepted` \| `declined` \| `maybe` |
| `updatedAt` | |

### `events/{id}/history/{historyId}`

Append-only (`creacion`, `respuesta`, …). Update/delete denegados en rules.

## 11d. Planes diarios — `dailyPlans/{uid}_{date}`

Intención de jornada (**no** fichaje ni horas trabajadas). Sin plan ≠ inactivo.

| Campo | Notas |
|-------|-------|
| `uid`, `date` | clave |
| `plannedWork`, `workMode` | presencial/externo/remoto |
| `activities`, `notes`, `physicalPresence` | |
| `updatedAt`, `updatedByUid` | |

Soporta planificar semana completa y copiar semana → semana.

## 11e. Recurrencias de Agenda — `recurrences/{recurrenceId}`

Plantillas que generan eventos de Agenda al abrir la app (ids `rec_{id}_{date}`). Frecuencias: daily/weekly/biweekly/monthly/`selected_days`/custom.

## 12. Migraciones

`migrationRuns/{runId}`

| Campo | Notas |
|-------|-------|
| `sourceBitacoraId` | personal origen |
| `entryIds`, `ticketIds` | para revert |
| `status` | `completed` \| `reverted` |
| `actorUid`, `completedAt`, `revertedAt` | |

Problemas personales → tickets con mapa:

- status: reported→pendiente, in-progress→en_proceso, unresolved→en_espera, resolved→completado
- severity→priority; category pest/nutrition/… → categoría workspace

Ids ticket migrados: `legacy_{bitacoraId}_{problemId}`. **No se inventan autores** (`createdByUid: null`).

## 13. Qué no modela este sistema

- Datos económicos, costos, márgenes.
- **Horas trabajadas** ni control de asistencia (planes/agenda son intención operativa).
- Chat en tiempo real ni **push/FCM garantizado** (sí hay notificaciones in-app; ver `js/notifications/push-eval.md`).
- Almacenamiento de archivos binarios (evidencias como referencias/metadatos ligeros).
- Multi-tenant genérico más allá de workspaces Firestore.

## 14. Relación personal ↔ workspace

```
users/{uid}/bitacoras/{id}  --(migración opcional)-->  workspaces/{wid}/bitacoras/{id}
                                                         + entries/...
                                                         + tickets legacy_* (desde problems)
```

La copia es **aditiva** respecto al personal: no borra la bitácora original. El revert elimina docs creados en el run (ver `PLAN_DE_MIGRACION.md`).
