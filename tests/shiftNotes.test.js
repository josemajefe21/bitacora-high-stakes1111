import test from 'node:test';
import assert from 'node:assert/strict';
import { parseShiftNotes, previewShiftNotes } from '../js/parsers/shiftNotes.js';

const SAMPLE = `Miercoles dia compartido en la cordoba riego con agua sin cloro flora y vege, se enfrasco hells slapz
Actividad compartida

Despues gestiono numeros en cannavital para poder pagar las dispensas, recibo 300.000 de pipo faltan 100 mas en teoria 

Trabajo en numeros para poder dejar al dia 


RB
Hubo 22 packs dispensados y 5 a pipo que no estan anotados pagamos 10

Papaya hubo 18 packs dispensados, 1 a pipo y 1 el gordo Que no aparecen en ingresos


Trabajo en una mejora de la aplicacion de registro, imponiendo mejoras

Se supervisa y se sube contenido a Cannavital instagram


gestiono pagos por las papaya y RB de lo que me dio pipo`;

test('parseShiftNotes crea reporte + ítems desde jornada libre', () => {
  const { items, report } = parseShiftNotes(SAMPLE, { executionDate: '2026-03-02' });
  assert.ok(report);
  assert.equal(report.type, 'actividad_realizada');
  assert.ok(items.length >= 4);
  assert.ok(items.some((i) => /riego|cordoba|hells/i.test(i.title + i.description)));
  assert.ok(items.some((i) => i.categoryId === 'administracion' || i.categoryId === 'logistica'));
  assert.ok(items.some((i) => i.type === 'problema' || /no aparecen|no estan anotados/i.test(i.description)));
  assert.ok(items.some((i) => i.categoryId === 'tecnologia' || i.type === 'mejora'));
  assert.ok(items.some((i) => i.categoryId === 'documentacion'));
});

test('previewShiftNotes incluye reporte primero', () => {
  const { preview } = previewShiftNotes('Riego en cordoba\n\nFaltan packs en ingresos');
  assert.ok(preview.length >= 2);
  assert.match(preview[0].title, /Reporte de jornada/);
});
