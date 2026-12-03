// Shared by the tests that check the extension as a whole and the scripts in ext/scripts/. The scripts in ext/scripts/
// are CommonJS (ext/package.json says so), so they're loaded with require().

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export const readJson = (...parts) => JSON.parse(fs.readFileSync(path.join(ROOT, ...parts), 'utf8'));

export const require = createRequire(import.meta.url);
