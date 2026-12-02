import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeUsername,
  formatUsername,
  validateUsername
} from '../../js/identity/usernames.js';

describe('usernames', () => {
  it('normalizes and formats', () => {
    assert.equal(normalizeUsername('@Integrante_1'), 'integrante_1');
    assert.equal(formatUsername('integrante_1'), '@integrante_1');
  });

  it('rejects invalid', () => {
    assert.equal(validateUsername('ab').ok, false);
    assert.equal(validateUsername('Bad Name').ok, false);
    assert.equal(validateUsername('ok_user').ok, true);
  });
});
