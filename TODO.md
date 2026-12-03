# TODO

## Features

- **Days of the week.** The time window applies every day. Let it be limited to chosen days (for example weekdays only), with `isWithinWindow()` in `src/schedule.js` taking the day into account.
- **Several jobs.** There is one URL pattern and one piece of code. Allow a list of jobs, each with its own pattern, code, time window and on/off switch, and show each job's last execution separately.
- **Longer intervals.** Code runs every minute. Let a job run every _n_ minutes instead (still driven by the one-minute alarm).
- **Run now.** A button on the settings page and in the overlay that runs the code in matching tabs straight away, so a change can be tried without waiting for the next minute.
- **Execution history.** Keep the last few results per tab (time, result or error) instead of only the last one, and show them on the settings page.
- **Export / Import.** Save all settings (including the code) to a JSON file and load them from one, as FSP Schedule Filter does.
- **Code editor.** Syntax highlighting and a syntax check for **Code to execute**, so a typo shows before the next run rather than as a red **Last execution**.
- **Snippet library.** Keep a few named snippets (the keydown snippet and your own) to switch between, instead of one code box.
- **More languages.** Move the settings page and overlay text into `_locales` so they can be translated.

## Housekeeping

- Unit tests for `src/background.js` and `src/indicator.js`, using a mock of the `chrome.*` APIs.
- A lint setup (ESLint) and `npm run lint`.
- A GitHub Actions workflow that runs `npm run lint` and `npm test` on every push.
- Set `version` in `package.json` to match `manifest.json` (it is stuck at 1.0.0), or drop it.
- Rename the repo folder from `chrome-scheduled-poller` to match the extension's name (Scheduled Executor).
- Move the README screenshots (`s-*.png`, `page-badge*.png`, `opts5.png`) out of the repo root into a `docs/` or `store-assets/` folder.
- A release script that bumps the version, updates the changelog and packages the extension in one step.
