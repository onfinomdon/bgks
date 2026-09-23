import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  normalizeFilename,
  extractYear,
  discoverCandidates,
  migrateCorpus,
  verifyMigration,
  buildManifest,
  NormalizationError,
} from '../lib/normalize.mjs';

function makeFixture(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bgks-normalize-'));
  for (const [name, content] of Object.entries(files)) {
    const full = path.join(root, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
  }
  return {
    root,
    cleanup: () => fs.rmSync(root, { recursive: true, force: true }),
  };
}

test('normalizeFilename removes the stray leading brace and preserves the rest', () => {
  assert.equal(normalizeFilename('{2026百度加速：大发平台邀请码怎么填-头条健身.md'), '2026百度加速：大发平台邀请码怎么填-头条健身.md');
  assert.equal(normalizeFilename('2026clean.md'), '2026clean.md');
  assert.equal(normalizeFilename('{{2026double.md'), '2026double.md');
});

test('normalizeFilename rejects invalid inputs with explicit error codes', () => {
  assert.throws(() => normalizeFilename(''), { code: 'INVALID_FILENAME' });
  assert.throws(() => normalizeFilename(null), { code: 'INVALID_FILENAME' });
  assert.throws(() => normalizeFilename('../escape.md'), { code: 'INVALID_FILENAME' });
  assert.throws(() => normalizeFilename('sub/2026.md'), { code: 'INVALID_FILENAME' });
  assert.throws(() => normalizeFilename('{2026note.txt'), { code: 'UNSUPPORTED_EXTENSION' });
  assert.throws(() => normalizeFilename('{.md'), { code: 'EMPTY_STEM' });
});

test('extractYear reads the leading year prefix and validates its range', () => {
  assert.equal(extractYear('2026百度加速：测试-头条健身.md'), '2026');
  assert.equal(extractYear('2024archive.md'), '2024');
  assert.throws(() => extractYear('nodate.md'), { code: 'MISSING_YEAR' });
  assert.throws(() => extractYear('1800old.md'), { code: 'INVALID_YEAR' });
});

test('discoverCandidates selects only root-level braced Markdown files and sorts deterministically', () => {
  const fixture = makeFixture({
    '{2026b.md': 'b',
    '{2026a.md': 'a',
    '2026already.md': 'clean',
    '{2025old.md': 'old',
    '{2026ignored.txt': 'txt',
    'content/articles/2026/nested.md': 'nested',
  });
  try {
    const all = discoverCandidates(fixture.root);
    assert.deepEqual(all.map((c) => c.source), ['{2025old.md', '{2026a.md', '{2026b.md']);
    assert.equal(all[0].target, 'content/articles/2025/2025old.md');
    assert.equal(all[1].target, 'content/articles/2026/2026a.md');
    assert.deepEqual(discoverCandidates(fixture.root, { year: '2026' }).map((c) => c.source), [
      '{2026a.md',
      '{2026b.md',
    ]);
  } finally {
    fixture.cleanup();
  }
});

test('discoverCandidates throws when root directory is unreadable', () => {
  assert.throws(() => discoverCandidates(path.join(os.tmpdir(), 'bgks-nonexistent-root-xyz')), {
    code: 'ROOT_UNREADABLE',
  });
});

test('migrateCorpus moves files, strips braces, writes manifest, and verifies integrity', () => {
  const fixture = makeFixture({
    '{2026百度加速：大发平台邀请码怎么填-头条健身.md': 'alpha body',
    '{2026本月焦点：大发一分快3-卢森财经.md': 'beta body',
  });
  try {
    const result = migrateCorpus(fixture.root, { generatedAt: '2026-10-23T00:00:00.000Z' });
    assert.equal(result.status, 'completed');
    assert.equal(result.migrated, 2);
    assert.equal(result.skipped, 0);
    assert.equal(result.manifest.count, 2);
    assert.equal(result.manifest.generatedAt, '2026-10-23T00:00:00.000Z');

    assert.equal(fs.readFileSync(path.join(fixture.root, 'content/articles/2026/2026百度加速：大发平台邀请码怎么填-头条健身.md'), 'utf8'), 'alpha body');
    assert.equal(fs.existsSync(path.join(fixture.root, '{2026百度加速：大发平台邀请码怎么填-头条健身.md')), false);

    const manifest = JSON.parse(fs.readFileSync(path.join(fixture.root, 'metadata/file-manifest.json'), 'utf8'));
    assert.equal(manifest.version, 1);
    assert.equal(manifest.sourceRoot, '.');
    assert.equal(manifest.targetRoot, 'content/articles/2026/');
    assert.equal(manifest.entries.length, 2);
    assert.ok(/^[0-9a-f]{64}$/.test(manifest.entries[0].sha256));

    const verification = verifyMigration(fixture.root);
    assert.equal(verification.ok, true);
    assert.equal(verification.checked, 2);
  } finally {
    fixture.cleanup();
  }
});

test('migrateCorpus is idempotent on a second run', () => {
  const fixture = makeFixture({ '{2026one.md': 'content one' });
  try {
    migrateCorpus(fixture.root);
    const second = migrateCorpus(fixture.root);
    assert.equal(second.migrated, 0);
    assert.equal(second.skipped, 0);
    assert.equal(second.manifest.count, 1);
    assert.equal(verifyMigration(fixture.root).ok, true);
  } finally {
    fixture.cleanup();
  }
});

test('migrateCorpus reconciles duplicate root file when target already exists with identical content', () => {
  const fixture = makeFixture({
    '{2026dup.md': 'same content',
    'content/articles/2026/2026dup.md': 'same content',
  });
  try {
    const result = migrateCorpus(fixture.root);
    assert.equal(result.skipped, 1);
    assert.equal(fs.existsSync(path.join(fixture.root, '{2026dup.md')), false);
    assert.equal(verifyMigration(fixture.root).ok, true);
  } finally {
    fixture.cleanup();
  }
});

test('migrateCorpus refuses to overwrite a target with conflicting content', () => {
  const fixture = makeFixture({
    '{2026conflict.md': 'new content',
    'content/articles/2026/2026conflict.md': 'different content',
  });
  try {
    assert.throws(() => migrateCorpus(fixture.root), { code: 'TARGET_CONFLICT' });
    assert.equal(fs.readFileSync(path.join(fixture.root, 'content/articles/2026/2026conflict.md'), 'utf8'), 'different content');
  } finally {
    fixture.cleanup();
  }
});

test('dry-run plans without moving files or writing a manifest', () => {
  const fixture = makeFixture({ '{2026plan.md': 'planned' });
  try {
    const result = migrateCorpus(fixture.root, { dryRun: true });
    assert.equal(result.status, 'dry-run');
    assert.equal(result.planned, 1);
    assert.equal(fs.existsSync(path.join(fixture.root, '{2026plan.md')), true);
    assert.equal(fs.existsSync(path.join(fixture.root, 'metadata/file-manifest.json')), false);
  } finally {
    fixture.cleanup();
  }
});

test('buildManifest produces stable sha256 digests independent of timestamp', () => {
  const fixture = makeFixture({ '{2026stable.md': 'stable body' });
  try {
    const candidates = discoverCandidates(fixture.root);
    const a = buildManifest(candidates, fixture.root, { generatedAt: '2026-10-23T00:00:00.000Z' });
    const b = buildManifest(candidates, fixture.root, { generatedAt: '2026-10-24T00:00:00.000Z' });
    assert.equal(a.entries[0].sha256, b.entries[0].sha256);
    assert.notEqual(a.generatedAt, b.generatedAt);
  } finally {
    fixture.cleanup();
  }
});

test('verifyMigration detects missing targets, modified content, and leftover root files', () => {
  const fixture = makeFixture({ '{2026check.md': 'original' });
  try {
    migrateCorpus(fixture.root);
    assert.equal(verifyMigration(fixture.root).ok, true);

    fs.writeFileSync(path.join(fixture.root, 'content/articles/2026/2026check.md'), 'tampered');
    fs.writeFileSync(path.join(fixture.root, '{2026leftover.md'), 'leftover');
    const report = verifyMigration(fixture.root);
    assert.equal(report.ok, false);
    assert.deepEqual(report.mismatched, ['content/articles/2026/2026check.md']);
    assert.deepEqual(report.leftovers, ['{2026leftover.md']);

    fs.unlinkSync(path.join(fixture.root, 'content/articles/2026/2026check.md'));
    const missingReport = verifyMigration(fixture.root);
    assert.deepEqual(missingReport.missing, ['content/articles/2026/2026check.md']);
  } finally {
    fixture.cleanup();
  }
});

test('verifyMigration reports invalid or missing manifest cleanly', () => {
  const fixture = makeFixture({});
  try {
    assert.throws(() => verifyMigration(fixture.root), (error) => error instanceof NormalizationError && error.code === 'MANIFEST_UNREADABLE');
    fs.mkdirSync(path.join(fixture.root, 'metadata'), { recursive: true });
    fs.writeFileSync(path.join(fixture.root, 'metadata/file-manifest.json'), '{"version":1}', 'utf8');
    assert.throws(() => verifyMigration(fixture.root), { code: 'MANIFEST_INVALID' });
  } finally {
    fixture.cleanup();
  }
});
