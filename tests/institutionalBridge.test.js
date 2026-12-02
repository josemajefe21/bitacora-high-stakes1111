import test from 'node:test';
import assert from 'node:assert/strict';
import { entriesToLegacyBuckets, mergeIntoLegacyList } from '../js/workspaces/institutionalBridge.js';

test('entriesToLegacyBuckets agrupa por stage sin inventar datos', () => {
  const buckets = entriesToLegacyBuckets([
    { id: 'a', stage: 'vege', date: '2026-01-02', tasks: 'riego' },
    { id: 'b', stage: 'flora', date: '2026-01-03', tasks: 'flora' },
    { id: 'c', date: '2026-01-01', tasks: 'sin stage' }
  ]);
  assert.equal(buckets.vege.length, 1);
  assert.equal(buckets.flora.length, 1);
  assert.equal(buckets.general.length, 1);
  assert.equal(buckets.general[0].id, 'c');
});

test('mergeIntoLegacyList prioriza institucionales y no duplica ids', () => {
  const personal = [
    { id: 'p1', name: 'Personal' },
    { id: 'shared', name: 'Vieja copia personal' }
  ];
  const institutional = [
    { id: 'shared', name: 'Institucional', source: 'workspace', isInstitutional: true }
  ];
  const merged = mergeIntoLegacyList(personal, institutional);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'shared');
  assert.equal(merged[0].source, 'workspace');
  assert.equal(merged[1].id, 'p1');
});
