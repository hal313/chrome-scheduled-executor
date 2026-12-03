import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { ROOT, readJson, require } from './helpers.js';

const {extensionIdFromKey, parseEnv, parseArgs, configFrom, itemPath, archivePath} = require('../ext/scripts/deploy.js');

const manifest = readJson('src', 'manifest.json');
const ENV = {CWS_CLIENT_ID: 'id', CWS_CLIENT_SECRET: 'secret', CWS_REFRESH_TOKEN: 'token', CWS_PUBLISHER_ID: 'me'};

test('extensionIdFromKey writes the hash with the letters a to p', () => {
    const key = crypto.randomBytes(162).toString('base64');
    const id = extensionIdFromKey(key);
    assert.match(id, /^[a-p]{32}$/);
    assert.equal(extensionIdFromKey(key), id);
    // A known hash: the first hex digit 0 becomes 'a', f becomes 'p'
    const hex = crypto.createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32);
    assert.equal(id, [...hex].map((digit) => 'abcdefghijklmnop'[parseInt(digit, 16)]).join(''));
});

test('extensionIdFromKey works on the manifest key', () => {
    assert.match(extensionIdFromKey(manifest.key), /^[a-p]{32}$/);
});

test('parseEnv reads KEY=value lines', () => {
    const env = parseEnv([
        '# a comment',
        '',
        'A=1',
        'export B = two words ',
        'C="quoted # not a comment"',
        "D='single'",
        'E=value # trailing comment',
        'not a setting'
    ].join('\n'));
    assert.deepEqual(env, {A: '1', B: 'two words', C: 'quoted # not a comment', D: 'single', E: 'value'});
    assert.deepEqual(parseEnv(undefined), {});
});

test('parseArgs reads the options', () => {
    assert.deepEqual(parseArgs([]), {publish: false, staged: false, dryRun: false, help: false});
    assert.deepEqual(parseArgs(['--publish', '--staged', '--dry-run']), {publish: true, staged: true, dryRun: true, help: false});
    assert.equal(parseArgs(['-h']).help, true);
});

test('parseArgs rejects unknown options, and --staged without --publish', () => {
    assert.throws(() => parseArgs(['--force']), /Unknown option: --force/);
    assert.throws(() => parseArgs(['--staged']), /--staged only makes sense with --publish/);
});

test('configFrom works out the extension ID from the manifest key', () => {
    const config = configFrom(ENV, manifest);
    assert.equal(config.extensionId, extensionIdFromKey(manifest.key));
    assert.equal(config.publisherId, 'me');
});

test('configFrom prefers an extension ID that is set', () => {
    assert.equal(configFrom({...ENV, CWS_EXTENSION_ID: 'abc'}, manifest).extensionId, 'abc');
});

test('configFrom names every missing setting', () => {
    assert.throws(() => configFrom({}, {}), (error) => {
        for (const name of ['CWS_CLIENT_ID', 'CWS_CLIENT_SECRET', 'CWS_REFRESH_TOKEN', 'CWS_PUBLISHER_ID', 'CWS_EXTENSION_ID']) {
            assert.match(error.message, new RegExp(name));
        }
        return true;
    });
});

test('itemPath and archivePath build the store item and ZIP paths', () => {
    assert.equal(itemPath({publisherId: 'p 1', extensionId: 'abc'}), 'publishers/p%201/items/abc');
    assert.equal(archivePath({name: 'scheduled-executor', version: '1.2.3'}), path.join(ROOT, 'package', 'scheduled-executor-1.2.3.zip'));
});
