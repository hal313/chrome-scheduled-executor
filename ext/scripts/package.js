'use strict';

// Builds package/<name>-<version>.zip from src/, for upload to the Chrome Web Store.
//
//   npm run package                      rebuild the CSS, then build the ZIP
//   node ext/scripts/package.js          build the ZIP
//   node ext/scripts/package.js --list   show what would go in it, without writing anything
//
// This writes the ZIP itself with Node's zlib, so it needs no `zip` command and no
// temporary folder, and it is reproducible: every entry gets the same fixed timestamp and the files are in a sorted
// order, so the same source always gives a byte-for-byte identical ZIP.
//
// Before writing, it checks that:
//   - package.json and src/manifest.json have the same version, in Chrome's format (1 to 4 dot-separated numbers)
//   - every file the manifest refers to (service worker, pages, icons, default locale) is in the package
// and it leaves out the manifest's "key" (the Chrome Web Store rejects uploads that include one), the Tailwind source
// (only needed to build the CSS) and hidden files such as .DS_Store.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.resolve(__dirname, '..', '..');
const SRC = path.join(ROOT, 'src');
const OUT_DIR = path.join(ROOT, 'package');

// Paths inside src/ that are never packaged (in addition to hidden files and folders)
const EXCLUDE = new Set(['options/tailwind.css']);

// 1 January 1980 at midnight, the earliest date a ZIP can hold, for every entry (MS-DOS date and time format)
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;

// ---- Files ----

// Every file under dir, as forward-slash paths relative to it, sorted, skipping hidden and excluded ones
const listFiles = (dir, prefix = '') => fs.readdirSync(dir, {withFileTypes: true})
    .filter((entry) => !entry.name.startsWith('.'))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    .flatMap((entry) => {
        const relative = prefix + entry.name;
        if (entry.isDirectory()) {
            return listFiles(path.join(dir, entry.name), relative + '/');
        }
        return entry.isFile() && !EXCLUDE.has(relative) ? [relative] : [];
    });

