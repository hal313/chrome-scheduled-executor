'use strict';

// Packages the extension (by running `npm run package`, so the CSS and the ZIP are always built from the current source),
// then uploads package/<name>-<version>.zip to the Chrome Web Store, and optionally submits it for review. Uses the Chrome Web Store API (V2): https://developer.chrome.com/docs/webstore/using-api
//
//   npm run deploy                       upload the ZIP as a new draft
//   npm run deploy -- --publish          upload, then submit for review (published once approved)
//   npm run deploy -- --publish --staged upload, then submit for review, but wait for you to publish once approved
//   npm run deploy -- --dry-run          package, and check the ZIP and settings, without contacting the store
//
// Settings come from the environment, or from a .env file at the top of the repo (which git ignores):
//
//   CWS_CLIENT_ID       OAuth client ID     } from a Google Cloud project with the Chrome Web Store API enabled
//   CWS_CLIENT_SECRET   OAuth client secret }
//   CWS_REFRESH_TOKEN   OAuth refresh token, for the scope https://www.googleapis.com/auth/chromewebstore
//   CWS_PUBLISHER_ID    Your publisher ID (in the Developer Dashboard's account settings)
//   CWS_EXTENSION_ID    Optional: the store item's ID. By default it is worked out from the manifest's "key".
//
// The store's first version of an item must be uploaded in the Developer Dashboard; the API only updates items.

var childProcess = require('child_process');
var crypto = require('crypto');
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..', '..');
var API = 'https://chromewebstore.googleapis.com';
var TOKEN_URL = 'https://oauth2.googleapis.com/token';
var REQUIRED = ['CWS_CLIENT_ID', 'CWS_CLIENT_SECRET', 'CWS_REFRESH_TOKEN', 'CWS_PUBLISHER_ID'];
var POLL_MS = 3000;
var POLL_TRIES = 40;

// The extension ID Chrome gives a manifest "key" (a base64 public key): the first 128 bits of its SHA-256 hash, as
// hex digits written with the letters a to p
var extensionIdFromKey = function(key) {
    var hash = crypto.createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32);
    return hash.replace(/[0-9a-f]/g, function(digit) {
        return String.fromCharCode(97 + parseInt(digit, 16));
    });
};

