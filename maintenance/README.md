# Maintenance and troubleshooting

This guide is for maintainers and support agents. Start with evidence, prefer a small compatible fix, and do not require DevTools for ordinary diagnosis.

## Architecture and invariants

- `background.js` refreshes the existing server configuration at `https://chatdinger.com/selectors.json` on its established schedule and during failure recovery. The remote cache is `customSelectors`.
- **Settings → Advanced: DOM selectors** stores supplemental CSS rules in `localMainButtonSelectors`: one per line, up to 12 entries and 240 characters per entry. Invalid CSS is rejected, duplicates are removed, and an empty saved list removes only local additions. The default list is empty; no incident-specific selector is preinstalled. The server view is read-only and collapsed by default.
- `content.js` merges local, server, and built-in rules, then passes the effective list to `detector.js`. Storage changes reach open tabs. Recovery must not replace the effective list with the raw remote configuration, including when a local edit occurs during a refresh.
- `shared.js` classifies controls, `detector.js` tracks response lifecycle and cancellation, and `background.js/offscreen.js` handle notification playback. Missing controls do not establish that a response has ended.
- `diagnostics.js` is an opt-in observer, not a second detection state machine. It must not change completion criteria or initiate repair.
- `i18n.js` localizes extension-owned interface text. The local `uiLanguage` preference defaults to English; Simplified Chinese is optional. Do not translate CSS selectors, DOM labels, error codes, storage values, report schema or the English agent instruction. Static UI text uses explicit data-i18n markers; dynamic UI text uses the same translation helper.

## Plan A: guided diagnosis (default)

1. Open the affected ChatGPT tab. In the extension popup, open **Settings → Advanced: DOM selectors → Start diagnosis**.
2. Close the popup and send one message that reproduces the problem. Wait until the response naturally finishes; switching tabs is fine. Do not refresh, close the test tab, or manually retry the connection during this recording. Automatic recovery remains enabled.
3. Reopen the extension. An active or finished recording opens the advanced section automatically, even from another browser tab. **Open test chat** returns to the original tab if needed.
4. Optionally select whether you heard the ding. Click **Finish & copy report** and paste the report into your support conversation. **Save full JSON** exports the complete retained recording, **Copy report again** repeats the export, **Discard** clears the recording, and **Start a new diagnosis** starts another test.

A recording belongs to one test tab, survives closing the popup, and lives in page memory. It is lost when the page is refreshed or closed. A temporary numeric tab ID in extension session storage lets another popup find the original recording; it is not a conversation identifier. Recording stops after 45 minutes (subject to browser scheduling), and no diagnostic observer or polling timer runs when recording is inactive. The recorder does not upload data or make network requests. Existing remote refresh and optional upstream error reporting remain independent.

### Report format and interpretation

The format 3 report includes source selector sets, matched and visible counts, filtered candidate-control attributes, detector signals and health, selector revisions, timeline, checkpoints, and sound outcomes. Candidate discovery is independent of the effective selector list so a missed button can still be found. `selectorSets` deduplicates lists; `samples[].selectorSet` and checkpoint frames reference their array index. Each `dom.matches` array follows the corresponding source rule order; each pair is [matched, visible].

The export includes a configurable `project` (default `rumblelab/chatdinger`) and a fixed English `instruction`. Change the project in the advanced section; saving a blank name restores the default. It is a single-line value limited to 120 characters and stored locally as `diagnosticProject`. It is not sent by automatic error reports or selector requests. A pasted report or attached JSON is sufficient to start the investigation. The original **Copy diagnostics** snapshot also includes this metadata.

Analyze the recording from start through completion. Inspect `globalControls/scopedControls`, per-source match counts, `buttonState`, `busy/idle/tracked`, `response_start/response_end`, `sound.events`, and the user's `heardSound` observation. Timeline `ms` is relative to the recording's `startedAt`; `detectorMs` and final detector event `ms` are relative to `detector.traceStartedAt`. Final detector and sound events are filtered to the recording interval. Do not combine different recordings or tabs as if they were the same test. A successful audio start is not proof that the sound played to completion or was audible.

### Long responses and transient failures

The recorder captures detector transitions directly and separately samples candidate DOM controls. Checkpoints retain an exact triggering event plus the previous sample (`before`) and the next available sample (`after`). A DOM sample can lag the event due to browser scheduling; brief changes may be missed. Do not infer the exact DOM at the event time from the next sample alone.

| Checkpoint | Meaning |
| --- | --- |
| `controls_gap` | A tracked response has neither busy nor idle signals; may be a temporary interface transition, not necessarily a failure. |
| `controls_restored` | Busy or idle evidence returned; inspect response_end before concluding completion. |
| `tracking_ended_during_gap`, `tracking_reset` | Tracking ended or reset; inspect cancellation and navigation. |
| `detection_failure` | A detector health code, such as controls_missing, generation_unconfirmed, or generation_stalled. |
| `selector_update`, `selector_refresh_failed` | Rules were reapplied or a recovery request failed; compare fingerprints to establish an actual rule change. |
| `audio_failure`, `capture_failed` | Audio request failure or diagnostic capture failure. |

