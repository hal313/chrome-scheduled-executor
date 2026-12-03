# CLAUDE.md

Notes for Claude Code when working in this repository. The README covers the features and development in full; this is the short version.

## What this is

Scheduled Executor: a Manifest V3 Chrome extension that runs JavaScript the user writes, every minute, in open tabs whose URL matches a pattern, between a start and stop time. It shows a ⏱ in matching tabs' titles and an overlay badge in their corner. One of four extensions kept alike: google-calendar-enhancements, pintab-chrome-extension, chrome-scheduled-poller (this one) and fsp-schedule-filter. When changing the layout, scripts or conventions here, make the same change in the others.

## Commands

```sh
npm install
npm run lint        # ESLint (eslint.config.mjs)
npm test            # node --test test/*.test.js
npm run build:css   # rebuild src/options/options.css after changing Tailwind classes
npm run package     # lint, build the CSS, write package/scheduled-executor-<version>.zip
npm run deploy      # package, then upload to the Chrome Web Store (needs .env; see the README)
```

Run `npm run lint` and `npm test` before every commit.

## Layout

- `src/`: the extension itself (what Chrome loads unpacked and what gets zipped). `src/manifest.json`, `src/scripts/` (service worker and helpers), `src/options/` (settings page, also the toolbar pop-up as `options.html?popup`), `src/images/` (icons).
- `ext/scripts/`: `package.js` (builds the ZIP) and `deploy.js` (Chrome Web Store API). Identical in all four extensions. They're CommonJS; `ext/package.json` says so, because the rest of this repo is ES modules.
- `test/`: Node's built-in test runner, ES modules, no dependencies. `test/helpers.js` gives the tests `require` for the CommonJS scripts.
- `store-assets/copy/description.txt`: the store listing's description. `store-assets/images/`: screenshots (1280×800) and the promotional tile (440×280).

## Conventions

- Everything in `src/` is an ES module (`"type": "module"` in the manifest's background entry and `<script type="module">` on the options page). Pure helpers (`schedule.js`, `match.js`, `settings.js`) have no `chrome.*` calls at the top level, so the tests import them directly.
- `setIndicator()` in `indicator.js` is injected with `chrome.scripting.executeScript({ func })`, so it must be self-contained: no imports or outside variables. Its storage keys and size limits are duplicated from `settings.js`, and a test checks they match.
- The user's code runs through `chrome.userScripts.execute()`, which needs **Allow User Scripts** turned on for the extension; the options page shows a banner until it is.
- `src/options/options.css` is built from `src/options/tailwind.css` and committed, so `src/` loads without a build step. Rebuild it after changing classes.
- The options page shows the version (`chrome.runtime.getManifest().version`) and has **Export settings** / **Import settings…** (format `scheduled-executor-settings`). A new setting goes in `DEFAULT_SETTINGS` and, if it needs more than a type check, in `validSetting()`, so it survives an export and import. Per-computer state (overlay position, pin, size) is in `chrome.storage.local` and isn't exported.
- Keep the manifest's `key`: it gives the unpacked extension a fixed ID, which settings sync relies on. `package.js` strips it from the ZIP.

## Git (gitflow)

- `main` holds releases; `develop` holds ongoing work. Work on `feature/*` or `bugfix/*` branches off `develop` and merge back with `--no-ff`.
- Each change bumps the version in `src/manifest.json`, `package.json` and `package-lock.json` together (`npm test` checks they match), and adds an entry under `## [Unreleased]` in `CHANGELOG.md`. Put the new version in the commit subject, e.g. `Fix the thing (1.10.1)`.
- Merge `develop` into `main` only when asked for a release (see "Releasing" in the README). A version bump is not a release.
- Don't push unless asked.
