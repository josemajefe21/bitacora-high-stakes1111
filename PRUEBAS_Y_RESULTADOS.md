# Pruebas y resultados

## 1. Objetivo

Registrar qué se prueba, cómo ejecutarlo y el resultado observado.  
Incluye **placeholders** para corridas con emuladores Firebase (rellenar tras cada ejecución).

## 2. Alcance cubierto

### Unitarias (`tests/unit/`, `node:test`)

| Archivo | Cubren |
|---------|--------|
| `dates.test.js` | Días calendario AR, `calendarDaysBetween`, parse local, `addCalendarDays` |
| `aging.test.js` | Bandas, inactividad, freeze en completados, `nextReviewAt`, alertas |
| `stateMachine.test.js` | Transiciones válidas/inválidas, payloads de completar/espera/cancelar |
| `dedupe.test.js` | Idempotencia / ids deterministas (legacy, recurrentes, códigos) |
| `escape.test.js` | `escapeHtml` ante XSS básico |
| `usernames.test.js` | Normalización, formato `@`, validación 3–24 `[a-z0-9_]` |
| `agenda.test.js` | TZ `America/Argentina/Tucuman`, clasificación día, colectiva=1 evento, marcadores ticket, `dueReminders`, ids `rec_*` |

### Reglas (`tests/rules/`)

| Archivo | Cubren |
|---------|--------|
| `workspace.rules.test.js` | Membership, approved, ws admin, events inmutables, pending, no self-escalation |
| `identity.rules.test.js` | Claim username propio; no claim ajeno; notifications solo owner; observer no escribe entries; history Agenda inmutable |

### Fuera de esta batería (manual / futuro)

- UI E2E en navegador (FAB, kanban, diálogos add/replace, Agenda mes/semana).
- Carga real de producción.
- Performance de batches de migración masiva.
- **Aceptación 3 usuarios** (ver §6b).

## 3. Cómo ejecutar

Desde `tests/`:

```bash
cd tests
npm install
npm run test:unit
npm run test:rules
# o todo:
npm test
```

`test:rules` usa:

```text
firebase emulators:exec --only firestore,auth --project bitacora-high-stakes
```

**App manual con emuladores:** abrir `http://localhost:…/indexPVZ.html?emulator=1` (Auth 9099, Firestore 8080). Sin ese query, incluso en localhost, **no** se conectan emuladores.

## 4. Resultados — unitarias

> Rellenar tras cada corrida.

| Fecha | Commit/rama | Comando | Resultado | Notas |
|-------|-------------|---------|-----------|-------|
| 2026-12-02 | `feat/workspace-colaborativo` | `npm run test:unit` | PASS | 27 passed, 0 failed (7 suites) |
| 2026-12-02 | `feat/workspace-colaborativo` + Agenda/Instituciones | `npm run test:unit` | PASS | 36 passed, 0 failed (9 suites: +usernames, +agenda) |
| | | | | |

### Checklist unitario esperado

- [x] dates: mismo día = 0; día siguiente = 1; sin shift UTC en `parseLocalDate`
- [x] aging: bandas por maxDays; completed frozen; waiting usa `nextReviewAt`; meta no en `PROGRESS_EVENTS`
- [x] stateMachine: transición ilegal rechazada; completar sin resultado falla
- [x] dedupe: `legacy_*` y `rec_*` estables; conteo colectivo sin doble ticket
- [x] escape: `<script>` → entidades
- [ ] usernames: normalize/format/validate (correr `npm run test:unit` post-merge Agenda)
- [ ] agenda: TZ Tucumán; colectiva única; planned no auto-completa; dueReminders

## 5. Resultados — reglas + emuladores

> Placeholders — completar con salida real de emulators.

| Fecha | Commit/rama | Emulators | Resultado | Notas |
|-------|-------------|-----------|-----------|-------|
| 2026-12-02 | `feat/workspace-colaborativo` | firestore+auth | PASS | 6 passed (outsider, pending, member, no escalate, events immutable, forged author) |
| 2026-12-02 | + Agenda/Instituciones | firestore+auth | PASS | 11 passed (+ usernames, notifications isolation, observer no-write, agenda history immutable) |
| | | | | |

### Matriz de casos de reglas (esperados)

| Caso | Esperado |
|------|----------|
| Pending lee/escribe bitácora ajena | DENY |
| Approved owner escribe su bitácora | ALLOW |
| No-member lee `workspaces/cannavital` | DENY |
| Active member crea ticket con `createdByUid` propio | ALLOW |
| Member actualiza event existente | DENY |
| Member borra event | DENY |
| Member se actualiza a sí mismo en `members/{uid}` | DENY |
| Ws admin actualiza otro member | ALLOW |
| Superadmin by email | ALLOW según rules |
| Superadmin by `system/admins/{uid}` | ALLOW |
| Create user self como approved sin ser superadmin | DENY (debe pending) |
| Claim `usernames/x` con uid propio | ALLOW |
| Claim username con uid ajeno | DENY |
| Leer `users/{otro}/notifications` | DENY |
| Observer escribe entry institucional | DENY |
| Update history de Agenda | DENY |

