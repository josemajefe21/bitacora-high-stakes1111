# Plan de migración — personal → workspace

## 1. Objetivo

Copiar de forma **opcional**, **idempotente** y **reversible** una bitácora personal (`users/{uid}/bitacoras/{id}`) hacia un workspace (`workspaces/{wid}/…`), sin destruir el origen y **sin inventar autores ni fechas faltantes**.

Implementación: `js/migrations/personalToWorkspace.js`.

## 2. Qué se preserva

| Elemento | Comportamiento |
|----------|----------------|
| Bitácora personal origen | **Intacta** (no delete) |
| Nombre, color, floraStart, cepas, tipoCultivo | Copiados a meta workspace |
| Entries por etapa | Copiadas 1:1 con ids `legacy_*` |
| `createdAt` / `updatedAt` de entries | Se reutilizan si existen; si faltan → `null` |
| Problemas | Mapeados a tickets; payload original en `legacy.original` |
| Export legado | Sigue disponible |

## 3. Qué cambia / se crea

| Destino | Contenido |
|---------|-----------|
| `workspaces/{wid}/bitacoras/{id}` | Meta + `source: workspace`, `migratedFrom` |
| `…/entries/{legacy_…}` | Entradas por stage |
| `…/tickets/{legacy_…}` | Desde `problems` + evento `creacion` migrado |
| `settings/counters` | Incrementa `ticketSeq` por cada ticket nuevo |
| `migrationRuns/{runId}` | Inventario para revert + status |

## 4. Qué no se hace

- No borra ni archiva la bitácora personal.
- No inventa `createdBy` / `createdByUid` si no había autor.
- No migra trash, notificaciones, ni datos económicos (no existen en el modelo).
- No es automática al login: requiere invocación explícita (API / flujo admin).
- No despliega rules; la migración en prod **depende** de rules workspace ya publicadas (ver `SEGURIDAD_Y_PERMISOS.md`).
- No fusiona dos bitácoras distintas en un solo doc.

## 5. Precondiciones

1. Usuario **approved** y con `access: admin` (o superadmin) en el workspace destino.
2. Workspace existente (`ensureWorkspace` / `cannavital`).
3. Reglas Firestore que permitan write en `bitacoras`, `entries`, `tickets`, `events`, `migrationRuns`, `settings/counters`.
4. Bitácora personal leída en memoria con `id`, `entries`, `problems`.
5. Decidir `dryRun` primero en datos reales grandes.

## 6. Ids deterministas

### Entries

```
legacy_{bitacoraId}_{stage}_{date|_{nodate}}_{index}
```

### Tickets desde problems

```
legacy_{bitacoraId}_{problemId|unknown}
```

### Evento de migración

```
evt_mig_{ticketId}
```

Beneficio: re-ejecutar la misma migración **no duplica** docs (merge / skip si existe ticket; run `completed` se salta).

## 7. Mapeo de problemas → tickets

| Origen problem | Destino ticket |
|----------------|----------------|
| `title`, `description` | iguales |
| `type` | siempre `problema` |
| `category` | `PROBLEM_CATEGORY_MAP` (pest→cultivo, …, other→general) |
| `severity` | `PROBLEM_SEVERITY_TO_PRIORITY` |
| `status` | reported→pendiente, in-progress→en_proceso, unresolved→en_espera, resolved→completado |
| `solution` | `result` |
| `createdAt` / `resolvedAt` | client fields; no se fabrica autor |
| `createdByUid` | `null` |
| `assigneeUid` | `null` |
| `code` | nuevo `CV-####` vía contador (aunque el id del doc sea legacy) |

## 8. Procedimiento recomendado

### Fase A — Preparación

1. Tag/baseline: `baseline-778639e` (commit `778639e`).
2. Rama: `feat/workspace-colaborativo`.
3. Confirmar rules desplegadas (aprobación).
4. Export de seguridad: export legado JSON de la bitácora personal.
5. `dryRun: true` → revisar conteos `plan.entries` / `plan.tickets`.

### Fase B — Ejecución

```text
migrateBitacoraToWorkspace(db, firebase, {
  workspaceId: 'cannavital',
  personalBitacora,
  actor: { uid, email, displayName },
  dryRun: false,
  runId: 'mig_<timestamp_o_slug>'
})
```

Pasos internos:

1. Si `migrationRuns/{runId}` ya `completed` → return `skipped`.
2. Upsert meta bitácora workspace.
3. Batches de entries (chunks 400) con `merge: true`.
4. Por cada problem: si ticket legacy no existe → transacción (ticket + event + counter).
5. Escribir `migrationRuns` status `completed` con listas de ids.

### Fase C — Verificación

- Contar entries por stage en UI / consola.
- Abrir tickets `legacy_*` y timeline (`creacion` migrada).
- Confirmar bitácora personal sin cambios.
- Aging: tickets cerrados migrados quedan frozen; abiertos usan `lastProgressAt` de import (revisar si hace falta ajuste operativo).

### Fase D — Reverso (si hace falta)

```text
revertMigration(db, workspaceId, runId)
```

1. Borra entries listadas en el run (batches).
2. Borra tickets + sus events.
3. Marca run `reverted` (+ `revertedAt`).
4. **No** elimina automáticamente el doc meta de bitácora workspace (queda marcado el run; limpieza manual si se desea).

## 9. Idempotencia y concurrencia

| Escenario | Resultado |
|-----------|-----------|
| Mismo `runId` completed | Skip |
| Re-run con otro `runId` | Entries merge mismos ids; tickets existentes se omiten |
| Dos clientes same-time | `merge` + skip ticket existente mitigan duplicados |
| Fallo a mitad | Run puede no estar `completed`; reintentar con cuidado; preferir nuevo runId solo tras inspeccionar |

## 10. Criterios de aceptación

- [ ] Origen personal intacto.
- [ ] Nº entries migradas = plan (salvo skips documentados).
- [ ] Ningún `createdBy` inventado.
- [ ] Problemas → tickets con `legacy.source = personal_problem`.
- [ ] Códigos `CV-####` únicos vía contador.
- [ ] `revertMigration` deja de listar esos tickets/entries.
- [ ] Sin datos económicos en ningún payload.

## 11. Riesgos

| Riesgo | Mitigación |
|--------|------------|
| Rules no desplegadas | Bloquear migración en prod hasta aprobación |
| Contador CV avanzado tras revert | Aceptable (huecos en secuencia); no reutilizar números |
| Meta bitácora queda tras revert | Limpieza manual o mejora futura |
| Problems sin `id` | Id `legacy_…_unknown` — posible colisión si hay varios; revisar datos |
| Aging “falso” por `lastProgressAt` de import | Revisar tickets abiertos post-mig |

## 12. Rollout sugerido

1. Workspace `cannavital` + 1–2 admins.
2. Migrar **una** bitácora piloto (dryRun → real → verificar).
3. Entrenar equipo en Operaciones/Alertas (ver `MANUAL_DE_USO.md`).
4. Migrar resto bajo demanda; mantener personal como fuente de verdad histórica hasta confianza.
5. Documentar cada `runId` en acta interna.

## 13. API de referencia

| Función | Rol |
|---------|-----|
| `migrateBitacoraToWorkspace(...)` | Copia / dryRun |
| `revertMigration(db, workspaceId, runId)` | Undo del run |
| `legacyEntryId` / `legacyProblemTicketId` | `js/core/ids.js` |

Exposición típica vía `window.BHS` desde `js/app/boot.js` (según cableado de la rama).
