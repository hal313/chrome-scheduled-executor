// The job's code box: syntax highlighting, a syntax check and a check for
// names that aren't defined, all from acorn
// (a JavaScript parser, vendored in src/vendor/acorn: extension pages can't load
// code from elsewhere, and Manifest V3 doesn't allow eval or new Function, so
// the code can't be test-compiled any other way).
//
// highlight(), checkSyntax() and undefinedNames() are pure, so they can be
// tested in Node; attachEditor() wires them to a textarea.

import { parse, tokenizer } from '../vendor/acorn/acorn.mjs';

// The code runs inside an async function (see wrap() in background.js), so it
// may use `await` and `return` at the top level.
const OPTIONS = Object.freeze({
  ecmaVersion: 'latest',
  sourceType: 'script',
  allowReturnOutsideFunction: true,
  allowAwaitOutsideFunction: true,
});

const escapeHtml = (text) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Token kinds, by acorn's token type label, and their colours (Tailwind classes,
// so the build picks them up from this file).
const CLASSES = Object.freeze({
  keyword: 'text-violet-700 dark:text-violet-300',
  string: 'text-emerald-700 dark:text-emerald-300',
  number: 'text-blue-700 dark:text-blue-300',
  regexp: 'text-rose-700 dark:text-rose-300',
  comment: 'text-slate-400 italic dark:text-slate-500',
  error: 'underline decoration-red-500 decoration-wavy',
  warning: 'underline decoration-amber-500 decoration-wavy',
});

function kindOf(token) {
  const { type } = token;
  if (type.keyword) return 'keyword'; // includes true, false, null, this, typeof…
  if (type.label === 'string' || type.label === 'template' || type.label === '`') return 'string';
  if (type.label === 'num') return 'number';
  if (type.label === 'regexp') return 'regexp';
  // Contextual keywords acorn reads as names.
  if (type.label === 'name' && ['async', 'await', 'of', 'let', 'yield', 'undefined'].includes(token.value)) return 'keyword';
  return null;
}

/**
 * `code` as HTML, with spans for keywords, strings, numbers, regular
 * expressions and comments. Text after a token acorn can't read (an
 * unterminated string, say) is left plain. `errorPos`, if given, underlines the
 * character there in red; `warnings` ([{ start, end }]) underlines those names in amber.
 */
export function highlight(code, errorPos = -1, warnings = []) {
  const spans = []; // { start, end, kind }
  const warned = new Set(warnings.map((w) => w.start));
  const onComment = (_block, _text, start, end) => spans.push({ start, end, kind: 'comment' });
  try {
    for (const token of tokenizer(code, { ...OPTIONS, onComment })) {
      const kind = warned.has(token.start) ? 'warning' : kindOf(token);
      if (kind) spans.push({ start: token.start, end: token.end, kind });
    }
  } catch { /* highlight what was read */ }
  spans.sort((a, b) => a.start - b.start);

  let html = '';
  let at = 0;
  const plain = (end) => {
    if (end <= at) return;
    let text = code.slice(at, end);
    // The error mark, when it falls outside any token (e.g. a stray bracket).
    if (errorPos >= at && errorPos < end) {
      const i = errorPos - at;
      text = `${escapeHtml(text.slice(0, i))}<span class="${CLASSES.error}">${escapeHtml(text[i] === '\n' ? ' ' : text[i])}</span>${text[i] === '\n' ? '\n' : ''}${escapeHtml(text.slice(i + 1))}`;
      html += text;
    } else {
      html += escapeHtml(text);
    }
    at = end;
  };
  for (const { start, end, kind } of spans) {
    if (start < at) continue;
    plain(start);
    const marked = errorPos >= start && errorPos < end ? ` ${CLASSES.error}` : '';
    html += `<span class="${CLASSES[kind]}${marked}">${escapeHtml(code.slice(start, end))}</span>`;
    at = end;
  }
  plain(code.length);
  // An error at the very end (e.g. a missing closing bracket): mark a space after it.
  if (errorPos >= code.length) html += `<span class="${CLASSES.error}"> </span>`;
  return html;
}

