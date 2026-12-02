# Modelo de datos — Bitácora High Stakes

## 1. Visión general

Conviven dos mundos:

| Mundo | Ruta raíz | Forma |
|-------|-----------|--------|
| Personal (producción actual) | `users/{uid}/bitacoras/{id}` | Documento único (entries embebidas) |
| Workspace colaborativo | `workspaces/{wid}/…` | Colecciones y subcolecciones |

Workspace inicial: **`cannavital`**. Prefijo de tickets: **`CV`** → `CV-0001`, `CV-0002`, …

## 2. Preservado (personal)

### `users/{uid}`

| Campo | Descripción |
|-------|-------------|
| `email` | Email Auth |
| `role` | `user` \| `superadmin` |
| `status` | `pending` \| `approved` |
| (otros) | Perfil legacy |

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

## 4. Workspace — árbol

```
workspaces/{wid}
  members/{uid}
  settings/{settingId}          # counters | aging | general
  categories/{categoryId}
  bitacoras/{bitacoraId}
    entries/{entryId}
  tickets/{ticketId}
    events/{eventId}
  recurringTemplates/{templateId}
  migrationRuns/{runId}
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
| `displayName`, `email` | Perfil |
| `access` | `member` \| `admin` |
| `status` | `active` \| `invited` \| `disabled` |
| `areas` | string[] |
| `joinedAt`, `addedBy` | auditoría |

Solo miembros `active` cuentan como acceso operativo (`isActiveMember`).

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
| `timezone` | `America/Argentina/Buenos_Aires` |

## 8. Categorías

`workspaces/{wid}/categories/{categoryId}`

Seed inicial (ids): `cultivo`, `control_calidad`, `infraestructura`, `mantenimiento`, `limpieza`, `proveedores`, `administracion`, `documentacion`, `investigacion`, `capacitacion`, `logistica`, `tecnologia`, `organizacion`, `general`.

Campos: `id`, `name`, `active`, `createdAt`.

## 9. Bitácoras de workspace

### Metadatos `bitacoras/{bitacoraId}`

| Campo | Notas |
|-------|-------|
| `id`, `name`, `color` | |
| `source` | `workspace` |
| `migratedFrom` | path personal si aplica |
| `meta` | floraStart, cepas, tipoCultivo |
| `importedAt`, `importedBy` | migración |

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

## 11. Recurrentes

`recurringTemplates/{templateId}`

| Campo | Notas |
|-------|-------|
| `frequency` | `daily` \| `weekly` \| `biweekly` \| `monthly` |
| `nextRunDate` | YYYY-MM-DD |
| `active` | boolean |
| `title`, `type`, `categoryId`, `priority`, `assigneeUid` | plantilla → ticket |

Ocurrencias: id `rec_{templateId}_{date}` (idempotente).

**Limitación:** generación solo al abrir la app (`maxCatchUp` por defecto 3); no hay cron servidor.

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
- Chat en tiempo real ni notificaciones push de tickets.
- Almacenamiento de archivos binarios (evidencias como referencias/metadatos ligeros).
- Multi-tenant genérico más allá de workspaces Firestore.

## 14. Relación personal ↔ workspace

```
users/{uid}/bitacoras/{id}  --(migración opcional)-->  workspaces/{wid}/bitacoras/{id}
                                                         + entries/...
                                                         + tickets legacy_* (desde problems)
```

La copia es **aditiva** respecto al personal: no borra la bitácora original. El revert elimina docs creados en el run (ver `PLAN_DE_MIGRACION.md`).
