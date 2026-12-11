(() => {
if (!globalThis.ChatDingerShared) return;
const chrome = globalThis.chrome;
const CONTENT_BUILD = 'passive-page-4';
const INSTANCE_EVENT = 'chat-dinger-context-replaced';
const previousInstance = globalThis.__chatDingerContentInstance;
// A previous extension context can remain in an open page after an update.
if (previousInstance?.build === CONTENT_BUILD && previousInstance.alive()) return;
previousInstance?.dispose();
globalThis.__chatDingerContentLoaded = true;
let disposed = false;

function contextAlive() {
  try {
    if (disposed || !chrome.runtime?.id) return false;
    chrome.runtime.getManifest?.();
    return true;
  } catch { return false; }
}

const Shared = globalThis.ChatDingerShared;
const DEFAULT_SETTINGS = Shared?.DEFAULT_SETTINGS || {
  enabled: true,
  volume: 0.7,
  selectedSound: 'soft-tap.wav',
  notifyOnActiveTab: true,
  showSystemNotification: true,
  markUnreadTab: true
};

const SITE = (() => {
  const hostname = window.location.hostname;
  return hostname === 'chatgpt.com' || hostname.endsWith('.chatgpt.com') || hostname === 'chat.openai.com'
    ? 'CHATGPT'
    : 'UNKNOWN';
})();

const CHATGPT_BUTTON_SELECTORS = [...(globalThis.ChatDingerDetector?.BUTTONS || [])];
const SELECTOR_LIMIT = 12;
const SELECTOR_LENGTH_LIMIT = 240;

let settings = normalizeSettings({});
let currentChatGptSelectors = [...CHATGPT_BUTTON_SELECTORS];
let serverSelectors = [];
let localSelectors = [];
let detector = null;
let diagnosticSession = null;
let generationTimeStart = null;
let completionInFlight = false;
let completionQueue = Promise.resolve();
let audioFailed = false;
const soundEvents = [];
const UNREAD_MARK = '● ';
// A 32 px yellow dot with a dark ring. The favicon is the one part of a tab
// that can carry a color, and it is all that a pinned tab shows.
const UNREAD_ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAFAUlEQVR42s1XTWxUVRT+zrn3TeeHdmrbqUWJFDaasSEaEIgYSAiEAAGF2JAQWagQ3JhA4gY3hBUbE0lYGpQEkRhMlBAhKDFCxLRAoiE4URdYDNragTqdzl/n3XOPi5maFovS0khP8hbv3XvP991z3vkDpiTdZjEWB/dara11m6lopPvcxwD8+A9Ptj7fCNypv7XipzvfjvzXmekQGFtXAFjY8cx6Zl4KhMuZzQpV7wGAiNl7uQQEPd77yzcGvj872fkpEug2wEkBgM7UonXW8F42tM4JoVRyKJcFxHXtHojFDOJxC2sUXvScE/9uX/baubt13S8BA0Aea3yqNRJr+CBieVMlVBSLoTY3GXlheYKefS7BvlyzMMcY310p+m96iprLi0kkAooGhKrzp6vl0Vd/H/nxzpjO+yFgAMj8tq4N1tpjRGgZKTjtaLf+tVdazfaXH0FbygJJA0jdsoaAYcHtrMNHn/yJ9z+8IwODjhvnWFLFkHNux83b189MRoImAdcn2p7eEATBZ96rGSk49+LGpH3n4ONoTgVAyUNDhchEtxpDoICAOCOXDfHWvt9w6vNh1zjHWmaSMAxf+vX2D2fqmDIZAQaAuXPnRmOayqpS3DmRI4fnm7Xrm4BRhav4GtA9HKcKiChslIEGwpdn83j9zZtirTFEWipTNtXf31+pb/d/g44j46M+dYKJYyMFJ0cPzzdrtzRD8gINFdbeG7wWDYC1VLNQXrB2SzOOHp5vRgpOmDgW9akTdWCacOvuWvLwnW1dqwJrN+cLzm/dmDSr1zfBDTow/zvwZESYCW7QYfX6JmzdmDT5gvOBtZs727pWAfB1zAkWUDJ8YLTqtaPd6qGD86CjCkOYEvh4EoYAHVUcOjgPHe1WR6teyfCB8XnBADAZZGRhR9eGwNq3c/nQ730jZVesbYKMCIyZBvo4ElJVRNoswoLwFxfyvjERLEgm2q5cKnz9MwDDaaRN7QeipU5Im5NGdnS3gEr+gcAnREfJY0d3C5qTRpyQqtJSAEgjbTiDjEsjHTEGy4olRyuXJcyclIUPdVqmn8wKPlTMSVmsXJYwxZIjY7AsjXQkg4xjAL7aUo0y0ZpyRbB8SYKDJMM7xUyJd4ogyVi+JMHlioCJ1lRbqlEAnmuJzCiAIhFQKvtamiDMnNRTT6nsx6xarGNOiIKHIgwAokIAEqpAPMb1hDyDKFqLt3iMoTW9iTomGABHhiIVr3o+FjXouVr04bAH25nzAVtCOOzRc7XoY1EDr3o+MhSpAGBOI20zyFRF0JuIW73YW5RC1oEDGmP7YJdXgANCIetwsbcoibhVEfRmkKmmkbacQUZq4aKXrVHKDYs5dnIIGud/VLzpiIhC44xjJ4eQGxZjjRKRXgaADDLCAKQb3ebGwPUzoZMLjYmAjxwfcpWsg4ky1D/A7T1gooxK1uHI8SHXmAg4dHLhxsD1M/VaIBOqoYrf3xBhGhh0tGffLVADQRTTcoVqrV+hBsKefbcwMOioIcKk4vePD3K6uxNa8OiiU4Z5Uy4f+o/f6zSrtzRDBsMpVURVwHuFaQ/w1ac5bNvVJ81NAYv3p3/549qL4zujWdWQeADU399fcU62MZNYa8z2XX1u5+6byBUFtsWC6tHhnE54VAEKCLbFIlcU7Nx9E9t39TlrjWEmcU621cFp/Lww65rSWdGWz4rBZDaMZv/PcIqHPZ7/Bf+L9WpmZdc3AAAAAElFTkSuQmCC';
const iconOriginals = new Map();
let unreadMarked = false;
let titleObserver = null;

const instance = { build: CONTENT_BUILD, alive: contextAlive, dispose };
globalThis.__chatDingerContentInstance = instance;
// Only an invalid context handles this event. Page scripts cannot stop a live copy.
function retireInvalidContext() { if (!contextAlive()) dispose(); }
window.dispatchEvent?.(new Event(INSTANCE_EVENT));
window.addEventListener(INSTANCE_EVENT, retireInvalidContext);

function dispose() {
  if (disposed) return;
  disposed = true;
  diagnosticSession?.discard();
  detector?.stop();
  window.removeEventListener('DOMContentLoaded', init);
  window.removeEventListener('pagehide', onPageHide);
  window.removeEventListener('pageshow', onPageShow);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  window.removeEventListener('focus', clearUnreadTitle);
  // Restore the title before a new copy of the script takes over.
  clearUnreadTitle();
  window.removeEventListener(INSTANCE_EVENT, retireInvalidContext);
  try { chrome.runtime.onMessage.removeListener?.(onRuntimeMessage); } catch (_error) {}
  try { chrome.storage.onChanged.removeListener?.(onStorageChanged); } catch (_error) {}
  if (globalThis.__chatDingerContentInstance === instance) {
    delete globalThis.__chatDingerContentInstance;
    delete globalThis.__chatDingerContentLoaded;
  }
}

function recordSoundEvent(outcome) {
  soundEvents.push({ at: Date.now(), outcome });
  if (soundEvents.length > 12) soundEvents.shift();
  diagnosticSession?.noteEvent({ event: 'sound', outcome });
}

function normalizeSettings(rawSettings) {
  if (Shared?.normalizeSettings) return Shared.normalizeSettings(rawSettings);
  return { ...DEFAULT_SETTINGS, ...(rawSettings || {}) };
}

async function logIfDev(level, ...args) {
  if (!chrome.runtime?.id || !chrome.storage?.local) return;
  try {
    const { isDevMode } = await chrome.storage.local.get('isDevMode');
    if (!isDevMode) return;
    const logger = console[level] || console.log;
    logger('Chat Dinger:', ...args);
  } catch (error) {
    console.error('Chat Dinger: Failed to check developer mode:', error.message);
  }
}

function isSafeSelector(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > SELECTOR_LENGTH_LIMIT) return false;
  try {
    document.querySelector(value);
    return true;
  } catch {
    return false;
  }
}

function validatedSelectorList(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.slice(0, SELECTOR_LIMIT).filter(isSafeSelector))];
}

