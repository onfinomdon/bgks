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

function makeTempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bgks-traversal-'));
  return { root, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('filename normalization blocks traversal payloads before any path join', () => {
  const payloads = [
    '../escape.md',
    '..\\escape.md',
    '2026/../../escape.md',
    '2026\\..\\escape.md',
    '2026..md',
    '.',
    '..',
    '...md',
    '2026\0.md',
    '2026\r\n.md',
  ];
  for (const payload of payloads) {
    assert.throws(() => normalizeFilename(payload), { code: 'INVALID_FILENAME' }, payload);
    assert.throws(() => planRename(`{${payload}`), { code: 'INVALID_FILENAME' }, payload);
  }
  assert.throws(() => extractYear('../2026.md'), { code: 'MISSING_YEAR' });
});

test('buildTargetPath stays within contentRoot for normalized filenames', () => {
  const target = buildTargetPath('2026', '2026正常文件名-来源.md', 'content/articles');
  assert.equal(target, 'content/articles/2026/2026正常文件名-来源.md');
  assert.equal(path.posix.normalize(target).startsWith('content/articles/2026/'), true);
});

test('verifyMigration rejects manifest entries that attempt path traversal', () => {
  const temp = makeTempRoot();
  try {
    const manifestPath = path.join(temp.root, 'metadata', 'file-manifest.json');
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    fs.writeFileSync(manifestPath, `${JSON.stringify(fixtureSpec['path-traversal'].manifest)}\n`, 'utf8');
    assert.throws(() => verifyMigration(temp.root, { manifestPath }), { code: 'MANIFEST_INVALID' });
    assert.throws(() => assertSafeRelativePath(fixtureSpec['path-traversal'].config.paths.contentRoot), { code: 'CONFIG_INVALID' });
  } finally {
    temp.cleanup();
  }
});

test('loadValidState rejects state referencing files outside the corpus', () => {
  const temp = makeTempRoot();
  try {
    assert.equal(loadValidState(temp.root, null, 'content/articles/2026'), null);
    assert.equal(loadValidState(temp.root, { version: 1, contentRoot: 'content/articles/2026', documents: [] }, 'content/articles/2026'), null);
    assert.equal(
      loadValidState(temp.root, { version: 1, contentRoot: 'content/articles/2026', documents: [{ file: '../outside.md', checksum: 'x' }] }, 'content/articles/2026'),
      null,
    );
  } finally {
    temp.cleanup();
  }
});
