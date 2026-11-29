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

test('valid fixtures backfill cleanly and pass schema + conflict checks', () => {
  const temp = makeTempRoot();
  try {
    const contentRoot = 'content/articles/2026';
    copyFixtureSet('valid', path.join(temp.root, contentRoot));
    const check = backfillFrontmatter(temp.root, { contentRoot, schemaPath: SCHEMA_PATH, mode: 'check' });
    assert.equal(check.totalFiles, 2);
    assert.equal(check.valid, 0);
    assert.equal(check.issues, 2);
    assert.ok(check.entries.every((entry) => entry.issues.includes('MISSING_FRONTMATTER')));

    const backfill = backfillFrontmatter(temp.root, { contentRoot, schemaPath: SCHEMA_PATH, mode: 'backfill' });
    assert.equal(backfill.backfilled, 2);
    assert.equal(backfill.valid, 2);
    assert.equal(backfill.issues, 0);

    const verify = backfillFrontmatter(temp.root, { contentRoot, schemaPath: SCHEMA_PATH, mode: 'check' });
    assert.equal(verify.unchanged, 2);
    assert.equal(verify.valid, 2);
    assert.equal(verify.issues, 0);

    const reports = writeReports(temp.root, verify);
    assert.equal(JSON.parse(fs.readFileSync(reports.jsonPath, 'utf8')).valid, 2);
    assert.ok(fs.readFileSync(reports.mdPath, 'utf8').includes('无缺失字段或冲突记录'));
  } finally {
    temp.cleanup();
  }
});
