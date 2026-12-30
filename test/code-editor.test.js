import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { highlight, checkSyntax, lineNumbers, undefinedNames } from '../src/options/code-editor.js';

test('checkSyntax: code that parses, with top-level await and return', () => {
  assert.equal(checkSyntax(''), null);
  assert.equal(checkSyntax('const n = await fetch("/").then((r) => r.status);\nreturn `${n} ok`;'), null);
  assert.equal(checkSyntax('// just a comment'), null);
});

test('checkSyntax: where the error is, counted from 1', () => {
  const e = checkSyntax('const a = 1;\nconst b = (2;\n');
  assert.equal(e.line, 2);
  assert.equal(e.column, 13);
  assert.match(e.message, /Unexpected token/);
  assert.doesNotMatch(e.message, /\(\d+:\d+\)/, 'without acorn\'s own (line:column)');
  assert.equal(checkSyntax('return "unterminated').line, 1);
  assert.ok(checkSyntax('if (x) {').pos >= 'if (x) {'.length);
});

test('highlight: keywords, strings, numbers, regexps and comments get spans', () => {
  const html = highlight('const s = "hi"; // note\nlet n = 42 / 2; return /a+/.test(s) && true;');
  assert.match(html, /<span class="[^"]*violet[^"]*">const<\/span>/);
  assert.match(html, /<span class="[^"]*emerald[^"]*">&quot;hi&quot;<\/span>/);
  assert.match(html, /<span class="[^"]*slate-400[^"]*">\/\/ note<\/span>/);
  assert.match(html, /<span class="[^"]*blue[^"]*">42<\/span>/);
  assert.match(html, /<span class="[^"]*rose[^"]*">\/a\+\/<\/span>/);
  assert.match(html, /<span class="[^"]*violet[^"]*">true<\/span>/);
});

test('highlight: the text comes back unchanged, escaped', () => {
  const code = 'if (a < b && c > "<x>") {\n\treturn `t ${a}`;\n}\n';
  const html = highlight(code);
  const text = html.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
  assert.equal(text, code);
  assert.ok(!html.includes('<x>'));
});

test('highlight: code acorn can\'t read is kept, plain after the problem', () => {
  const code = 'const a = 1; const s = "oops\nmore';
  const text = highlight(code).replace(/<[^>]+>/g, '').replace(/&quot;/g, '"');
  assert.equal(text, code);
});

test('highlight: the error mark, inside a token, between tokens and at the end', () => {
  assert.match(highlight('a ) b', 2), /<span class="[^"]*decoration-wavy[^"]*">\)<\/span>/);
  assert.match(highlight('return 1', 0), /<span class="[^"]*violet[^"]*decoration-wavy[^"]*">return<\/span>/);
  assert.match(highlight('f(', 2), /decoration-wavy[^"]*"> <\/span>$/);
});

test('the vendored acorn is the version package.json asks for', () => {
  const vendored = readFileSync(new URL('../src/vendor/acorn/acorn.mjs', import.meta.url), 'utf8');
  const installed = JSON.parse(readFileSync(new URL('../node_modules/acorn/package.json', import.meta.url), 'utf8')).version;
  assert.match(vendored, new RegExp(`version = "${installed.replace(/\./g, '\\.')}"`));
});

test('lineNumbers: one per line, the error line in red, and a spare line', () => {
  assert.equal(lineNumbers(''), '1\n ');
  assert.equal(lineNumbers('a\nb\n'), '1\n2\n3\n ');
  assert.match(lineNumbers('a\nb(\nc', 2), /^1\n<span class="[^"]*red[^"]*">2<\/span>\n3\n $/);
});

// The browser globals the tests need: the editor uses `name in globalThis`.
const GLOBALS = new Set(['document', 'window', 'console', 'fetch', 'JSON', 'Math', 'undefined', 'setTimeout', 'Promise', 'Error']);
const unknown = (code) => undefinedNames(code, (n) => GLOBALS.has(n)).map((u) => u.name);

test('undefinedNames: a misspelt name, with where it is', () => {
  const code = 'const on = true;\nif (trasdasdue) return on;\nreturn trasdasdue;';
  const found = undefinedNames(code, (n) => GLOBALS.has(n));
  assert.deepEqual(found.map((u) => [u.name, u.line, u.uses.length]), [['trasdasdue', 2, 2]]);
  assert.equal(code.slice(found[0].uses[0].start, found[0].uses[0].end), 'trasdasdue');
});

test('undefinedNames: names the code defines, in any form, are fine', () => {
  assert.deepEqual(unknown(`
    const { a, b: [c, ...d], e = 1 } = window.x;
    let f; var g = 2;
    function h(p, { q }, r = p, ...s) { return p + q + r + s + arguments.length; }
    class K { m() { return this; } static n = 1; }
    try { h(); } catch (err) { console.log(err); }
    for (const item of [a, c, d, e, f, g]) console.log(item);
    for (const key in window) console.log(key);
    const arrow = (x) => x * 2;
    implicitGlobal = 3;
    return [K, arrow, implicitGlobal];
  `), []);
});

test('undefinedNames: properties, keys, labels and typeof aren\'t lookups', () => {
  assert.deepEqual(unknown(`
    const o = { nothing: 1, method() {}, ['computed' + 1]: 2 };
    document.whatever.deeper();
    outer: for (;;) { break outer; }
    if (typeof maybeThere === 'undefined') return o.nothing;
  `), []);
});

test('undefinedNames: lookups that are', () => {
  assert.deepEqual(unknown('const o = { [key]: 1, short }; return o[index] + `${inTemplate}` + nope.prop + new Thing();'),
    ['key', 'short', 'index', 'inTemplate', 'nope', 'Thing']);
});

test('undefinedNames: nothing for code that doesn\'t parse', () => {
  assert.deepEqual(undefinedNames('return (', () => false), []);
});

test('highlight: names that aren\'t defined are underlined in amber', () => {
  assert.match(highlight('return ture;', -1, [{ start: 7, end: 11 }]), /<span class="[^"]*amber[^"]*">ture<\/span>/);
});