function readServerSelectors(rawSelectors) {
  const custom = Shared.validateSelectorConfig(rawSelectors);
  return custom ? validatedSelectorList(custom.mainButtonSelectors) : [];
}

function applySelectorSources() {
  const previousRevision = Shared.selectorFingerprint(currentChatGptSelectors);
  currentChatGptSelectors = [...new Set([...localSelectors, ...serverSelectors, ...CHATGPT_BUTTON_SELECTORS])];
  detector?.setSelectors(currentChatGptSelectors);
  diagnosticSession?.noteEvent({ event: 'selector_update', previousRevision,
    selectorRevision: Shared.selectorFingerprint(currentChatGptSelectors),
    localCount: localSelectors.length, serverCount: serverSelectors.length });
}

async function loadState() {
  const result = await chrome.storage.local.get(['chatAlertSettings', 'customSelectors', 'localMainButtonSelectors']);
  settings = normalizeSettings(result.chatAlertSettings);
  serverSelectors = readServerSelectors(result.customSelectors);
  localSelectors = Shared.validateLocalSelectors(result.localMainButtonSelectors, document) || [];
  applySelectorSources();
}

function markGenerationEnd() {
  if (!generationTimeStart) return 0;
  const duration = Math.max(0, Date.now() - generationTimeStart);
  generationTimeStart = null;
  return duration;
}