// The files a manifest refers to (the ones this extension's manifest uses)
const manifestFiles = (manifest) => {
    const files = [];
    const add = (file) => {
        if ('string' === typeof file && file) {
            // A page can be opened with a query or a hash (options.html?popup); the file is the part before it
            files.push(file.replace(/^\//, '').replace(/[?#].*$/, ''));
        }
    };
    add(manifest.background && manifest.background.service_worker);
    add(manifest.options_page);
    add(manifest.options_ui && manifest.options_ui.page);
    Object.values(manifest.icons || {}).forEach(add);
    const action = manifest.action || {};
    if ('string' === typeof action.default_icon) {
        add(action.default_icon);
    } else {
        Object.values(action.default_icon || {}).forEach(add);
    }
    add(action.default_popup);
    (manifest.content_scripts || []).forEach((script) => [...(script.js || []), ...(script.css || [])].forEach(add));
    if (manifest.default_locale) {
        add('_locales/' + manifest.default_locale + '/messages.json');
    }
    return [...new Set(files)];
};

// The problems that should stop the package being built, as messages (none means it's fine)
const problems = (pkg, manifest, files) => {
    const found = [];
    if (!/^\d+(\.\d+){0,3}$/.test(manifest.version || '')) {
        found.push('src/manifest.json has version "' + manifest.version + '", which Chrome won\'t accept.');
    }
    if (pkg.version !== manifest.version) {
        found.push('package.json has version ' + pkg.version + ' but src/manifest.json has ' + manifest.version + '.');
    }
    const packaged = new Set(files);
    manifestFiles(manifest).filter((file) => !packaged.has(file)).forEach((file) => {
        found.push('The manifest refers to ' + file + ', which would not be in the package.');
    });
    return found;
};

// The manifest as it goes in the package: without "key"
const packagedManifest = (manifest) => {
    const copy = {...manifest};
    delete copy.key;
    return Buffer.from(JSON.stringify(copy, null, 4) + '\n');
};

// ---- ZIP writing ----

const CRC_TABLE = Array.from({length: 256}, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    return c >>> 0;
});

const crc32 = (data) => {
    let crc = 0xffffffff;
    for (const byte of data) {
        crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
};

// A ZIP of [{name, data}] (data is a Buffer), deflating each file unless that wouldn't make it smaller
const zip = (entries) => {
    const parts = [];
    const central = [];
    let offset = 0;

    for (const {name, data} of entries) {
        const nameBytes = Buffer.from(name, 'utf8');
        const deflated = zlib.deflateRawSync(data, {level: 9});
        const store = deflated.length >= data.length;
        const body = store ? data : deflated;
        const crc = crc32(data);

        // Fields shared by the local header and the central directory entry, from "version needed" to the name length
        const common = Buffer.alloc(26);
        common.writeUInt16LE(20, 0);                // version needed to extract (2.0)
        common.writeUInt16LE(0x0800, 2);            // flags: the name is UTF-8
        common.writeUInt16LE(store ? 0 : 8, 4);     // method: stored or deflated
        common.writeUInt16LE(DOS_TIME, 6);
        common.writeUInt16LE(DOS_DATE, 8);
        common.writeUInt32LE(crc, 10);
        common.writeUInt32LE(body.length, 14);
        common.writeUInt32LE(data.length, 18);
        common.writeUInt16LE(nameBytes.length, 22);
        common.writeUInt16LE(0, 24);                // extra field length

        const local = Buffer.alloc(4);
        local.writeUInt32LE(0x04034b50, 0);
        parts.push(local, common, nameBytes, body);

        const entry = Buffer.alloc(46);
        entry.writeUInt32LE(0x02014b50, 0);
        entry.writeUInt16LE(20, 4);                 // version made by
        common.copy(entry, 6);
        entry.writeUInt16LE(0, 32);                 // comment length
        entry.writeUInt16LE(0, 34);                 // disk number
        entry.writeUInt16LE(0, 36);                 // internal attributes
        entry.writeUInt32LE(0, 38);                 // external attributes
        entry.writeUInt32LE(offset, 42);            // where the local header is
        central.push(entry, nameBytes);

        offset += local.length + common.length + nameBytes.length + body.length;
    }

    const directory = Buffer.concat(central);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(0, 4);                        // this disk
    end.writeUInt16LE(0, 6);                        // disk with the central directory
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(directory.length, 12);
    end.writeUInt32LE(offset, 16);
    end.writeUInt16LE(0, 20);                       // comment length

    return Buffer.concat([...parts, directory, end]);
};

// ---- Main ----

const main = () => {
    const args = process.argv.slice(2);
    const unknown = args.filter((arg) => '--list' !== arg);
    if (unknown.length) {
        throw new Error('Unknown option: ' + unknown.join(' ') + '\nUsage: node ext/scripts/package.js [--list]');
    }

    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const manifest = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));
    const files = listFiles(SRC);

    const found = problems(pkg, manifest, files);
    if (found.length) {
        throw new Error(found.join('\n'));
    }

    const entries = files.map((name) => ({
        name: name,
        data: 'manifest.json' === name ? packagedManifest(manifest) : fs.readFileSync(path.join(SRC, name))
    }));

    if (args.includes('--list')) {
        entries.forEach((entry) => console.log(String(entry.data.length).padStart(9) + '  ' + entry.name));
        console.log(entries.length + ' files');
        return;
    }

    const archive = path.join(OUT_DIR, pkg.name + '-' + pkg.version + '.zip');
    const temporary = archive + '.partial';
    fs.mkdirSync(OUT_DIR, {recursive: true});
    // Write next to the target and rename, so a failed build never leaves a half-written ZIP behind
    fs.writeFileSync(temporary, zip(entries));
    fs.renameSync(temporary, archive);
    console.log('Created ' + path.relative(ROOT, archive) + ' (' + entries.length + ' files, ' + fs.statSync(archive).size + ' bytes)');
};

if (require.main === module) {
    try {
        main();
    } catch (error) {
        console.error(error.message);
        process.exit(1);
    }
}

module.exports = {listFiles, manifestFiles, problems, packagedManifest, crc32, zip};
