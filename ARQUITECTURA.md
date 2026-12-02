# Arquitectura — Bitácora High Stakes (Workspace colaborativo)

## 1. Resumen

Esta evolución convierte Bitácora High Stakes en un **Workspace colaborativo** sin reconstruir la aplicación. Se mantiene el stack existente (**vanilla JS + Firebase Auth/Firestore + Vercel**) y se añaden módulos ES6, paneles de operaciones/equipo/alertas y rutas Firestore de workspace.

| Aspecto | Estado |
|--------|--------|
| Stack | Sin rebuild: HTML/CSS/JS + Firebase + Vercel |
| Rama de trabajo | `feat/workspace-colaborativo` |
| Baseline | commit `778639e` / tag `baseline-778639e` |
| Producción personal | Sigue en `users/{uid}/bitacoras/{id}` |
| Workspace inicial | `cannavital` (códigos de ticket `CV-0001`…) |

## 2. Qué se preservó

- Bitácoras personales en documento único bajo `users/{uid}/bitacoras/{id}`.
- Auth Firebase, aprobación de usuarios (`pending` / `approved`), rol superadmin.
- UI legacy de cultivo (etapas vege/flora/general, problemas, historial).
- Export JSON legado de bitácora personal.
- Despliegue estático en Vercel sin bundler ni build step obligatorio.
- Persistencia offline de Firestore (excepto cuando se usan emuladores).

## 3. Qué cambió

- Capas nuevas bajo `js/` (core, workspaces, tickets, alerts, analytics, team, migrations, exports, services, app).
- Paneles **Operaciones**, **Equipo**, **Alertas** + FAB de ticket rápido; estilos en `css/operations.css`.
- Modelo Workspace con membresía, tickets con máquina de estados y eventos inmutables.
- Envejecimiento (aging) por días calendario en `America/Argentina/Buenos_Aires`.
- Migración opcional y reversible personal → workspace.
- Plantillas recurrentes (generación al abrir la app).
- Exportaciones técnicas independientes (sin datos económicos).
- Mejoras de guardado personal: add vs replace mismo día, ids de entrada, `createdAt` preservado, dirty-flag, localStorage acotado, `escapeHtml`.
- `sw.js` **v12**: sin fallback HTML para JS/CSS.
- `vercel.json`: rewrite SPA que **excluye** rutas de assets (`js/`, `css/`, etc.).
- Emuladores solo con `localhost` + `?emulator=1`.

## 4. Qué no se hizo (fuera de alcance)

- Rebuild a SPA framework (React/Vue/etc.).
- Backend propio o Cloud Functions obligatorias.
- Datos económicos / costos / facturación en exports o tickets.
- Scheduler en background para recurrentes (solo al abrir la app).
- Deploy automático de reglas/índices a producción sin aprobación.
- Unificación forzada: las bitácoras personales de producción **no** se migran solas.

## 5. Capas y módulos

```
indexPVZ.html / main.js / auth / UI legacy
        │
        ▼
js/app/boot.js  ← puente colaborativo (BHS globals, paneles, FAB)
        │
   ┌────┴────┬──────────┬───────────┬────────────┐
   ▼         ▼          ▼           ▼            ▼
workspaces  tickets   alerts     analytics     team/recurring
   │         │          │           │            │
   └────┬────┴────┬─────┴─────┬─────┴────────────┘
        ▼         ▼           ▼
     migrations  bitacoraRepo  exports
        │
        ▼
   js/core (escape, dates, ids, clock, session, appBridge)
        │
        ▼
   Firebase Auth + Firestore (+ emulators opcionales)
```

### 5.1 `js/core`

| Módulo | Rol |
|--------|-----|
| `escape.js` | `escapeHtml` para historial/problemas/UI |
| `dates.js` | Días calendario AR (`America/Argentina/Buenos_Aires`) |
| `ids.js` | Ids aleatorios y deterministas (`legacy_*`, `rec_*`, códigos `CV-####`) |
| `clock.js` | Reloj inyectable (tests / tiempo cliente) |
| `session.js` | Tracking de escrituras y listeners |
| `appBridge.js` | Puente con globals legacy (`showToast`, bitácora seleccionada, sync) |

