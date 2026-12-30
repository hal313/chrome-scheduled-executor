# Changelog

All notable changes to Scheduled Executor. Versions match `src/manifest.json`.

## [Unreleased]

## [1.10.2] - 2026-12-30

### Added
- **Several jobs.** Each job has a name, a URL pattern, its code, its own on/off switch and any number of **day/time blocks** (the days of the week, and a start and stop time). Jobs are cards on the settings page: add, delete, reorder, and open or close them. Each shows its state, when it next starts or stops, and its own last execution.
- A tab belongs to the first job whose pattern matches it: only that job runs there, and the tab's overlay shows it. When several jobs match, the overlay shows a **yellow dot**, and its tooltip names the others. The settings page flags it too: a yellow dot by the job's name and a note under its URL pattern, from the open tabs, and for two jobs with the same pattern.
- The overlay's tooltip names the tab's job and says when it next starts or stops.
- **Intervals:** each job runs every _n_ whole minutes (1 to 1440), set under **When to execute**. It runs as soon as its time starts, then after each interval. Jobs saved or exported before this run every minute.
- **Run continuously**, or at set times: two radio buttons under **When to execute**, after **Run on one computer only** and **Run every _n_ minutes**. Both use the interval. Running continuously means all day, every day, while the job is on; its times are greyed out and ignored, and kept for switching back.
- **Run now**, on each job's card and in the overlay: runs the job in its tabs straight away, whatever its times, switches and interval.
- **History** on each job's card: its last 10 executions, each with every tab's result. Runs started with **Run now** are marked; **Clear history** empties it. Kept per browser.
- **Run on one computer only:** a checkbox on each job. When you're signed in to the same Chrome profile on several computers, only one of them (whichever has the job's tabs open first) runs it; another takes over when it closes them. Coordinated through Chrome sync, so at a handoff two may run for a minute or two. Name each computer under **This computer's name**, and the others show which one has the job, on its card and with a new hollow blue ↗ look on the overlay.
- **Code editor:** each job's **Code to execute** box has line numbers, highlights the code and checks it as you type. A syntax error shows in red under the box, with its line and column; its line number turns red and the spot is underlined. Names the code uses but never defines, that aren't browser globals either (a typo like `ture` for `true`), are underlined in amber and listed under the box, as a warning, since the page may define them. Tab indents, and Enter keeps the line's indent. Uses [acorn](https://github.com/acornjs/acorn), vendored in `src/vendor/acorn/` (`npm run vendor` updates it).
- **Anchor the overlay to an element of the page**, per job: click the new ⚓ icon on the overlay and then the element, or type a CSS selector under **Overlay position** on the job's card and choose where the overlay goes (left, right, above or below it, centred along that side; over its middle; or inside a corner). It follows the element as the page scrolls and changes. Where the element isn't found, the overlay goes where it was dragged to, or the corner.
- A dragged overlay keeps its spot as a share of the window, so it moves in proportion when the window or screen changes size. Spots saved in pixels are converted.
- **Duplicate job**, beside **Delete job** on each job's card: adds a copy just below it, named "… (copy)".

### Changed
- **Upgrading:** the URL pattern, code and start/stop time become one job, "Job 1", running every day as before. Update the extension on every computer you use it on; older copies don't know about jobs.
- The overlay's buttons act on the tab's job: sleeping, running for an hour and going back to the schedule are per job, and **Enable / Disable the normal schedule** are now **Turn this job on / off**. **Executing enabled** on the settings page stays as a switch for every job at once.
- Each job is its own sync item, so each job's code can be up to about 8 KB.
- Exports include every job (format version 2). Importing a file with jobs replaces your jobs; a file from 1.10 or earlier becomes one job.
- The Schedule, Pages and code, and Status cards on the settings page are replaced by the Jobs card.
- The overlay's on/off switch is now **Hide the overlay**, at the top of the **Overlay** card on the settings page, as in Google Calendar Enhancements. The **Indicators on matching tabs** card is now **Tab title**, with just the ⏱ switch.

