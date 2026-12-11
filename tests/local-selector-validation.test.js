'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { validateLocalSelectors } = require('../shared.js');

test('local selector validation accepts empty and deduplicated valid CSS, rejects malformed or oversized input', () => {
  const { window } = new JSDOM('');
  try {
    const doc = window.document;
    assert.deepEqual(validateLocalSelectors([], doc), []);
    assert.deepEqual(validateLocalSelectors(['button[aria-label="停止"]', 'button[aria-label="停止"]'], doc), ['button[aria-label="停止"]']);
    assert.equal(validateLocalSelectors(['['], doc), null);
    assert.equal(validateLocalSelectors(Array.from({ length: 13 }, (_, i) => '#a' + i), doc), null);
    assert.equal(validateLocalSelectors(['#' + 'a'.repeat(240)], doc), null);
    assert.equal(validateLocalSelectors(undefined, doc), null);
  } finally { window.close(); }
});
