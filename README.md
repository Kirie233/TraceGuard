# TraceGuard

<p align="left">
  <b>English</b> | <a href="README.zh-CN.md"><b>简体中文</b></a>
</p>

A Chrome Manifest V3 extension for previewing and selectively cleaning sensitive browser history with local-first matching and optional user-provided AI review.

## Load In Chrome

1. Open `chrome://extensions`.
2. Enable `Developer mode`.
3. Click `Load unpacked`.
4. Select this project folder.
5. Open the extension popup and run `Scan`.

## Current MVP

- Scans browser history with `chrome.history.search`, splitting dense time ranges so large histories are covered.
- Matches adult / NSFW domains from a bundled offline database plus custom local lists.
- Supports an allowlist to prevent false positives.
- Shows a preview before deleting anything.
- Deletes selected records with `chrome.history.deleteUrl`.
- Optional OpenAI-compatible AI review can classify uncertain records when the user supplies their own API key.

## Bundled Database

The extension loads `data/adult-domains.json` at runtime. The current bundled snapshot is generated from UT1 adult categories, oisd NSFW, and HaGeZi NSFW.

Generate a fresh bundled snapshot with:

```powershell
node scripts/build-database.mjs
```

The default `lite` preset uses HaGeZi NSFW only so the extension package stays smaller. Other presets are available:

```powershell
node scripts/build-database.mjs --preset=lite
node scripts/build-database.mjs --preset=balanced
node scripts/build-database.mjs --preset=full
```

- `lite`: HaGeZi NSFW.
- `balanced`: HaGeZi NSFW + oisd NSFW.
- `full`: HaGeZi NSFW + oisd NSFW + UT1 adult categories.

The script writes a normalized and deduplicated `data/adult-domains.json` with source metadata. Review the upstream list licenses before distributing a packaged extension.

## Development Order

1. Replace the sample domains in settings with imported public lists.
2. Add a database updater for UT1, oisd NSFW, or HaGeZi NSFW.
3. Store normalized domain indexes in `chrome.storage.local` or IndexedDB.
4. Add import / export for user allowlist and denylist.
5. Add tests for domain normalization and NSFW matching.
6. Only then consider automatic cleanup modes.

## Privacy Rules

- Keep classification local by default.
- Send only sanitized records to user-provided AI APIs.
- Never send full URLs, visit times, cookies, or account identifiers by default.
- Never auto-delete AI matches unless the user explicitly enables that behavior.