// KEY=value lines; blank lines and # comments are skipped, and quotes around a value are removed
var parseEnv = function(text) {
    var env = {};
    String(text || '').split(/\r?\n/).forEach(function(line) {
        var match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
        if (!match || /^\s*#/.test(line)) {
            return;
        }
        var value = match[2];
        var quoted = /^(['"])(.*)\1$/.exec(value);
        env[match[1]] = quoted ? quoted[2] : value.replace(/\s+#.*$/, '');
    });
    return env;
};

var parseArgs = function(argv) {
    var options = {publish: false, staged: false, dryRun: false, help: false};
    var flags = {'--publish': 'publish', '--staged': 'staged', '--dry-run': 'dryRun', '--help': 'help', '-h': 'help'};
    (argv || []).forEach(function(arg) {
        if (!Object.prototype.hasOwnProperty.call(flags, arg)) {
            throw new Error('Unknown option: ' + arg);
        }
        options[flags[arg]] = true;
    });
    if (options.staged && !options.publish) {
        throw new Error('--staged only makes sense with --publish.');
    }
    return options;
};

// The settings to deploy with, from the environment (which wins) and the .env file, or an error naming what's missing
var configFrom = function(env, manifest) {
    var missing = REQUIRED.filter(function(name) {
        return !env[name];
    });
    var extensionId = env.CWS_EXTENSION_ID || (manifest && manifest.key ? extensionIdFromKey(manifest.key) : '');
    if (!extensionId) {
        missing.push('CWS_EXTENSION_ID (the manifest has no "key" to work it out from)');
    }
    if (missing.length) {
        throw new Error('Missing settings: ' + missing.join(', ') + '. Set them in the environment or in .env.');
    }
    return {
        clientId: env.CWS_CLIENT_ID,
        clientSecret: env.CWS_CLIENT_SECRET,
        refreshToken: env.CWS_REFRESH_TOKEN,
        publisherId: env.CWS_PUBLISHER_ID,
        extensionId: extensionId
    };
};

var itemPath = function(config) {
    return 'publishers/' + encodeURIComponent(config.publisherId) + '/items/' + encodeURIComponent(config.extensionId);
};

var archivePath = function(pkg) {
    return path.join(ROOT, 'package', pkg.name + '-' + pkg.version + '.zip');
};

var request = async function(url, init) {
    var response = await fetch(url, init);
    var text = await response.text();
    var body;
    try {
        body = text ? JSON.parse(text) : {};
    } catch {
        body = {raw: text};
    }
    if (!response.ok) {
        var message = (body.error && (body.error.message || body.error_description || body.error)) || text;
        throw new Error(response.status + ' ' + response.statusText + ': ' + (typeof message === 'string' ? message : JSON.stringify(message)));
    }
    return body;
};

var accessToken = async function(config) {
    var body = await request(TOKEN_URL, {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded'},
        body: new URLSearchParams({
            client_id: config.clientId,
            client_secret: config.clientSecret,
            refresh_token: config.refreshToken,
            grant_type: 'refresh_token'
        })
    });
    if (!body.access_token) {
        throw new Error('Google did not return an access token.');
    }
    return body.access_token;
};

var wait = function(ms) {
    return new Promise(function(resolve) {
        setTimeout(resolve, ms);
    });
};

// Upload the ZIP, waiting for the store to finish processing it if it does so in the background
var upload = async function(config, token, zip) {
    var result = await request(API + '/upload/v2/' + itemPath(config) + ':upload', {
        method: 'POST',
        headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/zip'},
        body: zip
    });
    var state = result.uploadState;
    for (var tries = 0; 'IN_PROGRESS' === state && tries < POLL_TRIES; tries++) {
        await wait(POLL_MS);
        var status = await request(API + '/v2/' + itemPath(config) + ':fetchStatus', {
            headers: {Authorization: 'Bearer ' + token}
        });
        state = status.lastAsyncUploadState || state;
    }
    if ('SUCCEEDED' !== state) {
        throw new Error('Upload did not succeed (state: ' + state + '): ' + JSON.stringify(result));
    }
    return result;
};

var publish = async function(config, token, staged) {
    return request(API + '/v2/' + itemPath(config) + ':publish', {
        method: 'POST',
        headers: {Authorization: 'Bearer ' + token, 'Content-Type': 'application/json'},
        body: JSON.stringify({publishType: staged ? 'STAGED_PUBLISH' : 'DEFAULT_PUBLISH'})
    });
};

var USAGE = 'Usage: npm run deploy -- [--publish [--staged]] [--dry-run]\nSee the comment at the top of ext/scripts/deploy.js.';

var main = async function() {
    var options = parseArgs(process.argv.slice(2));
    if (options.help) {
        console.log(USAGE);
        return;
    }
    var pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    var manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'src', 'manifest.json'), 'utf8'));
    var envFile = path.join(ROOT, '.env');
    var env = Object.assign({}, fs.existsSync(envFile) ? parseEnv(fs.readFileSync(envFile, 'utf8')) : {}, process.env);
    var config = configFrom(env, manifest);

    // Always package first, so what's uploaded matches the source (and packaging's checks have passed)
    console.log('Packaging (npm run package)...');
    try {
        childProcess.execSync('npm run -s package', {cwd: ROOT, stdio: 'inherit'});
    } catch {
        throw new Error('Packaging failed, so nothing was deployed.');
    }
    var archive = archivePath(pkg);
    if (!fs.existsSync(archive)) {
        throw new Error('Packaging did not create ' + path.relative(ROOT, archive) + ', so nothing was deployed.');
    }
    var zip = fs.readFileSync(archive);
    console.log('Deploying ' + path.relative(ROOT, archive) + ' (' + zip.length + ' bytes) to item ' + config.extensionId);
    if (options.dryRun) {
        console.log('Dry run: would upload' + (options.publish ? ' and submit for review' + (options.staged ? ' (staged)' : '') : '') + '.');
        return;
    }

    var token = await accessToken(config);
    var uploaded = await upload(config, token, zip);
    console.log('Uploaded version ' + (uploaded.crxVersion || pkg.version) + '.');
    if (uploaded.crxVersion && uploaded.crxVersion !== pkg.version) {
        console.warn('Warning: the store reports version ' + uploaded.crxVersion + ', not ' + pkg.version + '.');
    }
    if (options.publish) {
        var published = await publish(config, token, options.staged);
        console.log('Submitted for review' + (options.staged ? ' (staged: publish it in the Developer Dashboard once approved)' : '') +
            '. State: ' + (published.state || 'unknown') + '.');
    } else {
        console.log('Not submitted. Submit it in the Developer Dashboard, or run again with --publish.');
    }
};

if (require.main === module) {
    main().catch(function(error) {
        console.error(error.message);
        process.exit(1);
    });
}

module.exports = {
    extensionIdFromKey: extensionIdFromKey,
    parseEnv: parseEnv,
    parseArgs: parseArgs,
    configFrom: configFrom,
    itemPath: itemPath,
    archivePath: archivePath
};
