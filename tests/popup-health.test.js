'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { JSDOM } = require('jsdom');

async function harness(t, initial, soundResult = { success: true, audioStarted: true }, initialSession = { phase: 'idle' }, { activeTab = { id: 1, url: 'https://chatgpt.com/' }, recordingTabId, localStorage = {} } = {}) {
  const dom = new JSDOM(readFileSync('popup.html', 'utf8'), { url: 'https://extension.test/', runScripts: 'outside-only' });
  t.after(() => dom.window.close());
  const { window } = dom;
  let status = initial;
  const messages = [], tabs = [], targets = [];
  const sessionStore = recordingTabId === undefined ? {} : { guidedDiagnosticTabId: recordingTabId };
  window.chrome = {
    runtime: { getManifest: () => ({ version: '2.0.22' }), sendMessage: async message => message.action === 'testSound' ? soundResult : { success: true } },
    storage: { local: { get: async () => ({ ...localStorage }), set: async values => Object.assign(localStorage, values) },
      session: { get: async () => ({ ...sessionStore }), set: async values => Object.assign(sessionStore, values),
        remove: async key => { delete sessionStore[key]; } }, onChanged: { addListener() {} } },
    tabs: { query: async () => [activeTab],
      sendMessage: async (_id, message) => {
        targets.push({ tabId: _id, action: message.action });
        messages.push(message);
        if (message.action === 'diagnosticSessionStatus') return { success: true, session: initialSession };
        if (message.action === 'setAudioHealth') {
          status = { ...status, state: message.failed ? 'unavailable' : 'ready', code: message.failed ? 'audio_failed' : null };
        }
        return status;
      },
      create: async tab => tabs.push(tab), reload: async () => tabs.push('reload') }
  };
  window.eval(readFileSync('shared.js', 'utf8'));
  window.eval(readFileSync('metrics.js', 'utf8'));
  window.eval(readFileSync('i18n.js', 'utf8'));
  window.eval(readFileSync('diagnostics.js', 'utf8'));
  window.eval(readFileSync('popup.js', 'utf8'));
  await new Promise(resolve => setTimeout(resolve, 10));
  return { window, messages, tabs, targets, sessionStore, element: id => window.document.getElementById(id), setStatus: value => { status = value; } };
}

test('missing controls show automatic retry without internal DOM terms', async t => {
  const h = await harness(t, { success: true, state: 'unavailable', code: 'controls_missing', nextRetryAt: Date.now() + 120000 });
  assert.equal(h.element('health-title').textContent, 'Alerts are temporarily unavailable');
  assert.match(h.element('health-detail').textContent, /Automatic retry/);
  assert.equal(h.element('health-action').textContent, 'Retry connection');
  assert.doesNotMatch(h.element('health').textContent, /composer|selector|listener/i);
  h.element('health-action').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(h.messages.some(message => message.action === 'recoverDetection'));
  assert.equal(h.tabs.length, 0);
});

test('ready detection takes priority over obsolete composer status', async t => {
  const h = await harness(t, { success: true, monitoring: true, composerFound: false });
  assert.equal(h.element('health-title').textContent, 'Ready for the next reply');
  assert.equal(h.element('health').dataset.state, 'ready');
});

test('an unavailable extension connection reconnects without a page refresh', async t => {
  const h = await harness(t, null);
  assert.equal(h.element('health-action').textContent, 'Reconnect');
  h.window.chrome.runtime.sendMessage = async message => {
    assert.deepEqual(JSON.parse(JSON.stringify(message)), { action: 'reconnectTab', tabId: 1 });
    h.setStatus({ success: true, monitoring: true });
    return { success: true };
  };
  h.element('health-action').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(h.element('health-title').textContent, 'Ready for the next reply');
  assert.equal(h.tabs.length, 0);
});

test('failed reconnection shows the site access check and keeps a retry action', async t => {
  const h = await harness(t, null);
  h.window.chrome.runtime.sendMessage = async () => ({ success: false });
  h.element('health-action').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.match(h.element('health-detail').textContent, /Chrome permits Chat Dinger/);
  assert.equal(h.element('health-action').textContent, 'Try again');
  assert.equal(h.tabs.length, 0);
});

