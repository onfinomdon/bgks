import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { backfillFrontmatter, writeReports } from '../../src/core/metadata.mjs';
import { buildIncrementalIndex, writeIndex, writeIndexState, renderIndexMarkdown } from '../../src/core/index.mjs';
import { migrateCorpus, verifyMigration } from '../../src/core/migrate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIXTURES = path.join(ROOT, 'tests', 'fixtures');
const SPEC = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'fixtures.json'), 'utf8'));
const SCHEMA_PATH = path.join(ROOT, SPEC.schema);

function copyFixtureSet(setName, targetDir) {
  fs.mkdirSync(targetDir, { recursive: true });
  for (const name of SPEC.sets[setName].files) {
    fs.copyFileSync(path.join(FIXTURES, setName, name), path.join(targetDir, name));
  }
}

function makeTempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bgks-fixture-'));
  return { root, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}
