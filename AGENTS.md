# Agent maintenance

Read [maintenance/README.md](maintenance/README.md) before troubleshooting or changing selector detection. Prefer the guided diagnostic report (Plan A); request its complete JSON file if a clipboard summary omits needed evidence. Use the manual scripts (Plan B) only when necessary.

Use evidence to distinguish selector mismatches, state-classification errors, tracking problems, and audio failures. Do not treat missing controls as a completed response. Keep local selector additions separate from the server cache; do not turn a site-specific workaround into a built-in rule without justification. Keep changes narrowly scoped, preserve existing alert and metrics behavior, and follow the README's contribution and release checks. Run `npm ci` and `npm run check`; distinguish automated tests from real-browser verification.

Do not collect chat prompts, response text, conversation URLs, cookies, tokens, or account identifiers. The report's `project` and fixed English `instruction` fields are provided by the export UI, not collected chat content. Review reports before sharing.
