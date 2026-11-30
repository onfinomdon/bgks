import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeFilename, planRename, buildTargetPath, extractYear } from '../../src/core/filename.mjs';
import { verifyMigration } from '../../src/core/migrate.mjs';
import { assertSafeRelativePath } from '../../src/config/runtime.mjs';
import { loadValidState } from '../../src/core/index.mjs';

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const fixtureSpec = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'fixtures.json'), 'utf8'));

