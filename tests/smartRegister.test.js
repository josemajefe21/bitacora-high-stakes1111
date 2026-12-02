import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretLocally } from '../js/intelligence/localInterpreter.js';
import { validateActionSet } from '../js/intelligence/schema.js';
import { redactFinancial } from '../js/intelligence/sanitize.js';
import { findRelatedTickets, shouldUpdateInsteadOfCreate } from '../js/intelligence/matchTickets.js';

const DAY1 = `Miercoles dia compartido en la cordoba riego con agua sin cloro flora y vege, se enfrasco hells slapz
Actividad compartida

Despues gestiono numeros en cannavital para poder pagar las dispensas, recibo 300.000 de pipo faltan 100 mas en teoria 

Trabajo en numeros para poder dejar al dia 

RB
Hubo 22 packs dispensados y 5 a pipo que no estan anotados pagamos 10

Papaya hubo 18 packs dispensados, 1 a pipo y 1 el gordo Que no aparecen en ingresos

Trabajo en una mejora de la aplicacion de registro, imponiendo mejoras:
Nueva posibilidad de registro para permitir actividades y separarlas de cultivo, tickets, alarmas, agenda

Se supervisa y se sube contenido a Cannavital instagram

gestiono pagos por las papaya y RB`;

test('redactFinancial excluye importes', () => {
  const r = redactFinancial('recibo 300.000 de pipo y pagamos 10');
  assert.equal(r.redacted, true);
  assert.match(r.text, /EXCLUIDO/);
  assert.ok(r.notice);
});

test('día 1: interpreta, excluye economía, detecta tech en proceso y cultivo', () => {
  const out = interpretLocally(DAY1, {
    executionDate: '2026-03-04',
    workspaceId: 'cannavital',
    actor: { uid: 'u1' },
    tickets: []
  });
  assert.equal(out.financialRedacted, true);
  assert.ok(out.actions.some((a) => a.type === 'exclude_financial'));
  assert.ok(out.actions.some((a) => a.categoryId === 'tecnologia' && a.status === 'en_proceso'));
  assert.ok(out.actions.some((a) => a.categoryId === 'cultivo' || /riego|cordoba|hells/i.test(a.description + a.title)));
  assert.ok(out.actions.some((a) => a.categoryId === 'documentacion' || /instagram/i.test(a.description + a.title)));
  const check = validateActionSet(out.actions.filter((a) => a.type !== 'exclude_financial'));
  assert.equal(check.ok, true, JSON.stringify(check.results.filter((r) => !r.ok)));
});

test('día 2: continúa ticket tech sin duplicar objetivo', () => {
  const existing = [{
    id: 'tkt_app',
    code: 'CV-0001',
    title: 'Mejora Bitácora High Stakes',
    description: 'mejora de la aplicacion de registro tickets agenda',
    categoryId: 'tecnologia',
    type: 'mejora',
    status: 'en_proceso',
    createdAtClient: '2026-03-04T12:00:00.000Z'
  }];
  const day2 = 'Seguí trabajando en High Stakes y terminé la sección de alertas. Ya funciona correctamente y fue probado.';
  const out = interpretLocally(day2, {
    executionDate: '2026-03-05',
    workspaceId: 'cannavital',
    actor: { uid: 'u1' },
    tickets: existing
  });
  const related = out.actions.filter((a) => a.relatedTicketId === 'tkt_app');
  assert.ok(related.length >= 1, 'debe vincular al ticket existente');
  assert.ok(related.some((a) => a.type === 'add_progress' || a.type === 'complete_ticket'));
  assert.ok(!out.actions.some((a) => a.type === 'create_ticket' && /high\s*stakes/i.test(a.title) && !a.relatedTicketId));
});

test('matchTickets scorea continuidad', () => {
  const matches = findRelatedTickets('Seguí con la mejora de High Stakes alertas', [{
    id: '1', title: 'Mejora aplicación High Stakes', description: 'tickets alertas agenda', status: 'en_proceso', categoryId: 'tecnologia'
  }]);
  assert.ok(shouldUpdateInsteadOfCreate(matches));
});

test('futuro → agenda', () => {
  const out = interpretLocally('El viernes hacemos limpieza entre los tres.', {
    executionDate: '2026-03-04',
    workspaceId: 'cannavital',
    actor: { uid: 'u1' },
    tickets: []
  });
  assert.ok(out.actions.some((a) => a.type === 'create_agenda_event'));
  assert.ok(out.actions.some((a) => a.participantsPending));
});
