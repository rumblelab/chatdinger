// Paste into the ChatGPT DevTools Console with Chat Dinger as the execution context.
// Read-only. Run before sending, during generation and after completion.
(async () => {
  const { ChatDingerShared: Shared, ChatDingerDetector: Detector, ChatDingerDiagnostics: Diagnostics } = globalThis;
  if (!Shared || !Detector || !Diagnostics) {
    throw new Error('Select the Chat Dinger extension context and reload the extension if necessary.');
  }
  const { customSelectors, localMainButtonSelectors } = await chrome.storage.local.get([
    'customSelectors', 'localMainButtonSelectors'
  ]);
  const sources = {
    local: Shared.validateLocalSelectors(localMainButtonSelectors, document) || [],
    server: Shared.validateSelectorConfig(customSelectors)?.mainButtonSelectors || [],
    builtIn: Detector.BUTTONS
  };
  const dom = Diagnostics.captureControls(document, sources, Detector, Shared.getChatGPTButtonState);
  // Review user-provided selector strings and filtered control attributes before sharing.
  const result = JSON.stringify({ sources, dom }, null, 2);
  console.log(result);
  return result;
})();