async function requestBackgroundNotification() {
  if (!contextAlive()) { dispose(); return false; }
  recordSoundEvent('requested');
  try {
    const response = await chrome.runtime.sendMessage({
      action: 'playNotificationSound',
      title: 'Chat Dinger',
      message: 'Your ChatGPT response is ready.'
    });
    if (response?.success === true && response?.skipped === true) {
      const reason = ['disabled', 'active_tab', 'superseded'].includes(response.skipReason) ? response.skipReason : 'unknown';
      recordSoundEvent(`skipped_${reason}`);
      return false;
    }
    const played = response?.success === true && response.audioStarted === true;
    recordSoundEvent(played ? 'started' : 'failed');
    setAudioFailure(!played);
    return played;
  } catch (error) {
    recordSoundEvent('request_failed');
    console.error('Chat Dinger: Could not request a background alert:', error.message);
    setAudioFailure(true);
    return false;
  }
}

async function playAlert() {
  if (!settings.enabled) { recordSoundEvent('skipped_disabled'); return false; }
  return requestBackgroundNotification();
}

async function recordCompletion(duration, alertPlayed) {
  if (!contextAlive()) return { success: false };
  try {
    return await chrome.runtime.sendMessage({
      action: 'recordCompletion',
      duration,
      soundFile: settings.selectedSound,
      alertPlayed
    });
  } catch (error) {
    console.error('Chat Dinger: Could not record completion:', error.message);
    return { success: false };
  }
}

// Never create, replace, or remove page nodes. ChatGPT is a React app, and an
// earlier version crashed pages in Brave when it inserted nodes. The
// document.title setter removes the title's child nodes and adds a new Text
// node, which can detach a node React holds. So change only the nodeValue of
// the existing Text node. With no title or no Text node, do nothing.
function titleTextNode() {
  const node = document.querySelector('head > title')?.firstChild;
  return node?.nodeType === 3 ? node : null;
}