test('Report problem opens a draft with fixed codes and no arbitrary page data', async t => {
  const h = await harness(t, { success: true, state: 'unavailable', code: 'controls_missing', selectorRevision: '1234abcd', privateText: 'PRIVATE CHAT' });
  h.element('health-report').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  const url = new URL(h.tabs[0].url);
  assert.equal(url.pathname, '/rumblelab/chatdinger/issues/new');
  assert.match(url.searchParams.get('body'), /controls_missing/);
  assert.doesNotMatch(url.searchParams.get('body'), /PRIVATE CHAT/);
});

test('sound failure takes priority over healthy detection and a sound test clears it', async t => {
  const h = await harness(t, { success: true, state: 'unavailable', code: 'audio_failed', monitoring: true });
  assert.equal(h.element('health-title').textContent, 'The sound did not play');
  assert.equal(h.element('health-action').textContent, 'Test sound');
  h.element('health-action').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(h.messages.some(m => m.action === 'setAudioHealth' && m.failed === false));
  assert.equal(h.element('health-title').textContent, 'Ready for the next reply');
  assert.equal(h.tabs.length, 0);
});

test('a failed sound test keeps the sound warning', async t => {
  const h = await harness(t, { success: true, state: 'unavailable', code: 'audio_failed', monitoring: true },
    { success: false, code: 'audio_failed' });
  h.window.console.error = () => {};
  h.element('health-action').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.ok(h.messages.some(m => m.action === 'setAudioHealth' && m.failed === true));
  assert.equal(h.element('health-title').textContent, 'The sound did not play');
});

test('a replaced sound test does not clear or create a sound warning', async t => {
  const h = await harness(t, { success: true, state: 'unavailable', code: 'audio_failed', monitoring: true },
    { success: true, skipped: true, skipReason: 'superseded' });
  h.element('health-action').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(h.messages.some(m => m.action === 'setAudioHealth'), false);
  assert.equal(h.element('health-title').textContent, 'The sound did not play');
});

test('a stalled response stays visible while detection continues', async t => {
  const h = await harness(t, { success: true, state: 'unavailable', code: 'generation_stalled', monitoring: true, isGenerating: true });
  assert.equal(h.element('health-title').textContent, 'The response is still in progress');
  assert.match(h.element('health-detail').textContent, /cannot confirm completion/);
  assert.equal(h.element('health-action').classList.contains('hidden'), true);
  h.element('health-report').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.match(new URL(h.tabs[0].url).searchParams.get('body'), /generation_stalled/);
});

test('an untracked response after navigation does not show that alerts are ready', async t => {
  const h = await harness(t, { success: true, state: 'waiting', code: null, monitoring: false, isGenerating: true });
  assert.equal(h.element('health-title').textContent, 'Waiting for the next response');
  assert.equal(h.element('health').dataset.state, 'checking');
  assert.equal(h.element('health-action').classList.contains('hidden'), true);
});

test('Copy diagnostics includes build markers without the active tab URL', async t => {
  const h = await harness(t, { success: true, state: 'ready', detector: { build: 'send-control-4', events: [] } });
  let copied;
  Object.defineProperty(h.window.navigator, 'clipboard', { value: { writeText: async value => { copied = value; } } });
  h.element('copy-diagnostics').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  const report = JSON.parse(copied);
  assert.equal(report.popupBuild, 'update-reconnect-1');
  assert.equal(report.content.detector.build, 'send-control-4');
  assert.equal(report.extensionVersion, '2.0.22');
  assert.doesNotMatch(copied, /https?:|chatgpt\.com/);
  assert.equal(h.element('copy-diagnostics').disabled, false);
});

test('Copy diagnostics exposes a selected report if the clipboard is unavailable', async t => {
  const h = await harness(t, { success: true, state: 'ready' });
  h.element('copy-diagnostics').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  const output = h.element('diagnostic-output');
  assert.equal(output.classList.contains('hidden'), false);
  assert.equal(output.selectionEnd, output.value.length);
  assert.equal(JSON.parse(output.value).content.error, 'diagnostics_not_available');
});

