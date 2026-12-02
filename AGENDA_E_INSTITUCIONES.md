# Agenda e Instituciones — mapa requisitos → implementación

Resumen corto de los requisitos **25–47** (extensión Agenda + Instituciones sobre el Workspace §§1–24) y dónde viven en el código. Detalle de esquemas/reglas: `MODELO_DE_DATOS.md`, `SEGURIDAD_Y_PERMISOS.md`, `ARQUITECTURA.md`.

**Convención:** Institución ≡ Workspace (`workspaces/{wid}`). TZ: `America/Argentina/Tucuman`.

| Req | Requisito (resumen) | Implementación |
|-----|---------------------|----------------|
| 25 | Nombrar “institución” sin romper el modelo workspace | UI selector + docs; misma colección Firestore |
| 26 | Selector de institución activa | `js/app/boot.js` → `switchInstitution` / `updateInstitutionSelector` |
| 27 | `@username` único, sin email en directorio | `usernames/{normalized}` + `js/identity/usernames.js` |
| 28 | Reglas de formato 3–24 `[a-z0-9_]` | `validateUsername` / claim transaccional |
| 29 | Invitar por `@username` | `js/workspaces/invitations.js` → `inviteByUsername` |
| 30 | Precrear member `invited`; aceptar → `active` | invitations + rules member update invitee |
| 31 | Roles admin / member / observer | `MEMBER_ACCESS`; `isWsWriter` = admin\|member |
| 32 | Observer solo lectura en bitácora/tickets/agenda write | rules entries/tickets/events; test identity |
| 33 | Bitácoras institucionales solo bajo workspace | `js/workspaces/institutionalBitacora.js` |
| 34 | Una sola fuente de verdad compartida | Sin espejo por usuario; entries subcolección; bridge UI `institutionalBridge.js` + selector |
| 35 | Incorporación **copy** (default) vs **transfer** | `incorporatePersonalBitacora({ mode })`; UI Equipo + dry-run + respaldo JSON previo |
| 36 | Agenda independiente del calendario técnico | `workspaces/{wid}/events` ≠ cultivo ≠ ticket events |
| 37 | Vistas mes / semana / día | `js/agenda/ui.js` + `refreshAgenda` |
| 38 | Eventos individuales y colectivos (1 doc colectiva) | `kind`, `classifyDayEvents` |
| 39 | Respuestas de invitados a eventos | `events/{id}/responses/{uid}` + RSVP en `refreshAgenda` |
| 40 | Historial append-only de Agenda | `events/{id}/history`; update/delete deny |
| 41 | Plan diario = intención, no fichaje | `dailyPlans`; nota “sin plan ≠ inactivo” |
| 42 | Planificar semana / copiar semana | `planWholeWeek`, `copyWeekPlan` |
| 43 | Recurrencias de Agenda al abrir app | `recurrences` + `generateRecurringOccurrences` |
| 44 | Listeners tiempo real de eventos | `listenEvents` onSnapshot; entries institucionales `listenInstitutionalEntries` |
| 45 | Notificaciones in-app owner-only | `users/{uid}/notifications` + Aceptar/Rechazar invitación en campana |
| 46 | Recordatorios al abrir; push no prometido | `dueReminders` + `js/notifications/push-eval.md` |
| 47 | Sin tracking de horas / economía | Exports y UI de Agenda/planes sin horas |

## Fuera de alcance explícito

- FCM/Web Push en background (evaluado, no implementado como servicio).
- Deploy de rules nuevas sin aprobación.
- Cron servidor para recurrencias o recordatorios.

## Pruebas asociadas

- Unit: `tests/unit/usernames.test.js`, `tests/unit/agenda.test.js`
- Rules: `tests/rules/identity.rules.test.js`
- Manual 3 usuarios: placeholders en `PRUEBAS_Y_RESULTADOS.md` §6b