function iconLinks() {
  return [...document.querySelectorAll('head > link[rel~="icon"]')];
}

function applyUnreadMark() {
  const links = iconLinks();
  // The yellow icon is the mark. The title prefix is only the fallback for a
  // page with no icon link, so a tab never shows two dots.
  const node = links.length ? null : titleTextNode();
  if (node && !node.nodeValue.startsWith(UNREAD_MARK)) node.nodeValue = UNREAD_MARK + node.nodeValue;
  // Swap only the href and type attributes of the existing icon links, and
  // keep the originals so the clear can put them back.
  for (const link of links) {
    if (link.getAttribute('href') === UNREAD_ICON) continue;
    if (!iconOriginals.has(link)) iconOriginals.set(link, { href: link.getAttribute('href'), type: link.getAttribute('type') });
    link.setAttribute('href', UNREAD_ICON);
    if (link.hasAttribute('type')) link.setAttribute('type', 'image/png');
  }
}

function markUnreadTitle() {
  if (!titleTextNode() && !iconLinks().length) return;
  applyUnreadMark();
  unreadMarked = true;
  if (titleObserver) return;
  // ChatGPT rewrites the title when a conversation gets a name, and can reset
  // the icon link. Put the mark back. The checks in applyUnreadMark stop our
  // own changes from causing a loop.
  titleObserver = new MutationObserver(() => { if (unreadMarked) applyUnreadMark(); });
  titleObserver.observe(document.head, { childList: true, subtree: true, characterData: true,
    attributes: true, attributeFilter: ['href'] });
}

function clearUnreadTitle() {
  unreadMarked = false;
  titleObserver?.disconnect();
  titleObserver = null;
  const node = titleTextNode();
  if (node?.nodeValue.startsWith(UNREAD_MARK)) node.nodeValue = node.nodeValue.slice(UNREAD_MARK.length);
  for (const [link, original] of iconOriginals) {
    if (link.getAttribute('href') !== UNREAD_ICON) continue;
    if (typeof original.href === 'string') link.setAttribute('href', original.href);
    if (typeof original.type === 'string') link.setAttribute('type', original.type);
    else link.removeAttribute('type');
  }
  iconOriginals.clear();
}

function onVisibilityChange() {
  if (document.visibilityState === 'visible') clearUnreadTitle();
}

// The user is not looking when the tab is hidden or its window has no focus.
function tabUnseen() {
  return document.visibilityState !== 'visible' || !(document.hasFocus?.() ?? true);
}

async function completeGeneration(reason) {
  if (completionInFlight) return;
  completionInFlight = true;
  const duration = markGenerationEnd();
  logIfDev('log', `Generation finished by ${reason}. Duration: ${duration}ms.`);

  try {
    // Mark the title first, so it works even when the sound fails.
    if (settings.enabled && settings.markUnreadTab && tabUnseen()) markUnreadTitle();
    const alertPlayed = await playAlert();
    if (!alertPlayed) return;
    await recordCompletion(duration, alertPlayed);
  } finally {
    completionInFlight = false;
  }
}

// Keep this script read-only with respect to the page DOM. ChatGPT's renderer
// owns the composer child nodes, including nodes used during hydration.
// Alert controls and review links belong in the extension popup.
function currentStatus() {
  detector?.check();
  return { success: true, state: 'checking', ...effectiveHealth(detector?.getStatus()), site: SITE, audioFailed,
    contentBuild: CONTENT_BUILD,
    selectorRevision: Shared.selectorFingerprint(currentChatGptSelectors),
    pageUi: 'popup-only' };
}

function effectiveHealth(health = {}) {
  return audioFailed && settings.enabled
    ? { ...health, state: 'unavailable', code: 'audio_failed' }
    : health;
}