/**
 * A syntax error in `code`, or null if it parses: { message, line, column, pos },
 * line counted from 1 and column from 1.
 */
export function checkSyntax(code) {
  try {
    parse(code, OPTIONS);
    return null;
  } catch (e) {
    if (!(e instanceof SyntaxError) || !e.loc) throw e;
    return {
      message: e.message.replace(/\s*\(\d+:\d+\)$/, ''),
      line: e.loc.line,
      column: e.loc.column + 1,
      pos: e.pos,
    };
  }
}

// ---- Names that aren't defined -----------------------------------------------------
// A misspelt name (`ture` for `true`) parses fine and only fails when the code
// runs, with a ReferenceError. This finds names the code uses but never
// defines, that aren't globals either. It's a warning, not an error: the page
// may define the name itself (`jQuery`, its own functions). Scopes are ignored:
// a name defined anywhere in the code counts as defined everywhere in it.

/** Calls visit(node, parent, key) for every node in the tree, parents first. */
function walk(node, visit, parent = null, key = null) {
  visit(node, parent, key);
  for (const [k, value] of Object.entries(node)) {
    if (Array.isArray(value)) {
      for (const child of value) if (child && typeof child.type === 'string') walk(child, visit, node, k);
    } else if (value && typeof value.type === 'string' && k !== 'loc') {
      walk(value, visit, node, k);
    }
  }
}

/** The names a pattern (`a`, `{ a, b: [c] }`, `...rest`, `a = 1`) defines. */
function patternNames(pattern, out) {
  if (!pattern) return;
  if (pattern.type === 'Identifier') out.add(pattern.name);
  else if (pattern.type === 'ObjectPattern') for (const p of pattern.properties) patternNames(p.type === 'RestElement' ? p.argument : p.value, out);
  else if (pattern.type === 'ArrayPattern') for (const p of pattern.elements) patternNames(p, out);
  else if (pattern.type === 'RestElement') patternNames(pattern.argument, out);
  else if (pattern.type === 'AssignmentPattern') patternNames(pattern.left, out);
}

/** True when an Identifier, found at `parent[key]`, names something to look up (not a property, label…). */
function isReference(parent, key) {
  if (!parent) return true;
  switch (parent.type) {
    case 'MemberExpression': return key !== 'property' || parent.computed;
    case 'Property': case 'MethodDefinition': case 'PropertyDefinition': return key !== 'key' || parent.computed;
    case 'LabeledStatement': case 'BreakStatement': case 'ContinueStatement': return key !== 'label';
    case 'MetaProperty': return false;
    case 'UnaryExpression': return parent.operator !== 'typeof'; // typeof is safe on an undefined name
    default: return true;
  }
}

/**
 * Names `code` uses but doesn't define, and `isGlobal(name)` doesn't know, in
 * the order they first appear: [{ name, line, uses: [{ start, end }] }].
 * Empty if the code doesn't parse (checkSyntax reports that).
 */
export function undefinedNames(code, isGlobal) {
  let tree;
  try {
    tree = parse(code, { ...OPTIONS, locations: true });
  } catch {
    return [];
  }
  const defined = new Set(['arguments']);
  walk(tree, (node) => {
    switch (node.type) {
      case 'VariableDeclarator': patternNames(node.id, defined); break;
      case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression':
        if (node.id) defined.add(node.id.name);
        for (const p of node.params) patternNames(p, defined);
        break;
      case 'ClassDeclaration': case 'ClassExpression': if (node.id) defined.add(node.id.name); break;
      case 'CatchClause': patternNames(node.param, defined); break;
      // `x = 1` without a declaration makes a global in the page, rather than failing.
      case 'AssignmentExpression': patternNames(node.left, defined); break;
      case 'ForInStatement': case 'ForOfStatement': patternNames(node.left, defined); break;
      default: break;
    }
  });
  const found = new Map();
  walk(tree, (node, parent, key) => {
    if (node.type !== 'Identifier' || !isReference(parent, key)) return;
    if (defined.has(node.name) || isGlobal(node.name)) return;
    if (!found.has(node.name)) found.set(node.name, { name: node.name, line: node.loc.start.line, uses: [] });
    found.get(node.name).uses.push({ start: node.start, end: node.end });
  });
  return [...found.values()];
}