### 5.2 Dominio colaborativo

| Carpeta | Responsabilidad |
|---------|-----------------|
| `js/workspaces` | `ensureWorkspace`, miembros, constants (`cannavital`) |
| `js/tickets` | constants, stateMachine, service, ui (kanban, métricas, FAB) |
| `js/alerts` | Aging, bandas, clasificación de alertas |
| `js/analytics` | Estadísticas de equipo (sin horas económicas) |
| `js/team` | Plantillas recurrentes y generación al abrir |
| `js/migrations` | Copia reversible personal → workspace |
| `js/services/bitacoraRepo.js` | Personal (doc) vs workspace (entries subcolección) |
| `js/exports` | Exports técnicos + backup + legado |
| `js/app/boot.js` | Arranque colaborativo, navegación, exposición `window.BHS` |

## 6. Flujo de arranque

1. Carga HTML + scripts legacy + Firebase (`firebase-config.js`).
2. Auth: login → documento `users/{uid}` (`pending` no opera datos sensibles de workspace).
3. `initCollaborativeApp()` registra el bridge, cablea nav/FAB y expone API.
4. Si hay membresía activa en `cannavital` (u otro wid): carga tickets/miembros; genera ocurrencias recurrentes pendientes.
5. Vistas: bitácora personal (legacy) o paneles Operaciones / Equipo / Alertas.

## 7. Hosting y assets

### Vercel (`vercel.json`)

- Rewrite a `indexPVZ.html` **solo** para aceptaciones HTML y **excluyendo** prefijos `js/`, `css/`, `icons/`, `tests/`, `legacy/`.
- Headers `must-revalidate` en `sw.js`, `manifest.json`, `firebase-config.js`, `js/*`, `css/*`.

### Service Worker (`sw.js` v12)

- Cache de app shell.
- **No** servir HTML como fallback de peticiones JS/CSS (evita MIME/`text/html` en módulos).

### Emuladores

- Solo si hostname es `localhost`/`127.0.0.1` **y** query `?emulator=1`.
- Auth `:9099`, Firestore `:8080`. Persistencia offline deshabilitada en ese modo.

## 8. Seguridad (visión arquitectónica)

Las reglas viven en `firestore.rules` (ver `SEGURIDAD_Y_PERMISOS.md`):

- Membresía activa + usuario `approved`.
- Admin de workspace vs miembro.
- Superadmin por email **o** `system/admins/{uid}`.
- Eventos de ticket **inmutables** (create-only).
- Sin auto-escalada de privilegios (`keepsPrivileges`).

**Importante:** el ruleset desplegado el **2026-12-02** coincidía con el archivo local *anterior* a estos cambios. Las **nuevas** reglas **no están desplegadas**; requieren aprobación explícita. Nunca desplegar rules/indexes/merge a `main` sin aprobación.

## 9. Tests

- Unitarios (`node:test`) en `tests/unit/`: dates, aging, stateMachine, dedupe, escape.
- Reglas con `@firebase/rules-unit-testing` + emuladores en `tests/rules/`.
- Detalle en `PRUEBAS_Y_RESULTADOS.md`.

## 10. Decisiones de diseño

1. **Evolución, no rewrite** — menor riesgo sobre bitácoras personales en producción.
2. **Ids deterministas** en migración y recurrentes — idempotencia ante concurrencia.
3. **Event sourcing ligero** en tickets — timeline auditable; eventos no se editan/borran por cliente.
4. **Días calendario AR** — aging y vencimientos alineados al huso operativo, no a bloques de 24 h UTC.
5. **Separación personal / workspace** — producción personal intacta hasta migración opcional.

## 11. Referencias

- `MODELO_DE_DATOS.md` — esquemas Firestore
- `SEGURIDAD_Y_PERMISOS.md` — reglas y roles
- `PLAN_DE_MIGRACION.md` — copia reversible
- `MANUAL_DE_USO.md` — operación diaria
- `CHANGELOG.md` — historial de cambios
- `PRUEBAS_Y_RESULTADOS.md` — batería de pruebas