function publishHealth(health = detector?.getStatus()) {
  if (!contextAlive()) { dispose(); return; }
  if (!health) return;
  const effective = effectiveHealth(health);
  try {
    chrome.runtime.sendMessage({ action: 'detectorHealth', health: {
      state: effective.state, code: effective.code, attempts: effective.attempts,
      nextRetryAt: effective.nextRetryAt,
      selectorRevision: Shared.selectorFingerprint(currentChatGptSelectors)
    } }).catch(() => {});
  } catch (_error) {}
}

function setAudioFailure(failed) {
  if (audioFailed === failed) return;
  audioFailed = failed;
  publishHealth();
}

function diagnosticEvidence({ scan = false, since = null } = {}) {
  const status = scan ? currentStatus() : {
    ...effectiveHealth(detector?.getStatus()), contentBuild: CONTENT_BUILD,
    selectorRevision: Shared.selectorFingerprint(currentChatGptSelectors), audioFailed
  };
  const detectorEvidence = detector?.getDiagnostics?.({ scan }) || null;
  if (since !== null && detectorEvidence && Number.isFinite(detectorEvidence.traceStartedAt)) {
    detectorEvidence.events = detectorEvidence.events.filter(event => detectorEvidence.traceStartedAt + event.ms >= since);
  }
  return { success: true, status,
    detector: detectorEvidence,
    selectorSources: { localCount: localSelectors.length, serverCount: serverSelectors.length,
      effectiveCount: currentChatGptSelectors.length },
    sound: { enabled: settings.enabled, notifyOnActiveTab: settings.notifyOnActiveTab,
      volume: settings.volume, failed: audioFailed, events: soundEvents
        .filter(event => since === null || event.at >= since).map(event => ({ ...event })) } };
}

function diagnosticSnapshot(startedAt) {
  const evidence = diagnosticEvidence({ since: startedAt });
  const sources = { local: [...localSelectors], server: [...serverSelectors], builtIn: [...CHATGPT_BUTTON_SELECTORS] };
  return {
    status: { state: evidence.status.state, code: evidence.status.code, enabled: evidence.status.enabled,
      monitoring: evidence.status.monitoring, isGenerating: evidence.status.isGenerating, audioFailed,
      attempts: evidence.status.attempts, selectorRevision: evidence.status.selectorRevision },
    signals: evidence.detector?.signals, detectorControls: evidence.detector?.controls,
    selectors: sources, dom: globalThis.ChatDingerDiagnostics.captureControls(document, sources,
      globalThis.ChatDingerDetector, Shared.getChatGPTButtonState),
    sound: { enabled: settings.enabled, notifyOnActiveTab: settings.notifyOnActiveTab, volume: settings.volume,
      lastEvent: evidence.sound.events.at(-1) || null }
  };
}

function onRuntimeMessage(message, sender, sendResponse) {
  if (message?.target === 'offscreen') return false;
  if (message?.action === 'getStatus') {
    sendResponse(currentStatus());
    return false;
  }
  if (message?.action === 'getDiagnostics' && sender?.id === chrome.runtime.id && !sender.tab) {
    sendResponse(diagnosticEvidence({ scan: true }));
    return false;
  }
  if (['diagnosticSessionStatus', 'startDiagnosticSession', 'finishDiagnosticSession', 'discardDiagnosticSession'].includes(message?.action)) {
    if (sender?.id !== chrome.runtime.id || sender.tab) return false;
    if (!diagnosticSession) { sendResponse({ success: false, code: 'diagnosis_unavailable' }); return false; }
    let report;
    switch (message.action) {
      case 'startDiagnosticSession': diagnosticSession.start(); break;
      case 'finishDiagnosticSession': report = diagnosticSession.finish('user_finished', message.heardSound); break;
      case 'discardDiagnosticSession': diagnosticSession.discard(); break;
    }
    sendResponse({ success: true, session: diagnosticSession.status(), ...(report ? { report } : {}) });
    return false;
  }
  if (message?.action === 'setAudioHealth' && sender?.id === chrome.runtime.id
    && !sender.tab && typeof message.failed === 'boolean') {
    setAudioFailure(message.failed);
    sendResponse(currentStatus());
    return false;
  }
  if (message?.action === 'recoverDetection' && sender?.id === chrome.runtime.id) {
    if (!detector) {
      sendResponse({ success: false });
      return false;
    }
    detector.recover({ manual: true }).then(() => sendResponse(currentStatus()), () => sendResponse({ success: false }));
    return true;
  }
  return false;
}
chrome.runtime.onMessage.addListener(onRuntimeMessage);

