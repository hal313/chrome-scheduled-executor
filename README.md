# Scheduled Executor (Chrome extension)

A Manifest V3 Chrome extension that runs JavaScript you enter **every minute** (or every few minutes) inside open tabs whose URL
matches a pattern you choose, but only on the **days and times** you choose. You can set up several
**jobs**, each with its own pattern, code, times and on/off switch.

## Install (load unpacked)

1. Clone this repo (or download it as a ZIP and unzip it).
2. Open `chrome://extensions` in Chrome.
3. Turn on **Developer mode** (top-right toggle).
4. Click **Load unpacked** and select the `src` folder (the one containing `manifest.json`).
   Before version 1.10, the extension was the repository's own folder. If you loaded that, remove the
   extension and load `src` instead. The ID stays the same, so your settings are kept.
5. On the extension's card click **Details** and turn on **Allow User Scripts**. Chrome requires this
   for any extension that runs code you type in rather than code it shipped with; until it's on, the
   settings page shows a banner with a button that takes you there.
6. The settings page opens automatically on first install. You can reopen it any time from the
   toolbar icon (pin it via the puzzle-piece menu) or from the extension's **Details → Extension options**.

After editing code, click the reload icon on the extension's card in `chrome://extensions`.

## Settings

Settings save as soon as you change them; text boxes save when you leave them. A value that isn't
valid (such as an invalid URL pattern) isn't saved, and the hint under it says why.

| Setting           | Meaning                                                                  |
|-------------------|--------------------------------------------------------------------------|
| Executing enabled | Master switch: while it's off, no job runs on its schedule. **Run for 1 hour** on a tab's overlay still works. |
| Jobs              | The jobs, in order. See below. **Add job** adds one (weekdays 08:00–17:00, with no code yet). |
| Tab title         | Turn the tab-title ⏱ on or off (on by default). See below. |
| Overlay           | **Hide the overlay**, the overlay's icons (their order, and which show), its position and its size. See below. |
| Back up and restore | **Export settings** saves every setting and every job, including its code, to a JSON file; **Import settings…** loads one. Importing replaces your jobs with the file's, and the other settings in the file; settings not in it are kept. Unknown or invalid ones are skipped and listed. The overlay's position and size, and a sleep or run in progress, aren't included. An export from 1.10 or earlier becomes one job. |

### Jobs

Each job is a card on the settings page. Click its name to open or close it; the header also has
its on/off switch, arrows to move it up or down, and a line saying what it's doing now (executing,
waiting or off) and when it runs.

| Field             | Meaning                                                                  |
|-------------------|--------------------------------------------------------------------------|
| Name              | Shown on the settings page and in the overlay. Empty means "Job 1", "Job 2" and so on, by its place in the list. |
| URL pattern       | Required. A regular expression tested (case-insensitive) against each open tab's full URL. The job only runs in tabs that match. |
| When to execute   | First, **Run on one computer only** (see below). Then **Run every _n_ minutes**: how often the job runs, in whole minutes from 1 (every minute, the default) to 1440 (once a day). Then one of two radio buttons: **Run continuously** (all day, every day), or **Every _n_ minutes inside any of these times**, followed by any number of day/time blocks: the days of the week (Mo–Su), and a start and stop time in local time (24h). With no blocks, the job only runs while **Run for 1 hour** is on. While it runs continuously, the blocks are greyed out and ignored, and kept for switching back. Either way, the job only runs while it's on. |
| Code to execute   | The JavaScript run in each of the job's tabs each time the job runs. See below. The first job starts with the keydown snippet. |
| On/off switch     | Turns this job's schedule on or off. The overlay's **Turn this job on/off** buttons use the same switch. |

Below the code, the card shows the job's state and the result of its last execution, with:

- **Run now**: runs the job in its tabs straight away, whatever its times, switches and interval, so a
  change can be tried without waiting. (The overlay has a **Run now** button too.)
