import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { escapeHtml, escapeAttr } from '../../js/core/escape.js';

describe('escapeHtml', () => {
  it('escapes markup', () => {
    assert.equal(escapeHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
    assert.equal(escapeAttr('"onclick='), '&quot;onclick=');
  });
});
