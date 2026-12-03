import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { ROOT, readJson, require } from './helpers.js';

const {listFiles, manifestFiles, problems, packagedManifest, crc32, zip} = require('../ext/scripts/package.js');

const manifest = readJson('src', 'manifest.json');
const pkg = readJson('package.json');

// Reads back the entries of a ZIP written by zip(), from its central directory
const unzip = (buffer) => {
    const end = buffer.length - 22;
    assert.equal(buffer.readUInt32LE(end), 0x06054b50);
    const count = buffer.readUInt16LE(end + 10);
    let at = buffer.readUInt32LE(end + 16);
    const entries = [];
    for (let i = 0; i < count; i++) {
        assert.equal(buffer.readUInt32LE(at), 0x02014b50);
        const method = buffer.readUInt16LE(at + 10);
        const crc = buffer.readUInt32LE(at + 16);
        const compressedSize = buffer.readUInt32LE(at + 20);
        const size = buffer.readUInt32LE(at + 24);
        const nameLength = buffer.readUInt16LE(at + 28);
        const offset = buffer.readUInt32LE(at + 42);
        const name = buffer.toString('utf8', at + 46, at + 46 + nameLength);
        const local = offset + 30 + buffer.readUInt16LE(offset + 26) + buffer.readUInt16LE(offset + 28);
        const body = buffer.subarray(local, local + compressedSize);
        const data = 8 === method ? zlib.inflateRawSync(body) : body;
        assert.equal(data.length, size, name);
        assert.equal(crc32(data), crc, name);
        entries.push({name, method, data});
        at += 46 + nameLength;
    }
    return entries;
};

test('crc32 matches known values', () => {
    assert.equal(crc32(Buffer.from('')), 0);
    assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
    assert.equal(crc32(Buffer.from('The quick brown fox jumps over the lazy dog')), 0x414fa339);
});

test('zip round-trips stored and deflated files', () => {
    const entries = [
        {name: 'a.txt', data: Buffer.from('hello '.repeat(200))},
        {name: 'dir/random.bin', data: crypto.randomBytes(64)},
        {name: 'empty', data: Buffer.alloc(0)},
        {name: 'ünïcode.txt', data: Buffer.from('x')}
    ];
    const read = unzip(zip(entries));
    assert.deepEqual(read.map((entry) => entry.name), entries.map((entry) => entry.name));
    read.forEach((entry, index) => assert.deepEqual(entry.data, entries[index].data));
    assert.equal(read[0].method, 8, 'repetitive text is deflated');
    assert.equal(read[1].method, 0, 'random bytes are stored');
});

test('zip is reproducible', () => {
    const entries = [{name: 'a', data: Buffer.from('same')}];
    assert.deepEqual(zip(entries), zip(entries));
});

test('the system unzip accepts the ZIP', {skip: !hasUnzip()}, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zip-test-'));
    try {
        const file = path.join(dir, 'test.zip');
        fs.writeFileSync(file, zip([{name: 'x/y.txt', data: Buffer.from('content '.repeat(50))}]));
        execFileSync('unzip', ['-tq', file], {stdio: 'pipe'});
    } finally {
        fs.rmSync(dir, {recursive: true, force: true});
    }
});

function hasUnzip() {
    try {
        execFileSync('unzip', ['-v'], {stdio: 'ignore'});
        return true;
    } catch {
        return false;
    }
}

test('listFiles lists src/ sorted, without hidden files or the Tailwind source', () => {
    const files = listFiles(path.join(ROOT, 'src'));
    assert.deepEqual(files, [...files].sort());
    assert.ok(files.includes('manifest.json'));
    assert.ok(files.includes('options/options.css'));
    assert.ok(!files.includes('options/tailwind.css'));
    assert.ok(files.every((file) => !file.split('/').some((part) => part.startsWith('.'))));
});

test('manifestFiles lists what the manifest refers to', () => {
    const files = manifestFiles(manifest);
    for (const file of ['scripts/background.js', 'options/options.html', 'images/icon-128x128.png']) {
        assert.ok(files.includes(file), file);
    }
    assert.equal(new Set(files).size, files.length, 'no duplicates');
    assert.deepEqual(manifestFiles({
        action: {default_icon: {16: 'a.png'}, default_popup: '/popup.html?popup'},
        content_scripts: [{js: ['c.js'], css: ['c.css']}],
        options_ui: {page: 'o.html'}
    }).sort(), ['a.png', 'c.css', 'c.js', 'o.html', 'popup.html']);
});

test('problems is empty for this extension', () => {
    assert.deepEqual(problems(pkg, manifest, listFiles(path.join(ROOT, 'src'))), []);
});

test('problems reports mismatched or invalid versions and missing files', () => {
    const found = problems({version: '1.0.0'}, {version: '1.0.0-beta', options_page: 'options.html'}, []);
    assert.equal(found.length, 3);
    assert.match(found[0], /won't accept/);
    assert.match(found[1], /package\.json has version 1\.0\.0/);
    assert.match(found[2], /options\.html/);
});

test('packagedManifest leaves out the key and nothing else', () => {
    const packaged = JSON.parse(packagedManifest(manifest).toString());
    assert.ok(manifest.key, 'the source manifest has a key');
    assert.equal(packaged.key, undefined);
    const {key, ...rest} = manifest;
    assert.ok(key);
    assert.deepEqual(packaged, rest);
});