test('Copy diagnostics identifies a disconnected content script', async t => {
  const h = await harness(t, { success: true, state: 'ready' });
  h.window.chrome.tabs.sendMessage = async () => { throw new Error('PRIVATE ERROR'); };
  h.element('copy-diagnostics').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  const report = h.element('diagnostic-output').value;
  assert.equal(JSON.parse(report).content.error, 'content_not_connected');
  assert.doesNotMatch(report, /PRIVATE ERROR/);
});

test('the header alerts switch and the settings switch stay in sync and save', async t => {
  const h = await harness(t, { success: true, monitoring: true });
  const saved = [];
  h.window.chrome.runtime.sendMessage = async message => {
    if (message.action === 'settingsUpdated') saved.push(message.settings.enabled);
    return { success: true };
  };
  assert.equal(h.element('quick-enabled-toggle').checked, true);
  assert.equal(h.element('enabled-toggle').checked, true);
  h.element('quick-enabled-toggle').checked = false;
  h.element('quick-enabled-toggle').dispatchEvent(new h.window.Event('change', { bubbles: true }));
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(h.element('enabled-toggle').checked, false);
  assert.deepEqual(saved, [false]);
  h.element('enabled-toggle').checked = true;
  h.element('enabled-toggle').dispatchEvent(new h.window.Event('change', { bubbles: true }));
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(h.element('quick-enabled-toggle').checked, true);
  assert.deepEqual(saved, [false, true]);
});

test('local selector panel validates and saves only its independent storage key', async t => {
  const h = await harness(t, { success: true, monitoring: true });
  const writes = [];
  h.window.chrome.storage.local.set = async value => writes.push(JSON.parse(JSON.stringify(value)));
  const input = h.element('local-selectors');
  const save = h.element('save-local-selectors');
  input.value = 'button[aria-label="停止"]\nbutton[aria-label="停止"]';
  save.click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(writes, [{ localMainButtonSelectors: ['button[aria-label="停止"]'] }]);
  input.value = '[';
  save.click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(writes.length, 1);
  input.value = '';
  save.click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(writes[1], { localMainButtonSelectors: [] });
});

test('guided popup starts, finishes and exports the user observation', async t => {
  const h = await harness(t, { success: true, monitoring: true });
  let phase = 'idle', copied;
  const calls = [];
  h.window.chrome.tabs.sendMessage = async (_id, message) => {
    calls.push(message.action);
    if (message.action === 'startDiagnosticSession') phase = 'recording';
    if (message.action === 'finishDiagnosticSession') phase = 'finished';
    if (message.action === 'discardDiagnosticSession') phase = 'idle';
    return { success: true, session: { phase }, ...(phase === 'finished' ? {
      report: { format: 2, heardSound: message.heardSound, samples: [] }
    } : {}) };
  };
  Object.defineProperty(h.window.navigator, 'clipboard', { value: { writeText: async value => { copied = value; } } });
  h.element('diagnose-primary').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(h.element('diagnose-primary').textContent, 'Finish & copy report');
  h.element('diagnose-heard').value = 'not_heard';
  h.element('diagnose-primary').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(JSON.parse(copied).heardSound, 'not_heard');
  assert.equal(JSON.parse(copied).project, 'rumblelab/chatdinger');
  assert.match(JSON.parse(copied).instruction, /Begin diagnosis/);
  assert.equal(JSON.parse(copied).format, 2);
  assert.equal(h.element('diagnose-primary').textContent, 'Copy report again');
  assert.equal(h.element('diagnose-report').classList.contains('hidden'), false);
  h.element('diagnose-discard').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(h.element('diagnose-primary').textContent, 'Start diagnosis');
  assert.equal(h.element('diagnose-report').value, '');
  assert.deepEqual(calls, ['startDiagnosticSession', 'finishDiagnosticSession', 'discardDiagnosticSession']);
});

