# JejakDuit

Bot Telegram pencatat keuangan pribadi Pal. Google Apps Script (V8) bound ke Sheet, deploy via clasp, unit test Core via vitest.

## Specs (source of truth)
- Current: docs/specs/ (check each file's `version` and `status: current`)
- Active change: docs/changes/v1.1.0-recurring-monthly-report/CHANGE.md
  → Implement ONLY what the active change describes. Where it conflicts with docs/specs, the change wins.
- Built after it, also waiting for release: docs/changes/v1.2.0-pdf-import/CHANGE.md, docs/changes/v1.3.0-need-want/CHANGE.md
- docs/changes/archive/ is history only — never use it as requirements.
- Versions: PATCH = fix/tidy (builder directly) · MINOR = something new · MAJOR = direction/structure change. MINOR/MAJOR are planned as a CHANGE.md first.

## Working rules
- Behaviour: docs/specs/APP_FLOW.md (follow flows exactly). Bot text: docs/specs/DESIGN_SPEC.md. Structure/schema/don't-list: docs/specs/TECH_SPEC.md §3, §4, §9.
- `src/Core/` is pure JS (no SpreadsheetApp/UrlFetchApp/GmailApp); each file ends with `if (typeof module !== 'undefined') module.exports = {...}`. Cross-Core deps resolve lazily (`typeof X !== 'undefined' ? X : require(...)`).
- All user-facing strings live in `src/Messages.js`. Money = integer rupiah. Time = WIB via `DateWib`.
- Test first for Core: `npm test`.
- Use the Dev Sheet ("JejakDuit - Dev") until cutover. Never touch the old n8n bot/workflows.
- Never commit secrets or `.clasp.json` credentials; Script Properties hold TELEGRAM_BOT_TOKEN, OPENAI_API_KEY, WEBHOOK_KEY, ALLOWED_CHAT_ID.

## Testing and scope
- Test only what you changed, once. Run the full suite once, before the PR.
- No benchmarks, old-vs-new comparisons or re-runs of passing tests unless Pal asks.
- Do what was asked. List other work worth doing at the end and leave it alone.
- Check as much as needed for hard-to-reproduce bugs, migrations, payments and store releases.
- Weigh another agent's objection against the docs, then decide. Pal's approval gates still apply.
