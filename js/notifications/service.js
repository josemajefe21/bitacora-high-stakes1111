import { randomId } from '../core/ids.js';
import { trackWrite } from '../core/session.js';

/**
 * In-app notifications stored at users/{uid}/notifications/{id}.
 * Push/FCM is optional and documented separately — not promised without infra.
 */
export async function createNotification(db, firebaseNs, uid, payload) {
  if (!uid) return null;
  const id = randomId('ntf');
  const ref = db.collection('users').doc(uid).collection('notifications').doc(id);
  await trackWrite(ref.set({
    id,
    type: payload.type || 'info',
    title: payload.title || '',
    body: payload.body || '',
    workspaceId: payload.workspaceId || null,
    invitationId: payload.invitationId || null,
    ticketId: payload.ticketId || null,
    eventId: payload.eventId || null,
    href: payload.href || null,
    read: false,
    createdAt: firebaseNs.firestore.FieldValue.serverTimestamp()
  }));
  return id;
}

export async function listNotifications(db, uid, { limit = 50 } = {}) {
  const snap = await db.collection('users').doc(uid).collection('notifications')
    .orderBy('createdAt', 'desc')
    .limit(limit)
    .get();
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function markNotificationRead(db, uid, id) {
  await trackWrite(
    db.collection('users').doc(uid).collection('notifications').doc(id).update({ read: true })
  );
}

export async function markAllNotificationsRead(db, uid) {
  const snap = await db.collection('users').doc(uid).collection('notifications')
    .where('read', '==', false)
    .limit(100)
    .get();
  if (snap.empty) return;
  const batch = db.batch();
  snap.docs.forEach((d) => batch.update(d.ref, { read: true }));
  await trackWrite(batch.commit());
}

export const REMINDER_PRESETS = {
  week: { label: 'Una semana antes', ms: 7 * 24 * 3600 * 1000 },
  day: { label: 'Un día antes', ms: 24 * 3600 * 1000 },
  hour: { label: 'Una hora antes', ms: 3600 * 1000 }
};

/**
 * Compute which in-app reminder notifications should fire when the app opens.
 * Does NOT claim background push delivery.
 */
export function dueReminders(events, now = new Date()) {
  const due = [];
  for (const ev of events || []) {
    if (!ev.scheduledDate || ev.status === 'cancelado' || ev.status === 'completado') continue;
    const when = new Date(`${ev.scheduledDate}T${ev.scheduledTime || '09:00'}:00`);
    if (Number.isNaN(when.getTime())) continue;
    for (const key of (ev.reminders || [])) {
      const preset = REMINDER_PRESETS[key];
      if (!preset) continue;
      const fireAt = new Date(when.getTime() - preset.ms);
      if (now >= fireAt && now < when) {
        due.push({ eventId: ev.id, reminder: key, title: ev.title, when: when.toISOString() });
      }
    }
  }
  return due;
}