## [1.10.1] - 2026-12-30

### Added
- **Back up and restore** on the settings page: **Export settings** saves every setting, including the code, to a JSON file, and **Import settings…** loads one. Unknown or invalid settings in the file are skipped and listed.
- `npm run package` builds a reproducible ZIP for the Chrome Web Store in `package/`, and `npm run deploy` uploads it (once the extension is in the store). Both scripts are shared with the other extensions.
- `npm run lint`: ESLint for `src/`, `ext/scripts/` and `test/` (`eslint.config.mjs`).
- Tests for export and import, the package and deploy scripts, and checks that the versions match and every file the manifest, modules and options page refer to exists.
- `CLAUDE.md`, and the store listing's description and images in `store-assets/`.
- The overlay can be arranged like the one in Google Calendar Enhancements:
  - **Move it**: drag the badge anywhere in the window. Each computer remembers its own spot, and every matching tab follows it.
  - **Pin it**: a new pin icon (just after the gear) keeps the overlay open where it is, with its icons showing without hovering. It can still be dragged; clicking the pin again lets it close.
  - **Resize it**: Ctrl+scroll (⌘+scroll on a Mac) or a pinch over the badge, from 70% to 200% in steps of 10%. Kept per computer.
- An **Overlay** card on the settings page: drag the icons (or use the arrows) to change their order, and switch off the ones you don't want (the gear always shows; switching off the pin also unpins the overlay). It also has **Reset position** and a **Size** stepper.
- Tests for the overlay order and size settings, and checks that the overlay, the settings and the settings page list the same icons and storage keys.
- A **red dot** on the overlay's badge while "Allow User Scripts" is off for the extension, so the code can't run. The state icon's tooltip says how to turn it on; the dot goes away within a minute of switching it on, or straight away when the settings page is open.

### Changed
- **The extension now lives in the `src` folder**, laid out like Google Calendar Enhancements: `src/manifest.json`, `src/scripts/`, `src/options/` and `src/images/`, with the build scripts in `ext/scripts/`. If you load it unpacked, remove it from `chrome://extensions` and **Load unpacked** the `src` folder instead of the repository's. The extension ID doesn't change, so settings are kept.
- Removed the old overlay screenshots from the top of the repository.
- The state icon's tooltip says how to move and resize the badge. Near the top or left edge of the window, the buttons' tooltips open below or to the right so they stay visible.

## [1.8.0] - 2026-11-25

### Changed
- **Pause until the end of the day** is now **Sleep until the end of the day**, to match **Sleep for 1 hour**. The settings page shows "Sleeping (until the end of the day)" under **Status**.

## [1.7.3] - 2026-11-24

### Added
- **Pause until the end of the day** button in the overlay, between **Extension options** and **Sleep for 1 hour**. Stops executing until midnight (local time), even inside the time window. Like the 1-hour overrides, it syncs, shows the amber dot, and **Back to schedule** cancels it. The settings page shows "Paused (until the end of the day)" under **Status**.

## [1.7.2] - 2026-11-22

### Changed
- The **Status** card on the settings page shows the current state and the last execution as two rows, like the **Indicators on matching tabs** card.

### Removed
- **Back to schedule** button on the settings page. Use **Back to schedule** in the overlay instead.

## [1.7.1] - 2026-11-22

### Removed
- **On for 1 hour** and **Off for 1 hour** buttons on the settings page. Use **Run for 1 hour** and **Sleep for 1 hour** in the overlay instead. **Back to schedule** still appears under **Status** while an override is running.

## [1.7.0] - 2026-11-22

### Changed
- The settings page is redesigned to match the Google Calendar Enhancements options page: a header with the name and version, settings grouped into cards (**Schedule**, **Pages and code**, **Indicators on matching tabs**, **Status**), and switches for the on/off settings. Light and dark mode follow the system.
- Settings save as soon as they change (text boxes when you leave them), with **Saved** shown in the header. The **Save** button is gone. Invalid values aren't saved; the hint under them says why.
- The toolbar pop-up keeps a fixed width (it opens the page as `options.html?popup`).