test('reopened popup restores recording state and offers a clipboard fallback', async t => {
  const h = await harness(t, { success: true, monitoring: true }, undefined, { phase: 'recording', sampleCount: 3 });
  assert.equal(h.element('diagnose-primary').textContent, 'Finish & copy report');
  h.window.chrome.tabs.sendMessage = async () => ({ success: true, session: { phase: 'finished' },
    report: { format: 2, samples: [{ ms: 0 }] } });
  h.element('diagnose-primary').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  const output = h.element('diagnose-report');
  assert.equal(output.classList.contains('hidden'), false);
  assert.equal(output.selectionEnd, output.value.length);
  assert.match(h.element('diagnose-guide').textContent, /manually/);
});

test('diagnostic popup uses the original recording tab even on another site', async t => {
  const h = await harness(t, { success: true, monitoring: true }, undefined, { phase: 'recording' },
    { activeTab: { id: 9, url: 'https://example.test/' }, recordingTabId: 7 });
  assert.equal(h.targets.find(x => x.action === 'diagnosticSessionStatus').tabId, 7);
  assert.equal(h.element('diagnose-primary').textContent, 'Finish & copy report');
  assert.equal(h.element('diagnose-return').classList.contains('hidden'), false);
  let target;
  h.window.chrome.tabs.sendMessage = async (id, message) => {
    target = id;
    assert.equal(message.action, 'finishDiagnosticSession');
    return { success: true, session: { phase: 'finished' }, report: { format: 2, samples: [] } };
  };
  h.element('diagnose-primary').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(target, 7);
  assert.equal(h.sessionStore.guidedDiagnosticTabId, 7);
});

test('a stale diagnostic tab pointer is cleared if the page no longer has a session', async t => {
  const h = await harness(t, { success: true, monitoring: true }, undefined, { phase: 'idle' },
    { recordingTabId: 7 });
  assert.equal(h.sessionStore.guidedDiagnosticTabId, undefined);
  assert.equal(h.element('diagnose-primary').textContent, 'Start diagnosis');
  assert.match(h.element('diagnose-guide').textContent, /Previous recording/);
});

test('guided popup copies compact JSON for an oversized report and offers full download', async t => {
  const h = await harness(t, { success: true, monitoring: true }, undefined, { phase: 'recording' });
  let copied;
  Object.defineProperty(h.window.navigator, 'clipboard', { value: { writeText: async value => { copied = value; } } });
  h.window.chrome.tabs.sendMessage = async () => ({ success: true, session: { phase: 'finished' },
    report: { format: 3, phase: 'finished', samples: Array.from({length: 48}, (_, ms) => ({ ms, payload: '中'.repeat(3000) })),
      checkpoints: [{ kind: 'controls_gap', event: { ms: 10, globalControls: 0 } }] } });
  h.element('diagnose-primary').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  const out = JSON.parse(copied);
  assert.equal(out.export.mode, 'compact');
  assert.equal(out.checkpoints[0].kind, 'controls_gap');
  assert.ok(Buffer.byteLength(copied, 'utf8') <= 48 * 1024);
  assert.equal(h.element('diagnose-download').classList.contains('hidden'), false);
  assert.match(h.element('diagnose-guide').textContent, /Save full JSON/);
});

test('Save full JSON exports the original retained report, not the clipboard summary', async t => {
  const h = await harness(t, { success: true, monitoring: true }, undefined, { phase: 'finished' });
  const report = { format: 3, phase: 'finished',
    samples: [{ ms: 1, payload: '中'.repeat(22000) }],
    checkpoints: [{ kind: 'controls_gap', event: { ms: 1 } }] };
  let saved, clicked = false;
  h.window.chrome.tabs.sendMessage = async () => ({ success: true, session: { phase: 'finished' }, report });
  h.window.Blob = class { constructor(parts, options) { saved = { parts, type: options.type }; } };
  h.window.URL.createObjectURL = () => 'blob:diagnostic';
  h.window.URL.revokeObjectURL = () => {};
  h.window.HTMLAnchorElement.prototype.click = function () {
    clicked = this.download === 'chat-dinger-diagnosis.json' && this.href === 'blob:diagnostic';
  };
  h.element('diagnose-download').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(clicked, true);
  assert.equal(saved.type, 'application/json');
  assert.deepEqual(JSON.parse(saved.parts[0]).samples, report.samples);
  assert.equal(JSON.parse(saved.parts[0]).project, 'rumblelab/chatdinger');
  assert.match(JSON.parse(saved.parts[0]).instruction, /Begin diagnosis/);
  assert.match(h.element('diagnose-guide').textContent, /Full JSON download requested/);
});

