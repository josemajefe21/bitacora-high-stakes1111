# Manual de uso — Workspace colaborativo

## 1. Alcance

Guía práctica para operar Bitácora High Stakes tras la evolución a **Workspace** (sin rebuild).  
Complementa la bitácora personal de cultivo; no la reemplaza automáticamente.

**Workspace por defecto:** CannaVital (`cannavital`).  
**Códigos de ticket:** `CV-0001`, `CV-0002`, …

## 2. Requisitos

- Cuenta Firebase Auth del proyecto.
- Usuario con `status: approved` (si estás `pending`, espera aprobación).
- Membresía `active` en el workspace para paneles Operaciones / Equipo / Alertas.
- Navegador moderno; PWA opcional (`sw.js` v12).

## 3. Qué sigue igual (personal)

- Crear/abrir bitácoras bajo tu usuario.
- Registrar días vege / flora / general.
- Problemas en la bitácora personal.
- Export JSON legado de la bitácora seleccionada.

### 3.1 Guardado mejorado de entradas

Al guardar un día que ya tiene registro, la app pregunta:

- **Añadir** otra entrada el mismo día, o
- **Reemplazar** la existente.

Además:

- Cada entrada tiene id interno.
- Editar no pisa `createdAt`.
- Autosave con dirty-flag; almacenamiento local acotado.
- Textos de historial/problemas escapados (XSS).

## 4. Navegación colaborativa

Paneles nuevos (botones `data-nav`):

| Vista | Uso |
|-------|-----|
| **Operaciones** | Métricas, kanban/lista de tickets, timeline |
| **Equipo** | Miembros, estadísticas de equipo |
| **Alertas** | Colas: sin responsable, vencidos, bloqueados, etc. |

**FAB (botón flotante):** ticket rápido sin salir del flujo.

Estilos: `css/operations.css`.

## 5. Tickets — ciclo de vida

### 5.1 Crear

1. FAB o formulario en Operaciones.
2. Completar título (obligatorio), tipo, categoría, prioridad, responsable opcional.
3. Tipo `actividad_realizada` puede nacer ya `completado` (exige resultado/ejecutor en validación).
4. Se asigna código `CV-####` automático.

### 5.2 Estados y transiciones

```
pendiente → en_proceso | en_espera | bloqueado | completado | cancelado
en_proceso → en_espera | bloqueado | en_revision | completado | cancelado
en_espera → pendiente | en_proceso | bloqueado | cancelado
bloqueado → pendiente | en_proceso | en_espera | cancelado
en_revision → en_proceso | completado | cancelado
completado → en_proceso          (reapertura)
cancelado → pendiente            (reapertura)
```

### 5.3 Reglas de negocio al cambiar estado

| Destino | Exige |
|---------|-------|
| `completado` | Resultado + ≥1 ejecutor |
| `en_espera` / `bloqueado` | Motivo + `nextReviewAt` |
| `cancelado` | Justificación |

### 5.4 Progreso vs meta

- Comentarios de **avance** / cambios de estado relevantes actualizan `lastProgressAt`.
- Editar solo metadatos **no** reinicia el contador de inactividad (aging).

## 6. Aging y Alertas

Zona horaria operativa: **America/Argentina/Buenos_Aires** (días de calendario, no bloques de 24 h).

### Bandas de inactividad (por defecto)

| Días | Banda |
|------|-------|
| ≤2 | verde |
| ≤5 | amarillo |
| ≤9 | naranja |
| ≤14 | rojo |
| >14 | rojo_intenso |

Comportamiento:

- Ticket **completado/cancelado**: aging **congelado**.
- **en_espera / bloqueado**: intervención según `nextReviewAt`.
- Abandonado (heurística): inactividad ≥15 y no `en_proceso`.

### Colas del centro de alertas

- Sin responsable  
- Sin iniciar  
- Sin avances (≥3 días)  
- Vencidos  
- Bloqueados  
- Revisiones pendientes  
- Críticos  

## 7. Equipo y estadísticas

La vista Equipo muestra agregados por miembro, por ejemplo:

- Creados / ejecutados / completados / asignados  
- Colaboraciones, problemas detectados/resueltos, controles  
- Cumplimiento de fechas (`dueDate`)

**Importante:** la duración cronológica **no** representa horas trabajadas ni datos económicos.

## 8. Recurrentes

1. Admin/miembro define plantillas (frecuencia daily/weekly/biweekly/monthly).
2. Al **abrir la app**, se generan ocurrencias vencidas (hasta un tope de catch-up).
3. Id determinista `rec_{plantilla}_{fecha}` → no duplica si dos personas abren a la vez.

**Limitación documentada:** no hay motor en background. Si nadie abre la app, no se crean tickets ese día.

## 9. Migración personal → workspace

Solo cuando un admin lo dispare (no es el flujo diario típico).

1. Exportá la bitácora personal por seguridad.
2. Preferí `dryRun` primero.
3. Ejecutá migración al workspace `cannavital`.
4. Verificá entries y tickets `legacy_*`.
5. Si falló el criterio de aceptación, usá `revertMigration` con el `runId`.

Detalle técnico: `PLAN_DE_MIGRACION.md`.

## 10. Exportaciones

| Export | Contenido | Sin economía |
|--------|-----------|--------------|
| Bitácora técnica | Meta + entries | Sí |
| Tickets operativos | Filtros fecha/categoría | Sí |
| Estadísticas de equipo | Agregados | Sí |
| Backup workspace | workspace, members, tickets, categories, settings, bitacoras | Sí |
| Legado personal | Shape original | Sí |

Descargas JSON desde los flujos cableados en `js/exports/workspaceExport.js` / `window.BHS`.

## 11. Emuladores (desarrollo)

Solo en `http://localhost` o `127.0.0.1` con `?emulator=1`:

- Auth `127.0.0.1:9099`
- Firestore `127.0.0.1:8080`

En producción/host remoto el query **no** conecta emuladores.

## 12. Problemas frecuentes

| Síntoma | Qué revisar |
|---------|-------------|
| Paneles vacíos / permission-denied | ¿Approved? ¿Member active? ¿Rules nuevas desplegadas? |
| JS/CSS rotos (MIME HTML) | Cache SW antiguo → hard refresh; debe ser `sw.js` v12 |
| Ticket no cambia a completado | Falta resultado o ejecutores |
| Recurrente no apareció | Abrir la app; plantilla `active`; `nextRunDate` |
| Aging “raro” | Fecha AR; meta-edit no mueve `lastProgressAt` |
| Duplicado mismo día en personal | Elegí replace en el diálogo; no add |

## 13. Buenas prácticas

- Asignar responsable al crear tareas críticas.
- Usar `en_espera`/`bloqueado` con fecha de revisión realista.
- Completar con resultado accionable (auditoría).
- No pegar HTML crudo en campos (ya se escapa al mostrar).
- Coordinar migraciones con un solo admin y `runId` registrado.

## 14. Qué no incluye este manual

- Facturación, costos o métricas económicas.
- Administración Firebase Console (salvo referencia a aprobación de users).
- Deploy de rules (ver `SEGURIDAD_Y_PERMISOS.md` — requiere aprobación).