- **History**: the job's last 10 executions, newest first, each with every tab's result (✓ or ✗, the
  tab's title and what the code returned or threw). Runs started with **Run now** are marked. Skipped
  minutes (no matching tab, no code) aren't listed. **Clear history** empties it. The history is kept
  per browser and isn't synced or exported.

 **Duplicate job**
adds a copy just below it, named "… (copy)", with the same pattern, times, code and switch; since the
copy comes second, it won't run in the same tabs until you change its pattern or move it up.
**Delete job** removes a job (after asking).

Time rules for a block:

- `09:00` → `17:00`: executes 09:00 through 16:59 on the chosen days.
- `22:00` → `06:00`: **crosses midnight**, executes 22:00 through 05:59 the next morning. The days are
  the days it starts on, so Friday 22:00 → 06:00 runs into Saturday morning.
- Start equal to stop: executes all day on the chosen days.

URL pattern examples:

- `teams\.cloud\.microsoft`: any page on that domain.
- `^https://teams\.cloud\.microsoft`: only that path, and only when the host really is that domain
  (the `^` anchor stops it matching the text elsewhere in another site's URL).

If no open tab matches, that minute is skipped for the job. The settings page shows how many open tabs
match as you type, and refuses to save an invalid pattern.

**When several jobs match a tab.** A tab belongs to the **first** job, in the settings page's order,
whose pattern matches it: only that job's code runs there, and the tab's overlay shows that job.
This holds whether or not the first job is on. To have another job take the tab, move it higher or
make the patterns not overlap. Both places tell you when this happens:

- The tab's overlay has a small **yellow dot**, and the state icon's tooltip names the other jobs that match.
- On the settings page, a job whose open tabs also match another job has a yellow dot by its name and a
  note under its URL pattern: which job takes those tabs, or which later jobs miss out. A job with
  exactly the same pattern as an earlier one is flagged too, open tabs or not.

**Run on one computer only.** If you're signed in to the same Chrome profile on several computers,
every job normally runs on each of them that has its tabs open. Tick **Run on one computer only** on a
job to have just one of them run it; it doesn't matter which. Give each computer a name under
**This computer's name** at the top of the Jobs card, so the others can show which one has the job.

- The first computer with one of the job's tabs open takes the job. It waits about a minute before
  running, in case another computer took it at the same moment, then runs it as usual.
- It keeps the job while it has one of the job's tabs open. When it closes the last one (or Chrome, or
  goes to sleep), another computer with a tab open takes over within a few minutes, and the job's
  interval carries on from its last run.
- On the other computers, the job's card says which computer runs it, and their overlays show a
  hollow blue ring with ↗ when the job would otherwise be executing there.
- **Run now** still runs the job on the computer where you click it.

This works through Chrome sync, which has no locks and can be slow, so it means "usually one":
at a handoff, two computers may both run the job for a minute or two, and when the computer that has
it goes to sleep, nobody runs it until its claim expires (about 3 minutes). Two computers that can't
reach sync (for example, one offline) may both run it.

**Upgrading from 1.10 or earlier.** The single URL pattern, code and start/stop time become one job
("Job 1") that runs every day, as before. If you use the extension on several computers, update it on
all of them: an older copy doesn't know about jobs.

## Indicators

Tabs that belong to a job (see "When several jobs match a tab" above) can show two indicators. Both
are on by default and sync like the other settings: the ⏱ has its own switch under **Tab title** on the
settings page, and the overlay has **Hide the overlay** at the top of the **Overlay** card (as in Google
Calendar Enhancements). Hiding the overlay doesn't stop any job.

**Tab title.** While the tab's job is executing (on and inside its times, or turned on for 1 hour), the tab title starts with ⏱.
It's re-added if the page changes its own title (for example unread counts), and removed when
executing stops.

**Overlay.** A small faded badge in the bottom-right corner of every matching tab. It's always there
(when turned on) and its look tells you the state of the tab's job:

| Look                                   | State     | Meaning                                         |
|----------------------------------------|-----------|-------------------------------------------------|
| Solid blue ⏱ (red if the last run failed) | Executing | On and inside its times, or turned on for 1 hour. |
| Hollow white ring with ⏸               | Waiting   | On, but outside its times.                      |
| Dark, dashed ring with ⊘               | Disabled  | The job or "Executing enabled" is off, or the job is turned off for 1 hour. |

Small dots on the badge flag problems: **red** (top left) while "Allow User Scripts" is off, so no
code can run; **yellow** (bottom left) when several jobs match the page and only the first is used.
The state icon's tooltip explains each.

Hover it and it slides open into a row of icon buttons, with the state icon staying on the right.
Each button shows its name in a tooltip as soon as you hover it.
Hover the state icon for the details: the job's name and times, when it next starts or stops, and
while executing, the time and result of the last execution in that tab. The buttons act on the tab's
job; left to right by default:

| Button                  | What it does                                                                 |
|-------------------------|------------------------------------------------------------------------------|
| ⚙ Extension options     | Opens the settings page.                                                     |
| ⚓ Anchor               | Lets you pick an element of the page for the overlay to stick to (see "Anchoring the overlay" below). |
| 📌 Pin                  | Pins the overlay open where it is, with its icons always showing. Click it again to let it close. |
| ⤓ Sleep until the end of the day | Stops the job until midnight (local time), even inside its times. |
| ☾ Sleep for 1 hour      | Stops the job for the next hour, even inside its times.                      |
| ▷ Run for 1 hour        | Executes the job for the next hour, as often as it's set to, even outside its times or while it (or "Executing enabled") is off. Runs once immediately. |
| ⚡ Run now              | Runs the job once, right away, whatever its times, switches and interval. |
| ↺ Back to schedule      | Cancels a running 1-hour override early. Dimmed when no override is running. |
| 🕒 Turn this job on     | Turns the job's switch on and cancels its override.                          |
| ⊘ Turn this job off     | Turns the job's switch off and cancels its override.                         |

The button for what's in effect right now (a running override, or else the job's switch) is
highlighted. While an override (1 hour, or until the end of the day) is running, the badge has a
small amber dot and the state icon's tooltip says when it ends. When it ends, it goes back to the
normal schedule on its own.
Overrides are per job, and sync like the settings, so they apply in every signed-in Chrome. To cancel one early, use
**Back to schedule** in the overlay.

