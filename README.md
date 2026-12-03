# Scheduled Executor (Chrome extension)

A Manifest V3 Chrome extension that runs JavaScript you enter **every minute** inside open tabs whose URL
matches a pattern you choose, but only between a **start time** and **stop time** you choose.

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
| Executing enabled | Master on/off switch.                                                    |
| Start / Stop      | Local-time window (24h). Executes at the start minute, stops at the stop minute. |
| URL pattern       | Required. A regular expression tested (case-insensitive) against each open tab's full URL. Execution only runs in tabs that match. |
| Indicators        | Turn the tab-title ⏱ and the page overlay on or off (both on by default). See below. |
| Overlay           | The overlay's icons (their order, and which show), its position and its size. See below. |
| Code to execute   | The JavaScript run in each matching tab every minute. See below. Starts as the keydown snippet. |
| Back up and restore | **Export settings** saves every setting, including the code, to a JSON file; **Import settings…** loads one. Importing replaces the settings in the file and keeps the rest; unknown or invalid ones are skipped and listed. The overlay's position and size, and a sleep or run in progress, aren't included. |

Window rules:

- `09:00` → `17:00`: executes 09:00 through 16:59.
- `22:00` → `06:00`: **crosses midnight**, executes 22:00 through 05:59 the next morning.
- Start equal to stop: executes all day.

URL pattern examples:

- `teams\.cloud\.microsoft`: any page on that domain.
- `^https://teams\.cloud\.microsoft`: only that path, and only when the host really is that domain
  (the `^` anchor stops it matching the text elsewhere in another site's URL).

If no open tab matches, that minute is skipped. The settings page shows how many open tabs match as
you type, and refuses to save an invalid pattern. Settings saved under the old `pollUrl` name are
moved to `url` automatically.

The result of the last execution is shown on the settings page.

## Indicators

Tabs whose URL matches the pattern can show two indicators. Each has its own checkbox under
**Indicators on matching tabs** on the settings page; both are on by default and sync like the other
settings.

**Tab title.** While executing (enabled and inside the time window, or turned on for 1 hour), the tab title starts with ⏱.
It's re-added if the page changes its own title (for example unread counts), and removed when
executing stops.

**Overlay.** A small faded badge in the bottom-right corner of every matching tab. It's always there
(when turned on) and its look tells you the state:

| Look                                   | State     | Meaning                                         |
|----------------------------------------|-----------|-------------------------------------------------|
| Solid blue ⏱ (red if the last run failed) | Executing | Enabled and inside the time window, or turned on for 1 hour. |
| Hollow white ring with ⏸               | Waiting   | Enabled, but outside the time window.           |
| Dark, dashed ring with ⊘               | Disabled  | "Executing enabled" is turned off, or turned off for 1 hour. |

Hover it and it slides open into a row of icon buttons, with the state icon staying on the right.
Each button shows its name in a tooltip as soon as you hover it.
Hover the state icon for the details: the time window, and while executing, the time and result of
the last execution in that tab. The buttons, left to right by default:

| Button                  | What it does                                                                 |
|-------------------------|------------------------------------------------------------------------------|
| ⚙ Extension options     | Opens the settings page.                                                     |
| 📌 Pin                  | Pins the overlay open where it is, with its icons always showing. Click it again to let it close. |
| ⤓ Sleep until the end of the day | Stops executing until midnight (local time), even inside the time window. |
| ☾ Sleep for 1 hour      | Stops executing for the next hour, even inside the time window.             |
| ▷ Run for 1 hour        | Executes every minute for the next hour, even outside the time window or when "Executing enabled" is off. Runs once immediately. |
| ↺ Back to schedule      | Cancels a running 1-hour override early. Dimmed when no override is running. |
| 🕒 Enable the normal schedule  | Turns "Executing enabled" on and cancels any 1-hour override.        |
| ⊘ Disable the normal schedule | Turns "Executing enabled" off and cancels any 1-hour override.       |

The button for what's in effect right now (a running override, or else the schedule switch) is
highlighted. While an override (1 hour, or until the end of the day) is running, the badge has a
small amber dot and the state icon's tooltip says when it ends. When it ends, it goes back to the
normal schedule on its own.
Overrides sync like the settings, so they apply in every signed-in Chrome. To cancel one early, use
**Back to schedule** in the overlay.

**Arranging the overlay.** These work like the overlay in Google Calendar Enhancements:

- **Move it**: drag the badge anywhere in the window (a press that moves less than a few pixels is
  still a click). It stays inside the window, and tooltips open on the side with room.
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
time window opens and closes). They're removed when a tab stops matching the pattern. They don't need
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

Type the code in the **Code to execute** box on the settings page; it's saved when you click outside the box. It syncs with
the other settings, so it's the same in every Chrome you're signed in to.

The code runs inside each matching page, the same as if you pasted it into that page's DevTools
console:

- `document`, `window` and the page's own JavaScript globals are available.
- It runs inside an `async` function, so you can use `await`.
- Whatever you `return` is shown as **Last execution** on the settings page (objects are shown as JSON).
- If it throws, the error message is shown as **Last execution** in red, and the full error is logged to the
  page's DevTools console.
- `console.log` output appears in the **page's** DevTools console. The extension's own log lines
  appear in its service worker console (`chrome://extensions` → **service worker**).
- The code can be up to about 8 KB, which is Chrome sync's limit for one setting.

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
- On each tick the service worker loads settings, checks `isWithinWindow()` against the current local
  time, finds open tabs where `urlMatches()` is true, and runs your code in each of them with `execute()`.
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
│   │   ├── schedule.js       Pure time-window helpers (tested)
│   │   ├── match.js          URL-pattern matching (tested)
│   │   ├── indicator.js      Tab-title prefix and corner overlay injected into matching tabs
│   │   └── settings.js       Defaults, overlay order and size helpers, export/import checks, storage helpers (tested)
│   └── options/          The settings and status page (also the toolbar pop-up)
│       ├── options.html
│       ├── options.js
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

[ESLint](https://eslint.org/) checks `src/`, `ext/scripts/` and `test/` with the settings in `eslint.config.mjs`. The tests cover the time window, URL matching, the settings (overlay order and size, export and import), the package and deploy scripts, and checks on the extension as a whole: matching versions, and that every file the manifest, the modules and the options page refer to exists.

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
