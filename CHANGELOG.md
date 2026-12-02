# Changelog

Formato basado en Keep a Changelog. Versiones orientadas al producto Workspace.

## [Unreleased] — Workspace colaborativo

Rama: `feat/workspace-colaborativo`  
Baseline: commit `778639e` / tag `baseline-778639e`

### Añadido

- Modelo Firestore `workspaces/{wid}` con subcolecciones:
  `members`, `tickets`, `tickets/{id}/events`, `bitacoras`, `bitacoras/{id}/entries`,
  `categories`, `settings`, `recurringTemplates`, `migrationRuns`.
- Workspace inicial **cannavital**; códigos de ticket **CV-0001+** vía `settings/counters`.
- Módulos ES:
  - `js/core` — escape, dates, ids, clock, session, appBridge
  - `js/workspaces` — ensure, members
  - `js/tickets` — constants, stateMachine, service, ui
  - `js/alerts/aging` — bandas e intervención
  - `js/analytics/teamStats` — métricas de equipo
  - `js/team/recurring` — plantillas y generación al abrir
  - `js/migrations/personalToWorkspace` — copia reversible
  - `js/services/bitacoraRepo` — personal vs workspace
  - `js/exports/workspaceExport` — exports técnicos + backup
  - `js/app/boot.js` — arranque colaborativo
- UI: paneles **Operaciones**, **Equipo**, **Alertas** + FAB ticket rápido; `css/operations.css`.
- Reglas locales: membership, `isApproved`, `isWsAdmin`, superadmin email **OR** `system/admins/{uid}`, events inmutables, pending sin acceso operativo, sin auto-escalada.
- Aging por días calendario `America/Argentina/Buenos_Aires`.
- Migración opcional con ids `legacy_*` y `revertMigration`.
- Recurrentes con ids `rec_{template}_{date}` (limitación: solo al abrir app).
- Suite `tests/` con `node:test` y `@firebase/rules-unit-testing`.
- Documentación: `ARQUITECTURA.md`, `MODELO_DE_DATOS.md`, `SEGURIDAD_Y_PERMISOS.md`,
  `PLAN_DE_MIGRACION.md`, `MANUAL_DE_USO.md`, `PRUEBAS_Y_RESULTADOS.md`.

### Cambiado

- Guardado personal: diálogo add vs replace mismo día; ids de entry; preservar `createdAt` al editar;
  dirty-flag autosave; localStorage acotado; `problemEntries` desde `bitacora.problems`;
  `escapeHtml` en historial/problemas.
- `sw.js` → **v12**: sin fallback HTML para peticiones JS/CSS.
- `vercel.json`: rewrite SPA evita rutas de assets (`js/`, `css/`, …).
- `firebase-config.js`: emuladores solo en localhost/127.0.0.1 con `?emulator=1`.
- `firestore.rules` (archivo local) ampliado para workspace — **pendiente de deploy**.

### Preservado

- Bitácoras personales en `users/{uid}/bitacoras/{id}` (producción).
- Flujo Auth + aprobación pending/approved.
- Export JSON legado de bitácora personal.
- Stack vanilla JS + Firebase + Vercel sin rebuild.
- Política: no deploy de rules/indexes/merge a `main` sin aprobación.

### No incluido / no hecho

- Rebuild a framework SPA.
- Datos económicos en tickets o exports.
- Scheduler backend para recurrentes.
- Despliegue de las **nuevas** Firestore rules (requiere aprobación).
- Migración automática masiva de todas las bitácoras personales.

### Seguridad / ops

| Ítem | Estado |
|------|--------|
| Ruleset desplegado 2026-12-02 | Idéntico al local **previo** a este cambio |
| Rules workspace nuevas | **NO desplegadas** |
| Deploy futuro | Solo con aprobación explícita |

---

## [1.0.0] — Baseline pre-workspace

Estado del producto en `778639e` / `baseline-778639e`:

- Bitácora personal de cultivo (etapas, historial, problemas).
- Firebase Auth/Firestore, PWA, Vercel.
- Superadmin y aprobación de usuarios.
- Sin modelo colaborativo de tickets/workspace.

---

## Notas de versionado

- Este changelog cubre la evolución **documentada** hacia Workspace; no lista cada hotfix histórico de carpetas `SOLUCION_*.md` del repo.
- Tras cada deploy de rules, anotar fecha y referencia al diff vs `deployed-firestore.rules`.