**Anchoring the overlay.** A job's overlay can stick to an element of its pages, such as a toolbar,
so it stays in the same place on the page whatever the window's size. Click the ⚓ icon on the overlay,
then click the element (Esc cancels; Delete removes an anchor already set). Or, on the job's card under
**Overlay position**, type a CSS selector and choose where the overlay goes: to the element's left or
right, above or below it (centred along that side), over its middle, or inside one of its corners. The card says whether the element is found in
the job's open tabs. The anchor is part of the job, so it syncs. The overlay follows the element as
the page scrolls and changes, and while it's anchored it can't be dragged.

The picker makes a selector from the element's id, or an attribute that names it (`data-testid`,
`aria-label` and the like), or failing those a path such as `main > div:nth-of-type(2)`. Ids and
values that look machine-made are skipped, since they tend to change; even so, a site that reshuffles
its page can break a selector. Where the element isn't found, the overlay goes where it was dragged
to, or the bottom-right corner, and comes back to the element if it appears later.

**Arranging the overlay.** These work like the overlay in Google Calendar Enhancements:

- **Move it**: drag the badge anywhere in the window (a press that moves less than a few pixels is
  still a click). It stays inside the window, and tooltips open on the side with room. The spot is
  kept as a share of the window's width and height, so it moves in proportion when the window or
  screen changes size. (Spots saved in pixels by older versions are converted the first time.)
- **Pin it**: the pin icon keeps it open where it is, with its icons showing without hovering. It
  can still be dragged; click the pin again to let it close.
- **Resize it**: Ctrl+scroll (⌘+scroll on a Mac) or a trackpad pinch over the badge, in steps of
  10% from 70% to 200%, instead of zooming the page. A note shows the new size.
