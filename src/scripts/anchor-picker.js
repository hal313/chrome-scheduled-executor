// The overlay's "Anchor to an element on the page": lets you point at an
// element and click it, then saves a CSS selector for it as the job's anchor
// (see the overlay's layout() in indicator.js for how the overlay sticks to it).
//
// A classic script, not a module: the service worker injects it into the tab
// with chrome.scripting.executeScript({ files }), in the extension's isolated
// world, when the anchor icon is clicked, then calls start(). Injecting it
// again is harmless. The tests load it into a page of their own.

(() => {
  if (globalThis.__scheduledExecutorPicker) return;

  const OVERLAY_ID = 'scheduled-executor-indicator';
  const PICKER_ID = 'scheduled-executor-picker';

  const esc = (value) => (globalThis.CSS && CSS.escape ? CSS.escape(value) : String(value).replace(/[^\w-]/g, (c) => `\\${c}`));
  const quote = (value) => `"${String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

  // An id or attribute value that looks made by a machine (long numbers or
  // hashes), and so may change from one visit to the next.
  const looksGenerated = (value) => /\d{4,}|[0-9a-f]{8,}|^:r|^(ember|ext-gen|yui_)/i.test(value);

  // Attributes that name an element on purpose, most reliable first.
  const NAMING_ATTRIBUTES = ['data-testid', 'data-test-id', 'data-test', 'data-qa', 'data-tid', 'aria-label', 'name', 'title'];

  /**
   * A CSS selector that finds `el`, and only `el`, in `doc`: its id, or a naming
   * attribute, or a path of tag names (and :nth-of-type) from the nearest
   * ancestor with one of those. Null if none works.
   */
  function buildSelector(el, doc = document) {
    const unique = (sel) => {
      try {
        const found = doc.querySelectorAll(sel);
        return found.length === 1 && found[0] === el;
      } catch {
        return false;
      }
    };
    // The selector for one element on its own, if it has a stable name; else null.
    const named = (node) => {
      const tag = node.tagName.toLowerCase();
      if (node.id && !looksGenerated(node.id)) return `#${esc(node.id)}`;
      for (const attr of NAMING_ATTRIBUTES) {
        const value = node.getAttribute(attr);
        if (value && value.length <= 80 && !looksGenerated(value)) return `${tag}[${attr}=${quote(value)}]`;
      }
      return null;
    };
    // This element's step in a path: its tag, and its place among siblings of that tag if it has any.
    const step = (node) => {
      const tag = node.tagName.toLowerCase();
      const parent = node.parentElement;
      if (!parent) return tag;
      const same = [...parent.children].filter((c) => c.tagName === node.tagName);
      return same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag;
    };

    const own = named(el);
    if (own && unique(own)) return own;

    // Walk up, building a path, until it's unique; start it at a named ancestor if there is one.
    const steps = [];
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      if (node !== el) {
        const name = named(node);
        if (name) {
          const sel = `${name} > ${steps.join(' > ')}`;
          if (unique(sel)) return sel;
        }
      }
      steps.unshift(node === el && own ? own : step(node));
      const sel = steps.join(' > ');
      if (unique(sel)) return sel;
      if (node === doc.documentElement) break;
    }
    return null;
  }

  let active = null; // the running pick: { stop() }

  /**
   * Starts picking for job `jobId`. `placement` is the anchor's placement to
   * keep (or null for the default); `anchored` offers Delete to remove one.
   */
  function start(jobId, placement, anchored) {
    active?.stop();

    const host = document.createElement('div');
    host.id = PICKER_ID;
    host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        .box { position: fixed; display: none; box-sizing: border-box; border: 2px solid #0969da;
          background: rgba(9, 105, 218, .12); border-radius: 3px; pointer-events: none; }
        .tag { position: fixed; display: none; max-width: 60vw; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
          padding: 2px 6px; border-radius: 4px; font: 11px/1.4 ui-monospace, Menlo, monospace; color: #fff; background: #0969da; }
        .bar { position: fixed; top: 12px; left: 50%; transform: translateX(-50%); padding: 6px 12px; border-radius: 8px;
          font: 13px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; color: #fff; background: #1f2328;
          box-shadow: 0 2px 8px rgba(0, 0, 0, .3); white-space: nowrap; }
        kbd { font: inherit; padding: 0 4px; border: 1px solid #57606a; border-radius: 3px; }
      </style>
      <div class="box"></div><div class="tag"></div>
      <div class="bar">Click the element to anchor the overlay to · <kbd>Esc</kbd> cancels${anchored ? ' · <kbd>Delete</kbd> removes the anchor' : ''}</div>`;
    (document.body || document.documentElement).append(host);
    const box = root.querySelector('.box');
    const tag = root.querySelector('.tag');

    let target = null;
    let selector = null;
    let lastPoint = null;

    const isOurs = (node) => node && (node.id === PICKER_ID || node.id === OVERLAY_ID || node.closest?.(`#${OVERLAY_ID}, #${PICKER_ID}`));

    function show() {
      if (!target) {
        box.style.display = tag.style.display = 'none';
        return;
      }
      const r = target.getBoundingClientRect();
      Object.assign(box.style, { display: 'block', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
      tag.textContent = selector || 'No selector found for this element: try its parent';
      tag.style.display = 'block';
      tag.style.left = `${Math.max(4, r.left)}px`;
      tag.style.top = `${r.top > 24 ? r.top - 22 : r.bottom + 4}px`;
    }

    function pointAt(x, y) {
      lastPoint = { x, y };
      const el = document.elementFromPoint(x, y);
      if (!el || isOurs(el) || el === target) return;
      target = el === document.documentElement || el === document.body ? null : el;
      selector = target ? buildSelector(target) : null;
      show();
    }

    // Swallow the page's own reactions to the click that picks.
    const block = (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
    };
    const onMove = (e) => pointAt(e.clientX, e.clientY);
    const onClick = (e) => {
      block(e);
      pointAt(e.clientX, e.clientY);
      if (!target || !selector) return;
      send({ selector, placement: placement || 'inside-top-right' });
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        block(e);
        stop();
      } else if (anchored && (e.key === 'Delete' || e.key === 'Backspace')) {
        block(e);
        send(null);
      }
    };
    const onScroll = () => { if (lastPoint) pointAt(lastPoint.x, lastPoint.y); show(); };

    function send(anchor) {
      try {
        chrome.runtime.sendMessage({ type: 'setAnchor', jobId, anchor });
      } catch { /* extension reloaded */ }
      stop();
    }

    const pressEvents = ['mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick', 'contextmenu'];
    function stop() {
      removeEventListener('mousemove', onMove, true);
      removeEventListener('click', onClick, true);
      removeEventListener('keydown', onKey, true);
      removeEventListener('scroll', onScroll, true);
      for (const type of pressEvents) removeEventListener(type, block, true);
      host.remove();
      active = null;
    }

    addEventListener('mousemove', onMove, true);
    addEventListener('click', onClick, true);
    addEventListener('keydown', onKey, true);
    addEventListener('scroll', onScroll, true);
    for (const type of pressEvents) addEventListener(type, block, true);
    active = { stop };
  }

  globalThis.__scheduledExecutorPicker = { buildSelector, start };
})();