Ordinary samples retain the first eight and most recent changes (48 total), the timeline retains the first 24 and most recent events (160 total), and checkpoints retain the first six and most recent entries (16 total). `droppedSamples`, `droppedEvents`, and `droppedCheckpoints` disclose recording-stage eviction. Background timers may be throttled; absent observations are not proof that a transition did not occur.

For a control gap followed by recovery, compare the before/after DOM and match counts, selector revisions, recovery request start/result, selector updates and restored controls in chronological order. A refresh occurring after a gap cannot establish that the refresh caused the initial gap. An unchanged fingerprint plus changing candidates supports DOM or scope changes; a matched but misclassified button suggests state classification. Report the strength of the evidence instead of assuming a cause. A delayed response_end with prompt audio start may indicate delayed completion-confirmation scheduling; concurrent sound replacement is a separate audio issue. This change does not alter either behavior.

### Export and privacy

- **Finish & copy report** copies the full JSON if it fits a 48 KiB (49,152 UTF-8 bytes) application budget, otherwise a valid JSON summary. This is a conservative product limit, not a platform clipboard guarantee.
- The summary prioritizes checkpoints, key lifecycle/recovery/audio events, before/after DOM and referenced selector sets, then ordinary samples. `export.mode` and `omittedSamples/omittedEvents/omittedCheckpoints/omittedCheckpointFrames` disclose export omissions separately from recording eviction. `summaryOnly` marks abbreviated frames. Null selector-set slots preserve original indices. Project and instruction metadata count toward the budget and are retained.
- Use **Save full JSON** to attach all retained evidence if a summary is insufficient or pasting fails. Do not ask the user to reproduce the same problem again merely to obtain the larger report.
- Reports do not read chat text, inputs, URLs, conversation IDs, cookies or tokens. Attribute filtering is not a guarantee of anonymity; users must review their custom selectors, project name, and report before sharing. All guided exports require explicit user action.

## Plan B: manual diagnosis (only when Plan A is insufficient)

1. If sound is missing, use the existing **Test** control. Check Alerts and active-tab sound settings.
2. In Settings, **Diagnostics → Copy diagnostics** captures recent detector and audio events without starting a recording.
3. For an explicit tab ID, use `chrome://extensions/` → Developer mode → Chat Dinger service worker → Console. Run [collect-extension-diagnostics.js](collect-extension-diagnostics.js). A null ID lists tab IDs; insert the test ID and rerun. The script does not change settings or refresh selectors.
4. If DOM evidence is still missing, open ChatGPT DevTools Console and select the Chat Dinger execution context (not the default top context). Run [inspect-selector-matches.js](inspect-selector-matches.js) before sending, during generation or tool transitions, and after completion. For targeted inspection, use the existing `scripts/capture-chatgpt-controls.js` or select the actual control in Elements and inspect its nearest button attributes. Do not share full page HTML or conversation content. Inspect and redact user-specific attribute values before sharing.
5. Keep the same tab and reproduce one response; compare the same evidence as in Plan A.

| Evidence | Likely investigation area |
| --- | --- |
| No matching controls / generation_unconfirmed | Local selector coverage and actual DOM. |
| Matching control, wrong generating classification | `shared.js`. |
| controls_missing after start / no response_end | `detector.js` and the response lifecycle; do not treat disappearance as completion. |
| response_end without requested/started sound | Content/background/offscreen path, audio and intentional suppression. |
| Local addition disappears during recovery | Storage keys and the effective-rule application path. |

A known example is a localized Stop button with a changed composer class and no old ID or test ID. The classifier already recognizes the localized label, but the original selectors may not find it. Provide a narrow, verified CSS rule for the local field first; do not ship a user-specific workaround as a default. A single successful long-response recording confirms that case, not universal compatibility across all tabs and transitions.

## Contribution and verification

Follow the repository README and CI: `npm ci`, `npm run check`, and `npm run package`. Keep permissions, remote endpoints, telemetry defaults, and dependencies unchanged unless separately justified. Keep release version changes and unrelated packaging or audio refactors out of a feature PR. Test both supported languages and fall back to English for unknown preferences. Review any new translation for accessibility labels, dynamic messages and unchanged machine-readable data.

Before proposing changes upstream, run the unpacked extension in Chrome with the original extension disabled. Check:

- Empty local rules preserve the default detector; save valid rules, reject invalid ones, deduplicate, clear, reopen and reset. Verify local rules survive automatic server refresh and an in-flight recovery.
- English is the default; Chinese persists across reopening and switches back. Check popup, setup page, metrics, and desktop notification text.
- The advanced section and server list are collapsed until requested; an active recording reopens the advanced section. Selector data and diagnostic output are not translated.
- New and existing chats, long responses, tool transitions, background tabs, cancellation, and multiple parallel chats; an ordinary completion should notify once.
- Guided capture of unmatched controls, transient control gaps and recovery; verify bounds and omission counts, compact UTF-8 JSON, file export, clipboard failure, repeated copy, discard, expiration, and no new capture while inactive.
- Review generated reports for privacy, compare actual behavior with source and test results, and record the exact revision and test commands. Automated or synthetic tests are not a substitute for real-browser evidence.

If a defect is unrelated to the change, document it as a separate follow-up rather than expanding the PR.