- **Reorder or hide icons**: under **Overlay** on the settings page, drag the icons (or use the
  arrows) to change their order, and switch off any you don't want. The gear always shows, and the
  state icon always stays at the right-hand end. Switching off the pin also unpins the overlay.

The order and the switches sync like the other settings. The position, pin and size are kept per
computer (screens differ) and shared by every matching tab on it. **Overlay** on the settings page
also has **Reset position** and a **Size** stepper.

The overlay sits in its own shadow DOM so it doesn't pick up or affect the page's styles.

Indicators update when settings change, when a page loads, and once a minute (so they switch as the
job's times start and end). They're removed when a tab stops matching every job's pattern. They don't need
"Allow User Scripts".

## Syncing settings across browsers

Settings are stored in `chrome.storage.sync`, so every Chrome where you're signed in to the same
Google account shares them. A change saved on one machine shows up on the others within a few
seconds to a minute, and an open settings page refreshes itself when it arrives. The last-execution status
is kept per browser and isn't synced.

For this to work:

- Sign in to Chrome and turn on sync (Settings → **You and Google**), with **Extensions** included in
  what's synced (or "Sync everything").
- Load the extension on each machine. The `key` in `manifest.json` gives it the same extension ID
  (`lljoikaibpmdnlhgjfegegbkogjbipon`) wherever it's loaded from, which is what lets the copies share
  storage. Don't remove it: without it, an unpacked extension's ID depends on its folder path and each
  machine would keep separate settings.

## The code to execute

Type the code in the job's **Code to execute** box on the settings page; it's saved when you click outside the box.
The box has line numbers, highlights the code (keywords, strings, numbers, regular expressions and
comments), and checks it as you type: a syntax error shows in red under the box, with its line and
column, its line number turns red, and the spot is underlined, so a typo shows before the next run rather than as a red **Last execution**.
A misspelt name (`ture` for `true`) isn't a syntax error, so the box also looks for names the code
uses but never defines and that aren't browser globals: they're underlined in amber and listed under
the box. That's a warning, not an error, since the page may define the name itself (`jQuery`, its own
functions); if it doesn't, the code fails with "… is not defined" when it gets there. (Code with a
syntax error is still saved, so you don't lose it; it fails when it runs.) Tab indents by two spaces,
and Enter keeps the current line's indent. It syncs with
the other settings, so it's the same in every Chrome you're signed in to.

The code runs inside each of the job's pages, the same as if you pasted it into that page's DevTools
console:

- `document`, `window` and the page's own JavaScript globals are available.
- It runs inside an `async` function, so you can use `await`.
- Whatever you `return` is shown as the job's **Last execution** on the settings page (objects are shown as JSON).
- If it throws, the error message is shown as the job's **Last execution** in red, and the full error is logged to the
  page's DevTools console.
- `console.log` output appears in the **page's** DevTools console. The extension's own log lines
  appear in its service worker console (`chrome://extensions` → **service worker**).
- Each job is stored as one Chrome sync item, which can be at most 8 KB, so a job's code can be up
  to a little under that (less if it has many quotes or line breaks, which take extra room). Chrome
  sync holds about 100 KB in all, so about a dozen jobs with long code, or many more with short code.

Example:

```js
const unread = document.querySelectorAll('.unread').length;
return `${unread} unread`;
```

Behind the scenes, `execute()` in `src/scripts/background.js` wraps the code and injects it with
`chrome.userScripts.execute()` into the page's main world. Pages' Content Security Policy doesn't block
it, unlike `eval`, which Manifest V3 doesn't allow in extensions.

## How it works

- `chrome.alarms` fires once a minute (aligned to the top of the minute). This is the minimum period
  Chrome allows and it survives the service worker being suspended.
- On each tick the service worker loads the settings and, for each job that `jobState()` says is
  executing now (its switch, its day/time blocks and any override) and that `isDue()` says is due by its
  interval, runs its code with `execute()` in every open tab whose first match in `matchingJobs()` is
  that job.
