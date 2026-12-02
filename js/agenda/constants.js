export const EVENT_STATUSES = [
  'planificado',
  'confirmado',
  'en_curso',
  'realizado',
  'cancelado',
  'reprogramado'
];

export const EVENT_KINDS = [
  'individual',
  'colectiva',
  'presencial',
  'externo',
  'remoto'
];

export const WORK_MODES = ['presencial', 'externo', 'remoto'];

export const RESPONSE_STATUSES = ['pending', 'accepted', 'declined', 'maybe'];

export const AGENDA_CATEGORIES = [
  { id: 'limpieza', name: 'Limpieza' },
  { id: 'reunion', name: 'Reunión' },
  { id: 'revision', name: 'Revisión' },
  { id: 'mantenimiento', name: 'Mantenimiento' },
  { id: 'organizacion', name: 'Organización interna' },
  { id: 'capacitacion', name: 'Capacitación' },
  { id: 'documentacion', name: 'Documentación' },
  { id: 'general', name: 'General' }
];

export const RECURRENCE_FREQ = ['daily', 'weekly', 'biweekly', 'monthly', 'selected_days', 'custom'];