/**
 * The line numbers for `code`, one per line, as HTML: the line with a syntax
 * error (`errorLine`, from 1) in red. One extra blank line, so the gutter can
 * always scroll as far as the code (whose last line may be empty).
 */
export function lineNumbers(code, errorLine = 0) {
  const count = code.split('\n').length;
  let html = '';
  for (let n = 1; n <= count; n++) {
    html += n === errorLine ? `<span class="${LINE_ERROR}">${n}</span>\n` : `${n}\n`;
  }
  return `${html} `;
}

const LINE_ERROR = 'font-semibold text-red-600 dark:text-red-400';

/**
 * Turns `textarea` into the code editor: a highlighted copy of its text drawn
 * behind it (the textarea's own text is transparent, its caret isn't) and line
 * numbers beside it, kept in step as you type and scroll; Tab indents, Enter
 * keeps the line's indent.
 * `onCheck(error, unknown)` gets the checks' results (checkSyntax, undefinedNames),
 * a moment after typing stops.
 * Returns { refresh() } for when the value is set from outside.
 */
export function attachEditor(textarea, onCheck) {
  const pre = textarea.parentElement.querySelector('[data-code-highlight]');
  // Globals in this page: the same standard ones as in the pages the code runs in.
  const isGlobal = (name) => name in globalThis;
  let unknown = [];
  const gutter = textarea.parentElement.querySelector('[data-code-lines]');
  const scroll = () => {
    pre.scrollTop = textarea.scrollTop;
    pre.scrollLeft = textarea.scrollLeft;
    gutter.scrollTop = textarea.scrollTop;
  };
  let timer = null;
  let error = null;

  const draw = () => {
    // A trailing newline needs something after it, or the last line has no height.
    pre.innerHTML = `${highlight(textarea.value, error ? error.pos : -1, unknown.flatMap((u) => u.uses))}\n `;
    gutter.innerHTML = lineNumbers(textarea.value, error ? error.line : 0);
    scroll();
  };
  const check = () => {
    error = checkSyntax(textarea.value);
    unknown = error ? [] : undefinedNames(textarea.value, isGlobal);
    draw();
    onCheck(error, unknown);
  };
  const refresh = () => {
    clearTimeout(timer);
    check();
  };

  textarea.addEventListener('input', () => {
    // Keep the old mark only where it still makes sense; check again once typing pauses.
    if (error && error.pos > textarea.value.length) error = null;
    unknown = []; // their places move as you type; checked again below
    draw();
    clearTimeout(timer);
    timer = setTimeout(check, 400);
  });
  textarea.addEventListener('scroll', scroll);
  textarea.addEventListener('keydown', (e) => {
    if (e.key === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      insert('  ');
    } else if (e.key === 'Enter' && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
      // Start the new line with the current line's indent.
      const before = textarea.value.slice(0, textarea.selectionStart);
      const indent = /[^\n]*$/.exec(before)[0].match(/^[ \t]*/)[0];
      if (!indent) return;
      e.preventDefault();
      insert(`\n${indent}`);
    }
  });

  // Typed text goes through execCommand where it works, so the browser's undo keeps it.
  function insert(text) {
    if (!document.execCommand('insertText', false, text)) {
      textarea.setRangeText(text, textarea.selectionStart, textarea.selectionEnd, 'end');
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  refresh();
  return { refresh };
}