- **Intervals** count from the job's last run in this browser (kept in `chrome.storage.local`). A job
  every 15 minutes runs as soon as its time starts, then 15 minutes after each run. A minute skipped
  because no tab matches doesn't count, so the job runs as soon as a matching tab is open. Each Chrome
  keeps its own count, so two computers running the same job don't take turns.
- Each job is its own `chrome.storage.sync` item (`job:<id>`), with `jobOrder` listing them in order
  and `overrides` holding each job's 1-hour or end-of-day override. A job that runs on one computer
  only also has a lease, `lease:<id>`: which computer has it, until when, and when it last ran. The
  rules for claiming, keeping and letting go of it are in `src/scripts/lease.js`. Each computer's own
  id and name are in `chrome.storage.local`.
- The extension asks for access to all sites (`<all_urls>`) because the pattern is a regex and can
  match any site. It only runs code in tabs your pattern matches.
- Chrome must be running for anything to execute. If the computer is asleep, missed ticks are skipped.

## Project layout

```
.
├── src/                  The extension itself: this folder is what Chrome loads and what gets zipped
│   ├── manifest.json
│   ├── images/           Icons
│   ├── scripts/          ES modules
│   │   ├── background.js     Service worker: the alarm and execute()
│   │   ├── schedule.js       Pure day/time block helpers (tested)
│   │   ├── match.js          URL-pattern matching, and which jobs match a tab (tested)
│   │   ├── indicator.js      Tab-title prefix and corner overlay injected into matching tabs
│   │   ├── lease.js          Which computer runs a one-computer-only job (tested)
│   │   ├── anchor-picker.js  Picking the element the overlay sticks to (injected into the tab when needed)
│   │   └── settings.js       Defaults, jobs and their storage, overlay order and size helpers, export/import (tested)
│   ├── vendor/acorn/     acorn, a JavaScript parser (MIT), for the code box: copied from node_modules by `npm run vendor`
│   └── options/          The settings and status page (also the toolbar pop-up)
│       ├── options.html
│       ├── options.js
│       ├── code-editor.js    The code box: syntax highlighting and checking, with acorn (tested)
│       ├── tailwind.css  Tailwind source for the options page
│       └── options.css   Built from tailwind.css (committed, so src/ works without a build)
├── ext/
│   ├── package.json      Marks ext/scripts/ as CommonJS (the rest of the repo is ES modules)
│   └── scripts/
│       ├── package.js    Builds the store ZIP (no zip command needed)
│       └── deploy.js     Uploads the ZIP to the Chrome Web Store
├── test/                 Unit tests (Node's built-in test runner)
├── store-assets/         The store listing
│   ├── copy/             description.txt: the listing's description
│   └── images/           Screenshots and promotional images
├── package/              Built ZIPs (ignored by git)
├── eslint.config.mjs     ESLint settings
├── CLAUDE.md             Notes for Claude Code
├── CHANGELOG.md
├── README.md
└── TODO.md
```

## Development

You need Node.js 20 or later.

```
npm install
```

### Lint and test

```
npm run lint
npm test
```

