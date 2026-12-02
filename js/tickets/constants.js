export const TICKET_TYPES = [
  'tarea',
  'actividad_realizada',
  'problema',
  'control',
  'seguimiento',
  'mejora',
  'investigacion',
  'contacto',
  'mantenimiento',
  'decision'
];

export const TICKET_STATUSES = [
  'pendiente',
  'en_proceso',
  'en_espera',
  'bloqueado',
  'en_revision',
  'completado',
  'cancelado'
];

export const OPEN_STATUSES = ['pendiente', 'en_proceso', 'en_espera', 'bloqueado', 'en_revision'];
export const CLOSED_STATUSES = ['completado', 'cancelado'];

export const PRIORITIES = ['baja', 'media', 'alta', 'critica'];

export const INITIAL_CATEGORIES = [
  { id: 'cultivo', name: 'Cultivo' },
  { id: 'control_calidad', name: 'Control y calidad' },
  { id: 'infraestructura', name: 'Infraestructura' },
  { id: 'mantenimiento', name: 'Mantenimiento' },
  { id: 'limpieza', name: 'Limpieza' },
  { id: 'proveedores', name: 'Proveedores' },
  { id: 'administracion', name: 'Administración' },
  { id: 'documentacion', name: 'Documentación' },
  { id: 'investigacion', name: 'Investigación' },
  { id: 'capacitacion', name: 'Capacitación' },
  { id: 'logistica', name: 'Logística' },
  { id: 'tecnologia', name: 'Tecnología' },
  { id: 'organizacion', name: 'Organización interna' },
  { id: 'general', name: 'General' }
];

export const PROBLEM_STATUS_MAP = {
  reported: 'pendiente',
  'in-progress': 'en_proceso',
  unresolved: 'en_espera',
  resolved: 'completado'
};

export const PROBLEM_SEVERITY_TO_PRIORITY = {
  info: 'baja',
  low: 'baja',
  moderate: 'media',
  high: 'alta'
};

export const PROBLEM_CATEGORY_MAP = {
  pest: 'cultivo',
  nutrition: 'cultivo',
  watering: 'cultivo',
  environment: 'infraestructura',
  growth: 'cultivo',
  other: 'general'
};

/** Events that advance lastProgressAt */
export const PROGRESS_EVENTS = new Set([
  'inicio',
  'avance',
  'cambio_estado',
  'bloqueo',
  'espera',
  'resolucion',
  'reapertura'
]);

export const DEFAULT_AGING = {
  bands: [
    { maxDays: 2, level: 'verde' },
    { maxDays: 5, level: 'amarillo' },
    { maxDays: 9, level: 'naranja' },
    { maxDays: 14, level: 'rojo' },
    { maxDays: Infinity, level: 'rojo_intenso' }
  ],
  byPriority: {},
  byCategory: {}
};