### Log de emulador (pegar)

```text
[PLACEHOLDER] Firebase emulators started…
[PLACEHOLDER] ✔ workspace.rules.test.js (N)
[PLACEHOLDER] exit code: 0
```

## 6. Resultados — smoke manual (app)

| Fecha | Escenario | Resultado | Notas |
|-------|-----------|-----------|-------|
| _…_ | Login approved + member → Operaciones lista tickets | ⬜ | |
| _…_ | FAB crea CV-#### | ⬜ | |
| _…_ | Completar exige resultado | ⬜ | |
| _…_ | Alertas muestra vencidos/bloqueados | ⬜ | |
| _…_ | Guardado personal add vs replace | ⬜ | |
| _…_ | Export tickets sin campos económicos | ⬜ | |
| _…_ | Abrir app genera recurrente `rec_*` | ⬜ | |
| _…_ | dryRun migración | ⬜ | |
| _…_ | SW v12 no sirve HTML por `/js/*.js` | ⬜ | |
| _…_ | Claim `@username` + invite + accept | ⬜ | |
| _…_ | Agenda crear evento colectiva / plan semana | ⬜ | |

## 6b. Aceptación 3 usuarios (req. 35–47)

Escenario objetivo: tres integrantes en `cannavital` (admin / member / observer).  
Flujo UI: Equipo (`@usuario` + Invitar) → campana Notificaciones (Aceptar/Rechazar) → misma bitácora institucional en selector.

| Fecha | Paso | Resultado | Notas |
|-------|------|-----------|-------|
| _…_ | U1 crea/asegura institución CannaVital; claim `@admin` | ⬜ | |
| _…_ | U1 admin invita a U2 `@…` (member) y U3 `@…` (observer vía access) | ⬜ | |
| _…_ | U2/U3 ven invitación en campana y aceptan/rechazan | ⬜ | |
| _…_ | U2 acepta → `active` member; escribe entry institucional; U1 lo ve en tiempo real | ⬜ | listener entries |
| _…_ | U3 observer lee Agenda/tickets/bitácora; **no** escribe entries (rules) | ⬜ | |
| _…_ | Los tres ven el mismo evento colectiva (1 doc) + RSVP | ⬜ | |
| _…_ | Ticket/jornada compartida; autoría individual visible | ⬜ | |
| _…_ | U2 planifica semana; sin horas ni economía en UI/export | ⬜ | |
| _…_ | Migración dry-run + copia de bitácora personal → institucional | ⬜ | originales intactos |
| _…_ | Desvincular U2: sin acceso; registros y autoría conservados; tickets flagged | ⬜ | |
| _…_ | Separación: datos de otra institución inaccesibles | ⬜ | |
| _…_ | Exportación técnica independiente de la bitácora | ⬜ | |

## 7. Regresión preservada

Verificar que **sigue funcionando** tras la evolución:

- [ ] Bitácoras personales CRUD en path `users/{uid}/bitacoras`
- [ ] Export legado JSON
- [ ] Pending no opera
- [ ] Persistencia offline (sin `?emulator=1`)
- [ ] Vercel rewrite no intercepta `/js/` ni `/css/`

## 8. Deploy de rules — gate de calidad

Antes de publicar rules nuevas:

1. `npm test` en `tests/` en verde.
2. Diff `firestore.rules` ↔ `deployed-firestore.rules` revisado.
3. **Aprobación explícita** (política del proyecto).
4. Anotar aquí:

| Fecha deploy | Aprobador | Proyecto Firebase | Observación |
|--------------|-----------|-------------------|-------------|
| 2026-12-02 | — | bitacora-high-stakes | Ruleset desplegado **igual al local anterior**; **nuevas rules NO desplegadas** |
| _próximo_ | _nombre_ | | |

## 9. Limitaciones conocidas de la suite

- Recurrentes: no hay test de “cron”; solo idempotencia de ids / generación invocable.
- Migración: lógica cubierta parcialmente vía dedupe/ids; E2E Firestore de `revertMigration` puede requerir caso rules+integration adicional.
- Aging UI visual (colores CSS) no assertado en unit.
- Team stats: agregaciones; conviene smoke manual con fixtures.

## 10. Resumen ejecutivo

| Área | Estado documentación |
|------|----------------------|
| Unit dates/aging/stateMachine/dedupe/escape | Cubiertas por diseño; **resultado numérico → tabla §4** |
| Unit usernames/agenda | Añadidas; rellenar PASS en §4 tras corrida |
| Rules + emulators (workspace + identity) | Suite lista; **resultado → tabla §5** |
| Aceptación 3 usuarios | **Placeholders §6b** |
| Rules en producción (workspace/agenda) | **Pendiente de aprobación/deploy** |
| Producción personal | Preservada; no bloqueada por tests nuevos |

Re-ejecutar y completar placeholders en cada release candidate de `feat/workspace-colaborativo`.