## [1.6.5] - 2026-11-22

### Fixed
- Turning off **Show the overlay in the page corner** (or the tab-title indicator) now always removes it from matching tabs. Before, tabs could keep their overlay if the extension had been reloaded or two refreshes overlapped.
- After the extension is reloaded or updated, or Chrome starts, overlays left in open pages by the previous copy of the extension (with buttons that did nothing) are replaced right away instead of at the next minute.

### Changed
- The settings page is styled with [Tailwind CSS](https://tailwindcss.com/). It looks the same as before, in light and dark mode. `src/options.css` is now compiled from `styles/options.tailwind.css` with `npm run build:css` (or `npm run watch:css` while editing) and committed, so the extension still loads unpacked without a build step.
- The overlay checkbox on the settings page now reads **Show the overlay in the page corner**.

## [1.6.4] - 2026-11-22

### Changed
- Hovering the overlay opens a row of icon buttons instead of the text pill and **⋯** pop-up, left to right: **Extension options**, **Sleep for 1 hour**, **Run for 1 hour**, **Back to schedule**, **Enable the normal schedule** and **Disable the normal schedule**. The state icon stays on the right.
- Each overlay button shows its name in a tooltip as soon as you hover it.
- The button for what's in effect (a running override, or else the schedule switch) is highlighted. **Back to schedule** is dimmed when no override is running.
- **Enable** and **Disable the normal schedule** turn "Executing enabled" on or off and cancel any 1-hour override.
- The time window, last execution and when an override ends are in the state icon's tooltip.

## [1.6.3] - 2026-11-22

### Fixed
- Tabs that Chrome has put to sleep (discarded by Memory Saver) are skipped instead of being reported as failures every minute. When every matching tab is asleep, the status says so.

## [1.6.2] - 2026-11-18

### Changed
- **Settings** in the overlay pop-up is a gear icon button.

## [1.6.1] - 2026-11-18

### Changed
- The overlay is back to a one-line pill that slides open on hover. A **⋯** button at the end opens a pop-up with the details and the override and Settings buttons. It closes after a button, on a click elsewhere, or on Escape.

## [1.6.0] - 2026-11-18

### Added
- **On for 1 hour**, **Off for 1 hour** and **Back to schedule** overrides, in an overlay flyout and on the settings page. Overrides sync and expire on their own. **On** runs once immediately. A small amber dot on the overlay marks a running override.
- **Settings** button in the overlay flyout.

## [1.5.0] - 2026-11-17

### Added
- Settings for the indicators: the ⏱ tab-title prefix while executing, and the corner overlay. Both on by default.

### Changed
- The overlay shows on every matching tab, with a different look for executing, waiting (outside the time window) and disabled.

## [1.4.0] - 2026-11-17

### Added
- Indicators on tabs where the executor is active: a ⏱ prefix on the tab title, and a faded badge in the corner that shows the last run on hover.

## [1.3.0] - 2026-11-17

### Added
- Code to execute is entered on the settings page and synced. It runs in each matching page like code typed into the DevTools console, can use `await`, and whatever it returns is shown as the last execution. Needs Chrome's **Allow User Scripts** switch for the extension; the settings page shows a banner when it's off.

## [1.2.1] - 2026-11-17

### Changed
- Renamed from Scheduled Poller to Scheduled Executor.

## [1.2.0] - 2026-11-17

### Added
- Settings sync across every Chrome signed in to the same account (the extension ID is pinned in the manifest). The settings page refreshes when synced changes arrive.

## [1.1.0] - 2026-11-17

### Added
- URL pattern (regular expression): code only runs in open tabs whose URL matches. The settings page checks the pattern and shows how many open tabs match.

### Changed
- The `pollUrl` setting is renamed to `url`; existing settings are migrated.

## [1.0.0] - 2026-11-17

### Added
- First version: runs every minute, only between a start and stop time (windows can cross midnight), with a settings page.