[ESLint](https://eslint.org/) checks `src/`, `ext/scripts/` and `test/` with the settings in `eslint.config.mjs`. The tests cover the day/time blocks, URL matching and which job a tab belongs to, the settings (jobs and their storage and migration, overlay order and size, export and import), the package and deploy scripts, and checks on the extension as a whole: matching versions, and that every file the manifest, the modules and the options page refer to exists.

## The vendored parser

The code box uses [acorn](https://github.com/acornjs/acorn) to highlight and check the code. Chrome
extensions can't load code from a CDN, and Manifest V3 doesn't allow `eval` or `new Function`, so the
code can't be test-compiled any other way. acorn is a dev dependency, and its ES module build is copied
into `src/vendor/acorn/` (with its licence) and committed, so `src/` works without a build step. To
update it:

```
npm install --save-dev acorn@latest
npm run vendor
```

A test checks that the copy in `src/vendor/` matches the installed version.

## Styling the settings page

The settings page uses [Tailwind CSS](https://tailwindcss.com/) classes, styled to match the
Google Calendar Enhancements options page. Chrome extensions can't load
Tailwind from a CDN, so `src/options/options.css` is compiled from `src/options/tailwind.css` and
committed, which keeps the extension loadable unpacked without a build step. After changing classes
in `src/options/options.html` or `src/options/options.js`, or the components (switch, field) in `src/options/tailwind.css`, rebuild it:

```
npm install
npm run build:css   # or: npm run watch:css while editing
```

## Packaging

```sh
npm run package
```

This runs the linter, rebuilds the CSS and writes `package/scheduled-executor-<version>.zip`. To see what would go in it without writing anything, run `node ext/scripts/package.js --list`.

The script writes the ZIP itself in plain Node, so it needs no `zip` command. The output is reproducible: the same source always gives a byte-for-byte identical ZIP.

Before writing, it checks that:

- the versions in `package.json` and `src/manifest.json` match, and are in a format Chrome accepts
- every file the manifest refers to will be in the package

The ZIP leaves out:

- the manifest's `key`, because the Chrome Web Store rejects uploads that include one
- the Tailwind source (`options/tailwind.css`)
- hidden files such as `.DS_Store`

## Deploying to the Chrome Web Store

The extension isn't in the Chrome Web Store yet. The API can only update an existing item, so the very first version has to be uploaded in the Developer Dashboard; see [TODO.md](TODO.md). The listing's description is in `store-assets/copy/description.txt`, and its screenshots and promotional tile in `store-assets/images/`. The store will want a justification for the `userScripts` permission and `<all_urls>` access: the extension runs code you write, in pages you choose.

`npm run deploy` packages the extension first (it runs `npm run package`, so the upload always matches the current source), then uploads the ZIP, using the [Chrome Web Store API (V2)](https://developer.chrome.com/docs/webstore/using-api).

```sh
npm run deploy                          # upload as a draft
npm run deploy -- --publish             # upload, then submit for review (published once approved)
npm run deploy -- --publish --staged    # submit for review, but publish it yourself once approved
npm run deploy -- --dry-run             # package, and check the ZIP and settings without contacting the store
```

### One-time setup

1. In the [Google Cloud console](https://console.cloud.google.com/), create a project (or use an existing one) and enable the **Chrome Web Store API**.
2. Set up the **OAuth consent screen**, and add yourself as a test user.
3. Create an **OAuth client ID** of type *Web application*, with `https://developers.google.com/oauthplayground` as an authorized redirect URI. Note the client ID and secret.
4. Get a refresh token:
   1. Open the [OAuth 2.0 Playground](https://developers.google.com/oauthplayground).
   2. In its settings (the gear icon), choose **Use your own OAuth credentials** and enter the client ID and secret.
   3. Authorize the scope `https://www.googleapis.com/auth/chromewebstore`, signed in as the account that owns the extension.
   4. Exchange the authorization code for tokens, and copy the refresh token.
5. Find your **publisher ID** in the Chrome Web Store Developer Dashboard's account settings.
6. Create a `.env` file at the top of the repo. Git ignores it; never commit it.

   ```sh
   CWS_CLIENT_ID=...
   CWS_CLIENT_SECRET=...
   CWS_REFRESH_TOKEN=...
   CWS_PUBLISHER_ID=...
   # Optional: by default the item ID is worked out from the manifest's "key"
   # CWS_EXTENSION_ID=...
   ```

   Variables set in the environment take precedence over `.env`, so CI can use secrets instead.

## Releasing

The project uses gitflow: `main` holds released versions, `develop` holds ongoing work, and features go on `feature/*` branches. Tags are plain version numbers (`1.10.0`).

1. Bump the version in `src/manifest.json`, `package.json` and `package-lock.json`. `npm test` checks they match.
2. In `CHANGELOG.md`, turn `## [Unreleased]` into `## [X.Y.Z] - YYYY-MM-DD`.
3. Commit, merge into `main`, and tag with `git tag -a X.Y.Z -m "Release X.Y.Z"`.
4. Once the extension is in the store, run `npm run deploy -- --publish` (it packages first).
