# TODO

## Features

- **Days of the week.** The time window applies every day. Let it be limited to chosen days (for example weekdays only), with `isWithinWindow()` in `src/scripts/schedule.js` taking the day into account.
- **Several jobs.** There is one URL pattern and one piece of code. Allow a list of jobs, each with its own pattern, code, time window and on/off switch, and show each job's last execution separately.
- **Longer intervals.** Code runs every minute. Let a job run every _n_ minutes instead (still driven by the one-minute alarm).
- **Run now.** A button on the settings page and in the overlay that runs the code in matching tabs straight away, so a change can be tried without waiting for the next minute.
- **Execution history.** Keep the last few results per tab (time, result or error) instead of only the last one, and show them on the settings page.
- **Code editor.** Syntax highlighting and a syntax check for **Code to execute**, so a typo shows before the next run rather than as a red **Last execution**.
- **Snippet library.** Keep a few named snippets (the keydown snippet and your own) to switch between, instead of one code box.
- **More languages.** Move the settings page and overlay text into `_locales` so they can be translated.

## Publish to the Chrome Web Store

- [ ] **Create the Chrome Web Store extension**: upload the first version by hand in the Developer Dashboard (`npm run package`, then upload the ZIP from `package/`); the API behind `npm run deploy` can't create an item. Fill in the Store listing from `store-assets/copy/description.txt` and `store-assets/images/`, and the Privacy tab, with a justification for `userScripts`, `scripting` and `<all_urls>` (it runs code the user writes, in pages the user chooses). The store gives the item its own ID: replace the manifest's `key` with the item's public key (Developer Dashboard > Package > View public key), and tell users to export their settings before switching and import them after (synced settings follow the extension ID).
- [ ] **Deploy to the Chrome Web Store**: follow "One-time setup" under "Deploying to the Chrome Web Store" in the README, try `npm run deploy -- --dry-run`, then `npm run deploy` (uploads a draft) or `npm run deploy -- --publish`.

## Housekeeping

- Unit tests for `src/scripts/background.js` and `src/scripts/indicator.js`, using a mock of the `chrome.*` APIs.
- A GitHub Actions workflow that runs `npm run lint` and `npm test` on every push.
- Rename the repo folder from `chrome-scheduled-poller` to match the extension's name (Scheduled Executor).
- A release script that bumps the version, updates the changelog and packages the extension in one step.


SCE: overlay off option on top of options stack
anchor overflow to html element (for resize, zoom)