function onStorageChanged(changes, namespace) {
  if (namespace !== 'local') return;
  if (changes.chatAlertSettings) {
    settings = normalizeSettings(changes.chatAlertSettings.newValue);
    detector?.setEnabled(settings.enabled);
    if (!settings.enabled || !settings.markUnreadTab) clearUnreadTitle();
  }
  if (changes.customSelectors || changes.localMainButtonSelectors) {
    if (changes.customSelectors) serverSelectors = readServerSelectors(changes.customSelectors.newValue);
    if (changes.localMainButtonSelectors) {
      localSelectors = Shared.validateLocalSelectors(changes.localMainButtonSelectors.newValue, document) || [];
    }
    applySelectorSources();
    detector?.check();
  }
}
chrome.storage.onChanged.addListener(onStorageChanged);

async function init() {
  if (!contextAlive()) return;
  if (SITE !== 'CHATGPT') return;
  if (!Shared?.getChatGPTButtonState || !Shared?.normalizeSettings || !globalThis.ChatDingerDetector) {
    console.error('Chat Dinger: The shared API did not load.');
    return;
  }
  try {
    await loadState();
  } catch (error) {
    console.error('Chat Dinger: Could not load settings:', error.message);
  }
  if (!contextAlive()) return;
  detector = globalThis.ChatDingerDetector.create({
    document, window, getButtonState: Shared.getChatGPTButtonState,
    refresh: async () => {
      diagnosticSession?.noteEvent({ event: 'selector_refresh_start' });
      let result;
      try {
        result = await chrome.runtime.sendMessage({ action: 'refreshSelectors', reason: 'recovery' });
      } catch (error) {
        diagnosticSession?.noteEvent({ event: 'selector_refresh_result', success: false });
        throw error;
      }
      diagnosticSession?.noteEvent({ event: 'selector_refresh_result', success: result?.success === true,
        retryAfterMs: Number.isFinite(result?.retryAfterMs) ? result.retryAfterMs : null });
      if (result?.success && result.config) {
        // Read storage again rather than letting an in-flight recovery replace
        // a newer local edit. The detector must not apply the raw server config.
        const stored = await chrome.storage.local.get('customSelectors');
        serverSelectors = readServerSelectors(stored.customSelectors);
        applySelectorSources();
      }
      return { success: result?.success, retryAfterMs: result?.retryAfterMs };
    },
    onHealth: publishHealth,
    onTrace: entry => diagnosticSession?.noteEvent(entry),
    onComplete: duration => {
      completionQueue = completionQueue.catch(() => {}).then(() => {
        if (!contextAlive()) return;
        generationTimeStart = Date.now() - duration;
        return completeGeneration('response controls returned to idle');
      }).catch(() => {});
    }
  });
  detector.setSelectors(currentChatGptSelectors);
  detector.setEnabled(settings.enabled);
  detector.start();
  if (globalThis.ChatDingerDiagnostics) {
    diagnosticSession = globalThis.ChatDingerDiagnostics.createSession({
      window, document, capture: diagnosticSnapshot, finalEvidence: startedAt => diagnosticEvidence({ since: startedAt })
    });
  }
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('focus', clearUnreadTitle);
}

function onPageHide() {
  if (diagnosticSession?.status().phase === 'recording') diagnosticSession.finish('page_navigation');
  detector?.stop();
}

function onPageShow(event) {
  if (!event.persisted || !contextAlive()) return;
  detector?.start();
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}

})();
