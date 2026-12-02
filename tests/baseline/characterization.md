# Línea base de caracterización (Fase 0)

Fecha: 2026-12-02  
Commit base: `778639e`  
Tag: `baseline-778639e`

## Comportamientos documentados (código sin modificar en la línea base)

Estos puntos se verificaron por auditoría estática y se usan como contrato de no-regresión:

1. Login / gate pending / approved vía `routeAuthenticatedUser`
2. Crear bitácora personal → `users/{uid}/bitacoras/{id}` con `set()` completo
3. Guardar registro: **antes** reemplazaba por `(stage, date)`; **ahora** pregunta agregar/reemplazar
4. Resumen semanal heurístico local (sin API)
5. Problemas en `bitacora.problems[]`
6. Export `{ bitacora, exportDate }`
7. Papelera 7 días
8. Logout no limpiaba localStorage/caché (ahora llama `onSecureLogout`)

## Suite automatizada de aceptación Fase 0+

- Unit: 27/27 PASS
- Rules emulator: 6/6 PASS

No se generaron datos ficticios en producción.
