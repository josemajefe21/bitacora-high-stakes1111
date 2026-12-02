# Auditoría inicial — Bitácora High Stakes

Fecha: 2026-12-02  
Commit de referencia: `778639e`  
Rama de trabajo: `feat/workspace-colaborativo`  
Tag de respaldo: `baseline-778639e`  
Producción: https://bitacora-high-stakes.vercel.app/  
Repo: https://github.com/josemajefe21/bitacora-high-stakes1111

## 1. Qué corre realmente en producción

| Archivo | Rol | Cargado por |
|---------|-----|-------------|
| `indexPVZ.html` | HTML + CSS inline + lógica (~7509 líneas, script 2309–7507) | rewrite Vercel |
| `firebase-config.js` | Init Auth/Firestore + persistencia offline | `<script>` |
| `design-system.css` | Tokens y componentes UI | `<link>` |
| `sw.js` | Service Worker `bitacora-cache-v11` | registro en script |
| `manifest.json` | PWA | `<link rel="manifest">` |
| Firebase compat 10.7.1 (CDN) | Auth + Firestore | `<script>` gstatic |

El rewrite `/(.*)` → `/indexPVZ.html` y el fallback del SW hacen que un JS/CSS inexistente pueda devolver HTML.

## 2. Código huérfano (publicado pero no referenciado)

No hay `<script src>` ni `import` hacia:

- `main.js`, `sidebar.js`
- `js/auth.js`, `js/stats.js`, `js/storage.js` (importan `notifications.js` inexistente)
- `emergency-fix.js`, `emergency-firebase-fix.js`, `data-protection-system.js`, `recovery-script.js`, `SOLUCION_COMPLETA.js`, `clean-fake-entries.js`
- `setup-complete.js`, `setup-firebase.js`, `auto-setup.js`, `auto-update-url.js`, `FIX_ICON_PROBLEM.js`
- Documentación `.md` operativa

Decisión: no eliminar. En Fase 6 se mueven a `legacy/` y se excluyen del deploy.

## 3. Inventario funcional (script inline)

~185 funciones. Dominios:

1. Auth / aprobación de cuentas (`routeAuthenticatedUser`, `setAccountStatus`, gate pending/rejected)
2. Bitácoras personales (`createNewBitacora`, `saveBitacoraToFirestore`, `loadUserBitacoras`, papelera)
3. Registros diarios (`saveEntry`, `saveEditedEntry`, `getEntries`, historial, calendario)
4. Resumen semanal + “IA” heurística local (sin API externa)
5. Problemas (`bitacora.problems[]`)
6. Admin (cuentas, avisos, bitácoras ajenas)
7. Export / share
8. Autosave local + Firestore cada 30 s
9. Modo oscuro / sidebar / vistas (`setAppView`)

Vistas actuales: `inicio`, `bitacora`, `cultivos`, `calendario`, `estadisticas`, `recursos`, `configuracion`, `administracion`.

## 4. Modelo de datos actual

```
users/{uid}
  bitacoras/{bitacoraId}   ← documento único con entries{vege,flora,general}[] y problems[]
  trash/{bitacoraId}
adminNotifications/{id}
```

- Persistencia: `set()` completo del documento bitácora (sin merge, sin transacciones).
- Entradas: sin `id`; clave lógica `(stage, date)`.
- Problemas: `id = Date.now().toString()`, sin autor.
- Papelera: retención 7 días con purge automático.

## 5. Hallazgos críticos

### Pérdida / concurrencia (alta)

- `saveBitacoraToFirestore` + autosave 30 s → last-write-wins entre pestañas/dispositivos.
- `saveEntry` reemplaza silenciosamente el registro del mismo día/etapa.
- `saveEditedEntry` pierde `createdAt` y puede duplicar al cambiar fecha.
- Límite práctico de 1 MiB por documento Firestore.

### Fechas (media–alta)

- `new Date('YYYY-MM-DD')` = UTC medianoche vs semanas en hora local → off-by-one en AR.
- Claves admin con día UTC (`toISOString().slice(0,10)`).

### Lógica (media)

- Admin lee `entries.problems`; el tracker usa `bitacora.problems` → siempre 0 en panel admin.
- Resumen semanal deduplica por fecha solo en etapa `general`.
- `deleteBitacora` duplicada: gana la de papelera (línea ~7504); la de ~5554 es código muerto.
- `previewTrashedBitacora` roto (`alert && restore`).

### Seguridad (alta para Workspace)

- Superadmin por email hardcodeado, sin `email_verified`.
- Excepciones de compatibilidad en reglas (`!exists(users/uid)`, sin campo `status`).
- Pendientes/rechazados pueden crear `adminNotifications`.
- 88 `innerHTML` sin escape (historial, problemas, papelera, selector, info).
- `verifyEditPassword` con secreto en cliente.
- `localStorage` global sin uid; caché Firestore sin `clearPersistence` al logout.
- XSS entre usuarios se vuelve crítico en Workspace compartido.

### Reglas desplegadas

Descarga 2026-12-02 vía Firebase Rules API (ruleset `a55109a3-49fc-4998-90aa-ce921e0a5f91`):

**El archivo local `firestore.rules` es idéntico al ruleset desplegado.**

Sondeo anónimo: `users`, `workspaces`, `adminNotifications` → HTTP 403 (no abierto).

No existe colección `workspaces` en reglas actuales.

## 6. Dependencias y globals relevantes

Globals del monolito: `currentUser`, `isAuthenticated`, `isSuperAdmin`, `userBitacoras`, `selectedBitacora`, `selectedMood`, `selectedStage`, `didWater`, `cepas`, `luces`, `extractores`, `currentWeekOffset`.

Servicios Firebase globales: `auth`, `db`, `SUPERADMIN_EMAIL`.

## 7. Línea base de pruebas (Fase 0)

Flujos a caracterizar sin modificar comportamiento:

1. Login / pending / approved
2. Crear bitácora
3. Guardar registro (y mismo día = reemplazo)
4. Editar registro
5. Resumen semanal / navegación de semanas
6. Problemas CRUD
7. Export JSON (`{ bitacora, exportDate }`)
8. Papelera / restaurar
9. Logout (verificar qué NO se limpia)

Errores conocidos documentados como “comportamiento actual”, no como fallos de la suite.

## 8. Decisiones de conservación

| Conservar | Motivo |
|-----------|--------|
| Bitácoras personales `users/{uid}/bitacoras` | Identidad y datos históricos |
| Export `{ bitacora, exportDate }` | Compatibilidad |
| Stack Firebase Auth + Firestore + JS + Vercel | Restricción |
| Papelera 7 días en personales | Comportamiento esperado |
| `verifyEditPassword` | Documentar; no cambiar en Fase 0–1 |
| Email superadmin en reglas | Mantener hasta UID verificado |

| Corregir incrementalmente | Motivo |
|---------------------------|--------|
| `id` por entrada + pregunta agregar/reemplazar | Concurrencia y trazabilidad |
| Escape HTML | XSS |
| localStorage por uid + limpieza de sesión | Fuga entre cuentas |
| SW / vercel rewrite de assets | HTML por JS |
| Admin `problemEntries` | Bug de datos |
| Fechas con calendario AR | Off-by-one |

## 9. Entorno de desarrollo

- JDK 21 Temurin instalado (emuladores).
- Emuladores: Auth 9099, Firestore 8080, UI 4000.
- Tests en `tests/` (package separado para no afectar `npm install` de Vercel).
- Nada se despliega a producción sin aprobación explícita.
