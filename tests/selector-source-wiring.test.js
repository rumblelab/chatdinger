'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const Shared = require('../shared.js');

// Exercise the actual content-script configuration wiring, without DOM/timer
// dependencies. CSS matching and completion timing have separate jsdom tests.
test('selector sources survive an in-flight recovery and concurrent local edit', async () => {
  const config = rules => ({
    version: 1, mainButtonSelectors: rules,
    muteToggleSelectors: { dictateButton: 'button', flexWrapper: 'div' }
  });
  const stored = {
    customSelectors: config(['#remote']),
    localMainButtonSelectors: ['#local', '#remote']
  };
  let storageListener, detectorOptions, active, resolveRefresh;
  const scope = {
    ChatDingerShared: Shared,
    ChatDingerDetector: {
      BUTTONS: ['#builtin'],
      create: options => {
        detectorOptions = options;
        return {
          setSelectors: rules => { active = [...rules]; },
          setEnabled() {}, start() {}, check() {}, stop() {}
        };
      }
    },
    chrome: {
      runtime: {
        id: 'extension', onMessage: { addListener() {} },
        sendMessage: message => message.action === 'refreshSelectors'
          ? new Promise(resolve => { resolveRefresh = resolve; })
          : Promise.resolve({ success: true })
      },
      storage: {
        local: { get: async () => JSON.parse(JSON.stringify(stored)) },
        onChanged: { addListener: fn => { storageListener = fn; } }
      }
    }
  };
  const window = { location: { hostname: 'chatgpt.com' }, dispatchEvent() {}, addEventListener() {} };
  const document = {
    readyState: 'complete',
    querySelector(selector) { if (selector === '[') throw new Error('invalid CSS'); return null; },
    addEventListener() {}
  };
  new Function('globalThis', 'window', 'document', 'Event', readFileSync('content.js', 'utf8'))(
    scope, window, document, class {}
  );
  for (let i = 0; i < 8; i++) await Promise.resolve();
  assert.deepEqual(active, ['#local', '#remote', '#builtin']);
  stored.customSelectors = config(['#remote2']);
  storageListener({ customSelectors: { newValue: stored.customSelectors } }, 'local');
  assert.deepEqual(active, ['#local', '#remote', '#remote2', '#builtin']);

  const recovery = detectorOptions.refresh();
  stored.localMainButtonSelectors = ['#latest-local'];
  storageListener({ localMainButtonSelectors: { newValue: stored.localMainButtonSelectors } }, 'local');
  stored.customSelectors = config(['#remote3']);
  resolveRefresh({ success: true, config: stored.customSelectors, retryAfterMs: 60000 });
  assert.deepEqual(await recovery, { success: true, retryAfterMs: 60000 });
  assert.deepEqual(active, ['#latest-local', '#remote3', '#builtin']);

  storageListener({ localMainButtonSelectors: { newValue: [] } }, 'local');
  assert.deepEqual(active, ['#remote3', '#builtin']);
  storageListener({ localMainButtonSelectors: { newValue: ['['] } }, 'local');
  assert.deepEqual(active, ['#remote3', '#builtin']);
});
