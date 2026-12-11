'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { create, translate, normalizeLanguage } = require('../i18n.js');

test('English is the default, Chinese is explicit, and parameters/fallback remain intact', () => {
  assert.equal(normalizeLanguage(undefined), 'en');
  assert.equal(normalizeLanguage('fr'), 'en');
  assert.equal(translate('en', 'Start diagnosis'), 'Start diagnosis');
  assert.equal(translate('zh-CN', 'Start diagnosis'), '开始诊断');
  assert.equal(translate('zh-CN', 'Volume: {n}%', { n: 70 }), '音量：70%');
  assert.equal(translate('zh-CN', 'unknown'), 'unknown');
  assert.equal(translate('zh-CN', '__proto__'), '__proto__');
  assert.equal(create().language, 'en');
});

test('static translation keys in both extension pages have Chinese translations', () => {
  for (const path of ['popup.html', 'onboarding.html']) {
    const html = readFileSync(path, 'utf8');
    for (const [, value] of html.matchAll(/data-i18n(?:-aria-label|-title)?="([^"]+)"/g)) {
      const key = value.replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>');
      assert.notEqual(translate('zh-CN', key), key, path + ': ' + key);
    }
  }
});
