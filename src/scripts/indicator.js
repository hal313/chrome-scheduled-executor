// Page indicators: a prefix on the tab title and a small badge in the page's
// bottom-right corner, shown on tabs that belong to a job (the first job whose
// URL pattern matches the tab). The badge's buttons act on that job.
// The badge slides open on hover into a row of icon buttons: extension options
// on the left, then sleep until the end of the day, sleep for 1 hour, run for
// 1 hour, back to schedule, and enable /
// disable the normal schedule, with the state icon staying on the right.
// The icons' order, and which show, are set on the options page.
//
// Like the Google Calendar Enhancements overlay, the badge can be dragged
// anywhere in the window, pinned open (its icons showing without hovering),
// and resized (Ctrl/⌘+scroll or a pinch over it, or Size on the options page).
// Its position, pin and size are kept per computer in chrome.storage.local and
// shared by every matching tab.
//
// setIndicator() is injected into tabs with chrome.scripting.executeScript, so
// it must be self-contained (no imports or outer variables). It runs in the
// extension's isolated world, which keeps its state between calls and is
// invisible to the page's own JavaScript.

export const TITLE_PREFIX = '⏱ '; // "⏱ "

/**
 * @param {{
 *   prefix: string,
 *   title: boolean,                                   // show the title prefix
 *   overlay: null | 'executing' | 'waiting' | 'disabled' | 'elsewhere', // overlay look, or null for none
 *                                                     // ('elsewhere': due now, but another computer runs it)
 *   jobId: string | null,                             // the job the tab belongs to
 *   overridden: boolean,                              // a 1-hour override is running
 *   overrideMode: null | 'on' | 'off',                // which override is running
 *   overrideAction: null | 'on' | 'off' | 'sleep-day', // the overlay button that started it
 *   enabled: boolean,                                 // the job's on/off switch
 *   label: string,                                    // state icon tooltip
 *   lastRun?: { ok: boolean, summary: string, at: number },
 *   order: string[],                                  // the icons' data-action names, left to right
 *   hiddenIcons: string[],                            // icons switched off on the options page
 *   needsUserScripts?: boolean,                       // "Allow User Scripts" is off
 *   alsoMatching?: string[],                          // later jobs that match the tab too (not used here)
 *   anchor?: { selector: string, placement: string } | null, // the page element to stick to
 * }} state
 */
