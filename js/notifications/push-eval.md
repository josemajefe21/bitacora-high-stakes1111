# Evaluación FCM / Web Push (sin implementar servicios pagos)

## Diferencias

| Canal | Disponible con app cerrada | Infra necesaria |
|-------|----------------------------|-----------------|
| Notificaciones internas (`users/{uid}/notifications`) | No — al abrir la app | Firestore (ya incluido) |
| Web Push + FCM | Sí, si el navegador lo permite | VAPID keys, `messaging` en Firebase, permiso del usuario, SW push handlers, y **un programador** para disparar en el momento exacto |

## Limitaciones

- El Service Worker no puede “despertar” solo una semana antes sin un servidor que envíe el push.
- Firebase Cloud Functions (plan Blaze) o un cron externo serían necesarios para recordatorios exactos con la app cerrada.
- Vercel cron en plan Hobby tiene límites; no se incorpora sin autorización.
- No se promete entrega en segundo plano hasta verificar esa infraestructura.

## Decisión actual

1. Centro de notificaciones **interno** implementado (`users/{uid}/notifications`, `js/notifications/service.js`).
2. Recordatorios de Agenda se evalúan **al abrir la aplicación** (`dueReminders` en boot).
3. FCM/Web Push queda documentado como fase opcional posterior, gratuita en capa de mensajería pero con coste potencial de Functions/cron.
4. `sw.js` se prepara solo con handlers stub comentados — sin solicitar permiso de notificación de forma agresiva.
5. **Producto no promete push** hasta infraestructura aprobada; el manual y changelog lo reiteran.

## Referencias

- `AGENDA_E_INSTITUCIONES.md` (req. 45–46)
- `MANUAL_DE_USO.md` §4c
- `SEGURIDAD_Y_PERMISOS.md` §4.3b (notificaciones solo del dueño)
