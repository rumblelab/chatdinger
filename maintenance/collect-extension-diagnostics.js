// Paste into the Chat Dinger Service Worker console. Set tabId to the test tab.
(async () => {
  const tabId = null; // replace with the numeric tab ID after listing
  if (tabId === null) {
    console.table((await chrome.tabs.query({ url: 'https://chatgpt.com/*' }))
      .map(({ id, active, windowId }) => ({ id, active, windowId })));
    return;
  }
  const stored = await chrome.storage.local.get([
    'customSelectors', 'localMainButtonSelectors', 'lastSelectorRefresh', 'lastDetectionFailure'
  ]);
  const diagnostics = await chrome.tabs.sendMessage(tabId, { action: 'getDiagnostics' });
  // Review user-authored selectors before sharing this report.
  const result = JSON.stringify({ tabId, stored, diagnostics }, null, 2);
  console.log(result);
  return result;
})();