export function setIndicator(state) {
  const HOST_ID = 'scheduled-executor-indicator';
  const prefix = state.prefix;
  const ctx = (globalThis.__scheduledExecutor ??= { observer: null, host: null, ui: null });
  // The buttons act on the job the tab belongs to now.
  ctx.jobId = state.jobId;

  // ---- Tab title -----------------------------------------------------------
  if (ctx.observer) {
    ctx.observer.disconnect();
    ctx.observer = null;
  }

  if (state.title) {
    const apply = () => {
      if (!document.title.startsWith(prefix)) document.title = prefix + document.title;
    };
    apply();
    // Apps like Teams rewrite the title constantly (unread counts etc.), so
    // re-apply the prefix whenever the <title> element changes.
    ctx.observer = new MutationObserver(apply);
    ctx.observer.observe(document.head || document.documentElement, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  } else if (document.title.startsWith(prefix)) {
    document.title = document.title.slice(prefix.length);
  }

  // ---- Overlay -------------------------------------------------------------
  let host = document.getElementById(HOST_ID);
  // An overlay left behind by an earlier copy of the extension (e.g. after a
  // reload) has dead buttons; replace it with one wired to this context.
  if (host && ctx.host !== host) {
    host.remove();
    host = null;
  }
  if (!state.overlay) {
    if (host) host.remove();
    ctx.ui?.destroy();
    ctx.ui = null;
    ctx.host = null;
    return;
  }

  if (!host) {
    host = document.createElement('div');
    host.id = HOST_ID;
    // Shadow DOM keeps the page's CSS out and ours in.
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host { all: initial; }
        .wrap {
          position: fixed; right: 10px; bottom: 10px; z-index: 2147483647;
          font: 12px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
        }

        /* Anchored to a page element: the host element is positioned (CSS anchor
           positioning doesn't reach into a shadow root), and the overlay sits in it. */
        .wrap.anchored { position: relative; right: auto; bottom: auto; left: auto; top: auto; }

        /* The badge: a small dot that slides open on hover into a row of icon buttons. */
        .badge {
          position: relative; display: flex; align-items: center; justify-content: flex-end; gap: 6px;
          height: 22px; max-width: 22px; padding: 0 4px; box-sizing: border-box;
          white-space: nowrap; cursor: default;
          font: 12px/20px system-ui, -apple-system, "Segoe UI", sans-serif;
          border: 1px solid transparent; border-radius: 11px;
          box-shadow: 0 1px 3px rgba(0, 0, 0, .25);
          transition: opacity .15s, max-width .2s;
        }
        .clip { display: flex; align-items: center; overflow: hidden; min-width: 0; }
        .wrap:hover .badge, .wrap:focus-within .badge, .wrap.pinned .badge { opacity: 1; max-width: 480px; padding-left: 2px; }
        /* Pinned: always open, wherever it is. */
        .wrap.pinned .ops { display: flex; }
        .clip { cursor: grab; }
        .wrap.dragging, .wrap.dragging * { cursor: grabbing !important; }
        .wrap.dragging .op::after { display: none; }
        .icon { flex: none; width: 12px; text-align: center; }
        .ops { display: none; align-items: center; gap: 2px; margin-right: 2px; }
        .wrap:hover .ops, .wrap:focus-within .ops { display: flex; }
        .op {
          flex: none; display: flex; align-items: center; justify-content: center;
          width: 20px; height: 16px; padding: 0; cursor: pointer;
          color: inherit; background: transparent; border: 0; border-radius: 8px;
        }
        .op:hover { background: rgba(255, 255, 255, .3); }
        .op[aria-pressed="true"] { background: rgba(255, 255, 255, .4); }
        .op:focus-visible { outline: 2px solid currentColor; outline-offset: -1px; }
        .op svg { width: 12px; height: 12px; display: block; }
        .op[aria-disabled="true"] { opacity: .4; cursor: default; }
        .op[aria-disabled="true"]:hover { background: transparent; }
        /* Tooltips: shown as soon as the pointer (or keyboard focus) is on a button.
           Right-aligned to the button so they don't run off the edge of the page. */
        .op { position: relative; }
        .op::after {
          content: attr(data-tip); position: absolute; right: -4px; bottom: calc(100% + 8px);
          padding: 3px 7px; border-radius: 5px; white-space: nowrap; pointer-events: none;
          font: 12px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
          color: #fff; background: #1f2328; box-shadow: 0 2px 6px rgba(0, 0, 0, .2);
          opacity: 0; transition: opacity .1s;
        }
        .op:hover::after, .op:focus-visible::after { opacity: 1; }
        /* Near the top of the window (or pinned there), tooltips go below the
           badge; near the left edge, they line up with the button's left side. */
        .wrap.below .op::after { bottom: auto; top: calc(100% + 8px); }
        .wrap.flip-x .op::after { right: auto; left: -4px; }
        .op[hidden] { display: none; }
        /* The pin, while pinned: underlined as well as pressed. */
        .op.on { box-shadow: inset 0 -2px 0 currentColor; }
        /* A short notice beside the badge, e.g. the new size after Ctrl+scroll. */
        .note {
          position: absolute; right: 0; bottom: calc(100% + 8px); padding: 3px 7px; border-radius: 5px;
          white-space: nowrap; pointer-events: none; color: #fff; background: #1f2328;
          box-shadow: 0 2px 6px rgba(0, 0, 0, .2); opacity: 0; transition: opacity .15s;
        }
        .note.show { opacity: 1; }
        .wrap.below .note { bottom: auto; top: calc(100% + 8px); }
        .wrap.flip-x .note { right: auto; left: 0; }
        .waiting .op:hover { background: rgba(0, 0, 0, .08); }
        .waiting .op[aria-pressed="true"] { background: rgba(0, 0, 0, .14); }

        /* Executing: solid blue clock. */
        .executing { color: #fff; background: rgba(9, 105, 218, .9); opacity: .5; }
        .executing.err { background: rgba(207, 34, 46, .9); }
        /* Waiting (outside the time window): hollow grey ring with a pause sign. */
        .waiting { color: #57606a; background: rgba(255, 255, 255, .85); border-color: #8c959f; box-shadow: none; opacity: .5; }
        /* Disabled: dashed dark ring with a "no" sign. */
        .disabled { color: #fff; background: rgba(66, 74, 83, .85); border: 1px dashed #d0d7de; opacity: .45; }
        /* Elsewhere (runs on one computer only, and another has it): hollow blue ring with an arrow. */
        .elsewhere { color: #0969da; background: rgba(255, 255, 255, .85); border-color: #0969da; box-shadow: none; opacity: .5; }
        .elsewhere .op:hover { background: rgba(0, 0, 0, .08); }
        .elsewhere .op[aria-pressed="true"] { background: rgba(0, 0, 0, .14); }
        /* A 1-hour override is running: small amber dot on the badge. */
        .overridden::after {
          content: ''; position: absolute; top: -2px; right: -2px; width: 7px; height: 7px;
          border-radius: 50%; background: #d4a72c; border: 1px solid #fff;
        }
        /* "Allow User Scripts" is off, so the code can't run: red dot on the badge. */
        .needs-scripts::before {
          content: ''; position: absolute; top: -2px; left: -2px; width: 7px; height: 7px;
          border-radius: 50%; background: #cf222e; border: 1px solid #fff;
        }
        /* Several jobs match the page, and only the first is used: yellow dot. */
        .multi-dot {
          display: none; position: absolute; bottom: -2px; left: -2px; width: 7px; height: 7px;
          border-radius: 50%; background: #eac54f; border: 1px solid #fff; pointer-events: none;
        }
        .multi .multi-dot { display: block; }
      </style>
      <div class="wrap">
        <div class="badge" role="status">
          <span class="ops">
            <button type="button" class="op" data-action="options" data-tip="Extension options" aria-label="Extension options">
              <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M8 0a8.2 8.2 0 0 1 .701.031C9.444.095 9.99.645 10.16 1.29l.288 1.107c.018.066.079.158.212.224.231.114.454.243.668.386.123.082.233.09.299.071l1.103-.303c.644-.176 1.392.021 1.82.63.27.385.506.792.704 1.218.315.675.111 1.422-.364 1.891l-.814.806c-.049.048-.098.147-.088.294.016.257.016.515 0 .772-.01.147.038.246.088.294l.814.806c.475.469.679 1.216.364 1.891a7.977 7.977 0 0 1-.704 1.217c-.428.61-1.176.807-1.82.63l-1.102-.302c-.067-.019-.177-.011-.3.071a5.909 5.909 0 0 1-.668.386c-.133.066-.194.158-.211.224l-.29 1.106c-.168.646-.715 1.196-1.458 1.26a8.006 8.006 0 0 1-1.402 0c-.743-.064-1.289-.614-1.458-1.26l-.289-1.106c-.018-.066-.079-.158-.212-.224a5.738 5.738 0 0 1-.668-.386c-.123-.082-.233-.09-.299-.071l-1.103.303c-.644.176-1.392-.021-1.82-.63a8.12 8.12 0 0 1-.704-1.218c-.315-.675-.111-1.422.363-1.891l.815-.806c.05-.048.098-.147.088-.294a6.214 6.214 0 0 1 0-.772c.01-.147-.038-.246-.088-.294l-.815-.806C.635 6.045.431 5.298.746 4.623a7.92 7.92 0 0 1 .704-1.217c.428-.61 1.176-.807 1.82-.63l1.102.302c.067.019.177.011.3-.071.214-.143.437-.272.668-.386.133-.066.194-.158.211-.224l.29-1.106C6.009.645 6.556.095 7.299.03 7.53.01 7.764 0 8 0Zm-.571 1.525c-.036.003-.108.036-.137.146l-.289 1.105c-.147.561-.549.967-.998 1.189-.173.086-.34.183-.5.29-.417.278-.97.423-1.529.27l-1.103-.303c-.109-.03-.175.016-.195.045-.22.312-.412.644-.573.99-.014.031-.021.11.059.19l.815.806c.411.406.562.957.53 1.456a4.709 4.709 0 0 0 0 .582c.032.499-.119 1.05-.53 1.456l-.815.806c-.081.08-.073.159-.059.19.162.346.353.677.573.989.02.03.085.076.195.046l1.102-.303c.56-.153 1.113-.008 1.53.27.161.107.328.204.501.29.447.222.85.629.997 1.189l.289 1.105c.029.109.101.143.137.146a6.6 6.6 0 0 0 1.142 0c.036-.003.108-.036.137-.146l.289-1.105c.147-.561.549-.967.998-1.189.173-.086.34-.183.5-.29.417-.278.97-.423 1.529-.27l1.103.303c.109.029.175-.016.195-.045.22-.313.411-.644.573-.99.014-.031.021-.11-.059-.19l-.815-.806c-.411-.406-.562-.957-.53-1.456a4.709 4.709 0 0 0 0-.582c-.032-.499.119-1.05.53-1.456l.815-.806c.081-.08.073-.159.059-.19a6.464 6.464 0 0 0-.573-.989c-.02-.03-.085-.076-.195-.046l-1.102.303c-.56.153-1.113.008-1.53-.27a4.44 4.44 0 0 0-.501-.29c-.447-.222-.85-.629-.997-1.189l-.289-1.105c-.029-.11-.101-.143-.137-.146a6.6 6.6 0 0 0-1.142 0ZM11 8a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM9.5 8a1.5 1.5 0 1 0-3.001.001A1.5 1.5 0 0 0 9.5 8Z"/></svg>
            </button>
            <button type="button" class="op" data-action="pin" data-tip="Pin the overlay open" aria-label="Pin the overlay open">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.75 1.75l4.5 4.5-1.75.5-2.75 2.75.5 3-1.25 1.25-6.75-6.75L3.5 5.75l3 .5 2.75-2.75Z"/><path d="M5.25 10.75 1.75 14.25"/></svg>
            </button>
            <button type="button" class="op" data-action="anchor" data-tip="Anchor to an element on the page" aria-label="Anchor to an element on the page">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="3.25" r="1.5"/><path d="M8 4.75v9.5M5 7.25h6M2.75 9.75a5.25 5.25 0 0 0 10.5 0"/></svg>
            </button>
            <button type="button" class="op" data-action="sleep-day" data-tip="Sleep until the end of the day" aria-label="Sleep until the end of the day" aria-pressed="false">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.75 12.75h12.5M4.25 12.75a3.75 3.75 0 0 1 7.5 0M8 1.75v4.5M6 4.25l2 2 2-2"/></svg>
            </button>
            <button type="button" class="op" data-action="off" data-tip="Sleep for 1 hour" aria-label="Sleep for 1 hour" aria-pressed="false">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13.75 9.75A6 6 0 0 1 6.25 2.25a6 6 0 1 0 7.5 7.5Z"/></svg>
            </button>
            <button type="button" class="op" data-action="on" data-tip="Run for 1 hour" aria-label="Run for 1 hour" aria-pressed="false">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 2.5v11L13 8Z"/></svg>
            </button>
            <button type="button" class="op" data-action="run-now" data-tip="Run now" aria-label="Run now">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.25 1.75 3.75 9h4l-1 5.25L12.25 7h-4Z"/></svg>
            </button>
            <button type="button" class="op" data-action="resume" data-tip="Back to schedule" aria-label="Back to schedule" aria-disabled="true">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.75 8A5.25 5.25 0 1 0 4.3 4.3M2.25 1.75v3.5h3.5"/></svg>
            </button>
            <button type="button" class="op" data-action="enable" data-tip="Turn this job on" aria-label="Turn this job on" aria-pressed="false">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6.25"/><path d="M8 4.5V8l2.5 1.5"/></svg>
            </button>
            <button type="button" class="op" data-action="disable" data-tip="Turn this job off" aria-label="Turn this job off" aria-pressed="false">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="8" r="6.25"/><path d="M3.6 3.6l8.8 8.8"/></svg>
            </button>
          </span>
          <span class="clip"><span class="icon"></span></span>
          <span class="multi-dot"></span>
        </div>
        <div class="note" role="status"></div>
      </div>`;

    root.querySelector('.ops').addEventListener('click', (e) => {
      const button = e.target.closest('button');
      const action = button?.dataset.action;
      if (!action || button.getAttribute('aria-disabled') === 'true') return;
      const jobId = ctx.jobId;
      if (action === 'pin') ctx.ui?.togglePin();
      else if (action === 'anchor') chrome.runtime.sendMessage({ type: 'pickAnchor', jobId });
      else if (action === 'resume') chrome.runtime.sendMessage({ type: 'setOverride', jobId, mode: null });
      else if (action === 'options') chrome.runtime.sendMessage({ type: 'openOptions' });
      else if (action === 'run-now') chrome.runtime.sendMessage({ type: 'runNow', jobId });
      else if (action === 'on' || action === 'off') chrome.runtime.sendMessage({ type: 'setOverride', jobId, mode: action });
      else if (action === 'sleep-day') chrome.runtime.sendMessage({ type: 'setOverride', jobId, mode: 'off', span: 'day' });
      else chrome.runtime.sendMessage({ type: 'setSchedule', jobId, enabled: action === 'enable' });
    });
    (document.body || document.documentElement).appendChild(host);
    ctx.ui?.destroy();
    ctx.host = host;
    ctx.ui = layout(root);
  }
  ctx.ui.update(state);

  const ICONS = { executing: '⏱', waiting: '⏸', disabled: '⊘', elsewhere: '↗' }; // ⏱ ⏸ ⊘ ↗
  const root = host.shadowRoot;
  const badge = root.querySelector('.badge');
  const last = state.lastRun;
  const failed = Boolean(state.overlay === 'executing' && last && !last.ok);
  let lastText = '';
  if (last && state.overlay === 'executing') {
    const time = new Date(last.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    lastText = `Last execution ${time}${last.ok ? '' : ' failed'}: ${last.summary}`;
  }

  badge.className = `badge ${state.overlay}`;
  badge.classList.toggle('err', failed);
  badge.classList.toggle('overridden', Boolean(state.overridden));
  badge.classList.toggle('needs-scripts', Boolean(state.needsUserScripts));
  const also = state.alsoMatching || [];
  badge.classList.toggle('multi', also.length > 0);
  badge.dataset.state = state.overlay;
  root.querySelector('.icon').textContent = ICONS[state.overlay];

  // Details (time window, last execution) are in the state icon's tooltip,
  // with how to move and resize the badge.
  const mod = /Mac/i.test(navigator.platform) ? '⌘' : 'Ctrl';
  const help = state.anchor && ctx.ui?.anchored()
    ? `Anchored to ${state.anchor.selector} (change it with the anchor icon or on the settings page). ${mod}+scroll (or pinch) to resize.`
    : `Drag to move. ${mod}+scroll (or pinch) to resize.`;
  const scripts = state.needsUserScripts
    ? 'Can\'t run: turn on "Allow User Scripts" for Scheduled Executor in chrome://extensions (Details).'
    : '';
  const multi = also.length
    ? `Several jobs match this page; only the first is used here. Also matching: ${also.map((n) => `"${n}"`).join(', ')}. Change the order or the URL patterns on the settings page.`
    : '';
  root.querySelector('.clip').title = [scripts, multi, state.label, lastText, help].filter(Boolean).join('\n');

  // Mark the button matching what's in effect: an override, or else the job's switch.
  const current = state.overrideAction ?? (state.enabled ? 'enable' : 'disable');
  for (const b of root.querySelectorAll('.op[aria-pressed]:not([data-action="pin"])')) {
    b.setAttribute('aria-pressed', String(b.dataset.action === current));
  }
  // "Back to schedule" only does something while an override is running.
  root.querySelector('[data-action="resume"]').setAttribute('aria-disabled', String(!state.overrideMode));

  // ---- Moving, anchoring, pinning and resizing -------------------------------
  // Where the overlay goes, first that works:
  // 1. Anchored to an element of the page (the job's `anchor`: a CSS selector
  //    and a placement such as its top-right corner), using CSS anchor
  //    positioning, so it follows the element as the page scrolls and changes.
  //    If the element isn't there (yet), it's looked for again as the page changes.
  // 2. Where it was dragged to: kept as shares of the window's width and height
  //    from its right and bottom edges, so it moves in proportion when the
  //    window changes size, clamped to the window.
  // 3. The bottom-right corner.
  // Ported from the Google Calendar Enhancements overlay: drag the badge (a
  // press that moves under 4px is a click; no dragging while anchored). The pin
  // keeps the badge open where it is; clicking it again lets it close. The size
  // is CSS zoom on the whole overlay. The dragged spot, pin and size are saved
  // per computer in chrome.storage.local, so every matching tab follows along;
  // the anchor is part of the job, so it syncs.
  // Returns { update(state), togglePin(), anchored(), destroy() }.
  function layout(root) {
    // Keep these in step with settings.js.
    const POSITION_KEY = 'overlayPosition';
    const PINNED_KEY = 'overlayPinned';
    const SCALE_KEY = 'overlayScale';
    const SCALE = { min: 70, max: 200, step: 10, normal: 100 };
    const EDGE = 4;      // closest the badge gets to the window's edges
    const TIP_ROOM = 260; // about how far a tooltip reaches left of its button

    const wrap = root.querySelector('.wrap');
    const badge = root.querySelector('.badge');
    const ops = root.querySelector('.ops');
    const pinButton = root.querySelector('[data-action="pin"]');
    const note = root.querySelector('.note');
    let spot = null;       // { rightPct, bottomPct } where it was dragged to, or null for the default corner
    let dragPos = null;    // { right, bottom } in pixels while being dragged
    let anchor = null;     // { selector, placement } from the job, or null
    let anchorEl = null;   // the element it's anchored to right now
    let anchorWatch = null;
    let anchorTimer = null;
    let pinned = false;
    let pinAllowed = true; // the pin's switch on the options page
    let zoom = 1;
    let drag = null;
    let justDragged = false;
    let wheelTotal = 0;
    let scaleSaveTimer = null;
    let noteTimer = null;

    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const toScale = (value) => {
      const n = Math.round(Number(value));
      if (!Number.isFinite(n) || value === null || value === undefined || value === '') return SCALE.normal;
      return clamp(n, SCALE.min, SCALE.max);
    };
    // chrome.* throws once the extension is reloaded or updated (this overlay
    // is then replaced by the new copy), so storage calls fail quietly.
    const store = (fn) => {
      try {
        fn(chrome.storage.local).catch(() => {});
      } catch { /* extension reloaded */ }
    };

    // About how wide the badge is when slid open, in CSS pixels.
    const openWidth = () => [...ops.children].filter((b) => !b.hidden).length * 22 + 30;

    // Sets the badge's distance from the right and bottom edges, in screen
    // pixels. Lengths set on the zoomed overlay are divided by the zoom;
    // checked against where it lands, in case this Chrome doesn't zoom offsets.
    function setOffsets(r, b) {
      wrap.style.left = wrap.style.top = 'auto';
      wrap.style.right = `${r / zoom}px`;
      wrap.style.bottom = `${b / zoom}px`;
      const rect = wrap.getBoundingClientRect();
      if (Math.abs(innerWidth - rect.right - r) > 1) wrap.style.right = `${r}px`;
      if (Math.abs(innerHeight - rect.bottom - b) > 1) wrap.style.bottom = `${b}px`;
    }

    // A saved spot as shares of the window. Older versions saved pixels from
    // the right and bottom edges: those are read against this window's size.
    function toSpot(saved) {
      if (!saved || typeof saved !== 'object') return null;
      if (Number.isFinite(saved.rightPct) && Number.isFinite(saved.bottomPct)) return { rightPct: saved.rightPct, bottomPct: saved.bottomPct };
      if (Number.isFinite(saved.right) && Number.isFinite(saved.bottom)) {
        return { rightPct: saved.right / innerWidth, bottomPct: saved.bottom / innerHeight };
      }
      return null;
    }

    // Points tooltips toward the side with room.
    function orient() {
      const rect = wrap.getBoundingClientRect();
      wrap.classList.toggle('below', rect.top < innerHeight / 2);
      wrap.classList.toggle('flip-x', rect.right < TIP_ROOM * zoom);
    }

    // Puts the badge where it belongs (see above). Returns the spot it ended
    // up at, in pixels from the right and bottom edges (null when anchored).
    function place() {
      if (anchorEl) {
        orient();
        return null;
      }
      const { right, bottom } = dragPos
        ?? (spot ? { right: spot.rightPct * innerWidth, bottom: spot.bottomPct * innerHeight } : { right: 10, bottom: 10 });
      const r = clamp(right, EDGE, Math.max(EDGE, innerWidth - openWidth() * zoom - EDGE));
      const b = clamp(bottom, EDGE, Math.max(EDGE, innerHeight - badge.getBoundingClientRect().height - EDGE));
      setOffsets(r, b);
      orient();
      return { right: r, bottom: b };
    }

    // ---- Anchoring ----
    // Insets for the host element, by placement; keep the names in step with ANCHOR_PLACEMENTS in settings.js.
    // Each overlay gets its own anchor name: one left behind by an earlier copy
    // (the extension reloaded, so it couldn't tidy up) mustn't be mistaken for ours.
    const ANCHOR_PREFIX = '--scheduled-executor-anchor';
    const ANCHOR_NAME = `${ANCHOR_PREFIX}-${Math.random().toString(36).slice(2, 10)}`;
    const GAP = '4px';
    const PLACEMENTS = {
      // Beside the element, centred along that side, or over its middle.
      left: { right: `calc(anchor(left) + ${GAP})`, 'align-self': 'anchor-center' },
      right: { left: `calc(anchor(right) + ${GAP})`, 'align-self': 'anchor-center' },
      above: { bottom: `calc(anchor(top) + ${GAP})`, 'justify-self': 'anchor-center' },
      below: { top: `calc(anchor(bottom) + ${GAP})`, 'justify-self': 'anchor-center' },
      center: { 'justify-self': 'anchor-center', 'align-self': 'anchor-center' },
      // Inside one of its corners.
      'inside-top-right': { top: `calc(anchor(top) + ${GAP})`, right: `calc(anchor(right) + ${GAP})` },
      'inside-top-left': { top: `calc(anchor(top) + ${GAP})`, left: `calc(anchor(left) + ${GAP})` },
      'inside-bottom-right': { bottom: `calc(anchor(bottom) + ${GAP})`, right: `calc(anchor(right) + ${GAP})` },
      'inside-bottom-left': { bottom: `calc(anchor(bottom) + ${GAP})`, left: `calc(anchor(left) + ${GAP})` },
    };
    const host = root.host;

    function findAnchor() {
      if (!anchor) return null;
      try {
        return document.querySelector(anchor.selector);
      } catch {
        return null; // not a valid selector
      }
    }

    function letGo() {
      if (anchorEl) {
        anchorEl.style.removeProperty('anchor-name');
        if (anchorEl.dataset.seAnchorWas) anchorEl.style.setProperty('anchor-name', anchorEl.dataset.seAnchorWas);
        delete anchorEl.dataset.seAnchorWas;
      }
      anchorEl = null;
      host.removeAttribute('style');
      wrap.classList.remove('anchored');
    }

    // Anchors to the element if it's there, or else lets go (and the badge
    // goes back to its dragged spot or the corner).
    function applyAnchor() {
      const el = findAnchor();
      if (el === anchorEl && el) return;
      letGo();
      // Names left on the page by an earlier copy of the overlay.
      for (const old of document.querySelectorAll(`[style*="${ANCHOR_PREFIX}"]`)) {
        if (old.style.getPropertyValue('anchor-name').startsWith(ANCHOR_PREFIX)) old.style.removeProperty('anchor-name');
      }
      if (el) {
        anchorEl = el;
        // CSS anchor positioning only uses an anchor that comes before the
        // positioned element in the page, and pages add elements after the
        // overlay all the time: move the overlay to the end, after it.
        if (host.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) {
          (document.body || document.documentElement).appendChild(host);
        }
        // Keep a page's own anchor name, to put back.
        const was = el.style.getPropertyValue('anchor-name');
        delete el.dataset.seAnchorWas;
        if (was) el.dataset.seAnchorWas = was;
        el.style.setProperty('anchor-name', ANCHOR_NAME);
        wrap.classList.add('anchored');
        for (const p of ['left', 'top', 'right', 'bottom']) wrap.style.removeProperty(p);
        host.style.cssText = 'position: fixed; z-index: 2147483647; margin: 0;';
        host.style.setProperty('position-anchor', ANCHOR_NAME);
        const insets = PLACEMENTS[anchor.placement] || PLACEMENTS['inside-top-right'];
        for (const [side, value] of Object.entries(insets)) host.style.setProperty(side, value);
      }
      place();
      requestAnimationFrame(orient);
    }

    // While anchored, look again when the page changes: the element may
    // appear later, or be replaced (single-page apps redraw all the time).
    function watchAnchor() {
      anchorWatch?.disconnect();
      anchorWatch = null;
      if (!anchor) return;
      anchorWatch = new MutationObserver(() => {
        if (anchorTimer) return;
        anchorTimer = setTimeout(() => {
          anchorTimer = null;
          if (!anchorEl || !anchorEl.isConnected || findAnchor() !== anchorEl) applyAnchor();
        }, 500);
      });
      anchorWatch.observe(document.documentElement, { childList: true, subtree: true });
    }

    function setAnchor(next) {
      const same = (next && anchor && next.selector === anchor.selector && next.placement === anchor.placement) || (!next && !anchor);
      if (same) return;
      anchor = next ? { selector: next.selector, placement: next.placement } : null;
      letGo();
      watchAnchor();
      applyAnchor();
    }

    function applyZoom(percent) {
      zoom = toScale(percent) / 100;
      wrap.style.zoom = String(zoom);
      place();
    }

    function showNote(text) {
      note.textContent = text;
      note.classList.add('show');
      clearTimeout(noteTimer);
      noteTimer = setTimeout(() => note.classList.remove('show'), 1500);
    }

    function applyPinned(on) {
      pinned = Boolean(on) && pinAllowed;
      wrap.classList.toggle('pinned', pinned);
      pinButton.classList.toggle('on', pinned);
      pinButton.setAttribute('aria-pressed', String(pinned));
      pinButton.setAttribute('aria-label', pinned ? 'Unpin the overlay' : 'Pin the overlay open');
      pinButton.dataset.tip = pinned ? 'Unpin: let the overlay close' : 'Pin the overlay open';
      place();
    }

    function togglePin() {
      applyPinned(!pinned);
      store((s) => (pinned ? s.set({ [PINNED_KEY]: true }) : s.remove(PINNED_KEY)));
    }

    // Icons' order and switches (from the options page), and the pin's switch:
    // turning it off also unpins the overlay, which would otherwise stay at
    // the top with no icon to put it back.
    function update(state) {
      const order = state.order || [];
      if (order.join() !== [...ops.children].map((b) => b.dataset.action).join()) {
        for (const id of order) {
          const b = ops.querySelector(`[data-action="${id}"]`);
          if (b) ops.append(b);
        }
      }
      const hidden = new Set(state.hiddenIcons || []);
      for (const b of ops.children) b.hidden = hidden.has(b.dataset.action);
      const allowed = !hidden.has('pin');
      if (allowed !== pinAllowed) {
        pinAllowed = allowed;
        if (!pinAllowed && pinned) {
          applyPinned(false);
          store((s) => s.remove(PINNED_KEY));
        }
      }
      setAnchor(state.anchor || null);
      place();
    }

    // Resizing from the page: Ctrl+scroll (⌘+scroll on a Mac) over the badge,
    // or a trackpad pinch (which Chrome reports as Ctrl+scroll), changes the
    // size in steps of 10% instead of zooming the page. Saved once you stop.
    badge.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      e.stopPropagation();
      // Trackpads send many small steps; wait until they add up to one notch.
      wheelTotal += e.deltaY;
      if (Math.abs(wheelTotal) < 40) return;
      const now = Math.round(zoom * 100);
      const next = toScale(now + (wheelTotal < 0 ? SCALE.step : -SCALE.step));
      wheelTotal = 0;
      if (next === now) return;
      applyZoom(next);
      showNote(`Overlay size: ${next}%`);
      clearTimeout(scaleSaveTimer);
      scaleSaveTimer = setTimeout(() => {
        store((s) => (next === SCALE.normal ? s.remove(SCALE_KEY) : s.set({ [SCALE_KEY]: next })));
      }, 400);
    }, { passive: false });

    badge.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || anchorEl) return; // no dragging while anchored
      const rect = wrap.getBoundingClientRect();
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, right: innerWidth - rect.right, bottom: innerHeight - rect.bottom, moved: false };
    });
    badge.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.moved) {
        if (Math.hypot(dx, dy) < 4) return;
        drag.moved = true;
        badge.setPointerCapture(e.pointerId);
        wrap.classList.add('dragging');
      }
      dragPos = { right: drag.right - dx, bottom: drag.bottom - dy };
      place();
    });
    function endDrag(e) {
      if (!drag || e.pointerId !== drag.id) return;
      const { moved } = drag;
      drag = null;
      wrap.classList.remove('dragging');
      if (!moved) return;
      // The click that ends a drag shouldn't press the button under it.
      justDragged = true;
      setTimeout(() => { justDragged = false; }, 0);
      const px = place();
      dragPos = null;
      if (!px) return;
      spot = { rightPct: px.right / innerWidth, bottomPct: px.bottom / innerHeight };
      store((s) => s.set({ [POSITION_KEY]: spot }));
    }
    badge.addEventListener('pointerup', endDrag);
    badge.addEventListener('pointercancel', endDrag);
    badge.addEventListener('click', (e) => {
      if (justDragged) {
        e.stopPropagation();
        e.preventDefault();
      }
    }, true);

    addEventListener('resize', place);

    // Changes from another tab, or the options page (Reset position, Size).
    const onStorage = (changes, area) => {
      if (area !== 'local') return;
      if (changes[POSITION_KEY]) {
        spot = toSpot(changes[POSITION_KEY].newValue);
        place();
      }
      if (changes[SCALE_KEY]) applyZoom(changes[SCALE_KEY].newValue);
      if (changes[PINNED_KEY]) applyPinned(changes[PINNED_KEY].newValue);
    };
    try {
      chrome.storage.onChanged.addListener(onStorage);
    } catch { /* extension reloaded */ }

    // Hidden until the saved spot and size are in, so it doesn't jump.
    wrap.style.visibility = 'hidden';
    const shown = () => { wrap.style.visibility = ''; };
    try {
      chrome.storage.local.get([POSITION_KEY, PINNED_KEY, SCALE_KEY]).then((got) => {
        spot = toSpot(got[POSITION_KEY]);
        // A spot saved in pixels (by an older version): keep it as shares of the window from now on.
        if (spot && !Number.isFinite(got[POSITION_KEY].rightPct)) store((s) => s.set({ [POSITION_KEY]: spot }));
        applyPinned(got[PINNED_KEY]);
        // Pinned before the pin was switched off: forget it.
        if (got[PINNED_KEY] && !pinAllowed) store((s) => s.remove(PINNED_KEY));
        applyZoom(got[SCALE_KEY]); // places the badge
      }).catch(() => {}).finally(shown);
    } catch {
      shown();
    }
    applyPinned(false);

    function destroy() {
      removeEventListener('resize', place);
      anchorWatch?.disconnect();
      clearTimeout(anchorTimer);
      letGo();
      clearTimeout(scaleSaveTimer);
      clearTimeout(noteTimer);
      try {
        chrome.storage.onChanged.removeListener(onStorage);
      } catch { /* extension reloaded */ }
    }

    return { update, togglePin, anchored: () => Boolean(anchorEl), destroy };
  }
}