test('diagnostic project setting is saved, used by export, and blank restores default', async t => {
  const h = await harness(t, { success: true, monitoring: true }, undefined, { phase: 'finished' });
  assert.equal(h.element('diagnostic-project').value, 'rumblelab/chatdinger');
  const stored = {};
  h.window.chrome.storage.local.set = async values => Object.assign(stored, values);
  h.window.chrome.storage.local.get = async () => ({ ...stored });
  let copied;
  Object.defineProperty(h.window.navigator, 'clipboard', { value: { writeText: async value => { copied = value; } } });
  h.window.chrome.tabs.sendMessage = async () => ({ success: true, session: { phase: 'finished' },
    report: { format: 3, samples: [] } });
  h.element('diagnostic-project').value = ' example/fork ';
  h.element('save-diagnostic-project').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(stored.diagnosticProject, 'example/fork');
  h.element('diagnose-primary').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(JSON.parse(copied).project, 'example/fork');
  h.element('diagnostic-project').value = '';
  h.element('save-diagnostic-project').click();
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(stored.diagnosticProject, 'rumblelab/chatdinger');
  assert.equal(h.element('diagnostic-project').value, 'rumblelab/chatdinger');
});

test('advanced tools are grouped and server rules are collapsed until requested', async t => {
  const h = await harness(t, { success: true, monitoring: true });
  const advanced = h.element('advanced-selectors');
  for (const id of ['local-selectors', 'server-selectors', 'diagnose-primary', 'diagnostic-project']) {
    assert.ok(advanced.contains(h.element(id)));
  }
  assert.equal(advanced.open, false);
  const toggle = h.element('view-server-selectors');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.ok(h.element('server-selectors').classList.contains('hidden'));
  toggle.click();
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(h.element('server-selectors').classList.contains('hidden'), false);
  toggle.click();
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.ok(h.element('server-selectors').classList.contains('hidden'));
});

test('language is English by default and switches to Chinese without translating diagnostic data', async t => {
  const h = await harness(t, { success: true, monitoring: true });
  assert.equal(h.window.document.documentElement.lang, 'en');
  const stored = {};
  h.window.chrome.storage.local.set = async value => Object.assign(stored, value);
  const select = h.element('ui-language');
  select.value = 'zh-CN';
  select.dispatchEvent(new h.window.Event('change'));
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(stored.uiLanguage, 'zh-CN');
  assert.equal(h.window.document.documentElement.lang, 'zh-CN');
  assert.equal(h.element('tab-settings-btn').textContent, '设置');
  assert.equal(h.element('diagnose-primary').textContent, '开始诊断');
  assert.equal(h.element('view-server-selectors').textContent, '查看服务器规则');
  select.value = 'en';
  select.dispatchEvent(new h.window.Event('change'));
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(h.element('tab-settings-btn').textContent, 'settings');
  assert.equal(h.element('diagnose-primary').textContent, 'Start diagnosis');
});

test('reopening a recording restores advanced view and saved Chinese language', async t => {
  const localStorage = { uiLanguage: 'zh-CN', localMainButtonSelectors: ['button[data-local-stop]'] };
  const h = await harness(t, { success: true, monitoring: true }, undefined,
    { phase: 'recording', sampleCount: 2 }, { recordingTabId: 1, localStorage });
  assert.equal(h.window.document.documentElement.lang, 'zh-CN');
  assert.equal(h.element('ui-language').value, 'zh-CN');
  assert.equal(h.element('tab-settings-btn').getAttribute('aria-selected'), 'true');
  assert.equal(h.element('advanced-selectors').open, true);
  assert.equal(h.element('diagnose-primary').textContent, '结束并复制报告');
  assert.equal(h.element('local-selectors').value, 'button[data-local-stop]');
  assert.ok(h.element('server-selectors').classList.contains('hidden'));
});
