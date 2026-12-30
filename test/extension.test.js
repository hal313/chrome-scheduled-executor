// Checks on the extension as a whole: its versions, and the files its manifest, scripts and options page refer to.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, readJson } from './helpers.js';

const SRC = path.join(ROOT, 'src');
const manifest = readJson('src', 'manifest.json');
const optionsPage = manifest.options_ui.page;

test('the version is the same in the manifest, package.json and package-lock.json', () => {
  const pkg = readJson('package.json');
  const lock = readJson('package-lock.json');
  assert.match(manifest.version, /^\d+\.\d+\.\d+$/);
  assert.equal(pkg.version, manifest.version);
  assert.equal(lock.version, manifest.version);
  assert.equal(lock.packages[''].version, manifest.version);
});

test('every file the manifest names exists', () => {
  const files = [
    manifest.background.service_worker,
    optionsPage,
    manifest.action.default_popup.replace(/[?#].*$/, ''),
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
  ];
  for (const file of files) assert.ok(fs.existsSync(path.join(SRC, file)), file);
});

test('every module the service worker and the options page import exists', () => {
  const entries = [manifest.background.service_worker, optionsPage.replace(/\.html$/, '.js')];
  const seen = new Set();
  const visit = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    assert.ok(fs.existsSync(file), path.relative(SRC, file));
    const source = fs.readFileSync(file, 'utf8');
    for (const [, name] of source.matchAll(/^\s*(?:import|export)\s[^'"]*from\s+'(\.[^']+)'/gm)) {
      visit(path.join(path.dirname(file), name));
    }
  };
  for (const entry of entries) visit(path.join(SRC, entry));
  assert.ok(seen.size > entries.length, 'the entries import other modules');
});

test('the files the options page loads exist', () => {
  const html = fs.readFileSync(path.join(SRC, optionsPage), 'utf8');
  const pageDir = path.join(SRC, path.dirname(optionsPage));
  const sources = [...html.matchAll(/\s(?:src|href)="([^"#:]+)"/g)].map((match) => match[1]);
  assert.ok(sources.length > 0);
  for (const source of sources) assert.ok(fs.existsSync(path.join(pageDir, source)), source);
});

test('the options page shows the version', () => {
  const html = fs.readFileSync(path.join(SRC, optionsPage), 'utf8');
  const script = fs.readFileSync(path.join(SRC, optionsPage.replace(/\.html$/, '.js')), 'utf8');
  assert.match(html, /id="version"/);
  assert.match(script, /getManifest\(\)\.version/);
});

test('every script the service worker injects by file exists', () => {
  const worker = fs.readFileSync(path.join(SRC, manifest.background.service_worker), 'utf8');
  const files = [...worker.matchAll(/files:\s*\[([^\]]+)\]/g)].flatMap((m) => [...m[1].matchAll(/'([^']+)'/g)].map((f) => f[1]));
  assert.ok(files.length > 0);
  for (const file of files) assert.ok(fs.existsSync(path.join(SRC, file)), file);
});
