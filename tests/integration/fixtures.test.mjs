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

test('invalid fixtures produce specific parse and schema violation codes', () => {
  const temp = makeTempRoot();
  try {
    const contentRoot = 'content/articles/2026';
    copyFixtureSet('invalid', path.join(temp.root, contentRoot));
    const report = backfillFrontmatter(temp.root, { contentRoot, schemaPath: SCHEMA_PATH, mode: 'check' });
    assert.equal(report.totalFiles, 4);
    assert.equal(report.valid, 0);
    assert.equal(report.issues, 4);
    const byFile = new Map(report.entries.map((entry) => [path.basename(entry.file), entry.issues]));
    assert.ok(byFile.get('2026热点快报：未闭合-测试源.md').includes('FRONTMATTER_UNCLOSED'));
    assert.ok(byFile.get('2026评测推荐：畸形行-测试源.md').some((issue) => issue.startsWith('malformed-line:')));
    assert.ok(byFile.get('2026专栏访谈：重复键-测试源.md').includes('duplicate:title'));
    const schemaIssues = byFile.get('2026综合资讯：类型错误-测试源.md');
    assert.ok(schemaIssues.includes('type:published_year'));
    assert.ok(schemaIssues.includes('pattern:slug'));
    assert.ok(schemaIssues.includes('enum:status'));
    assert.ok(schemaIssues.includes('unknown:extra'));
    assert.ok(schemaIssues.some((issue) => issue.startsWith('VALUE_MISMATCH:')));
  } finally {
    temp.cleanup();
  }
});

test('edge-case fixtures exercise empty body and broken local references in index assembly', () => {
  const temp = makeTempRoot();
  try {
    const contentRoot = 'content/articles/2026';
    copyFixtureSet('edge-case', path.join(temp.root, contentRoot));
    const index = buildIncrementalIndex(temp.root, { contentRoot, schemaPath: SCHEMA_PATH, policy: 'full' });
    assert.equal(index.index.totalFiles, 2);
    assert.equal(index.index.indexed, 2);
    // The declared checksum of the empty-body fixture is intentionally wrong.
    assert.ok(index.index.issues.some((entry) => entry.issues.includes('VALUE_MISMATCH:checksum')));
    const refFile = 'content/articles/2026/2026第一科普：失效引用-测试源.md';
    const broken = index.index.brokenReferences.find((entry) => entry.file === refFile);
    assert.ok(broken);
    assert.deepEqual(broken.references.map((ref) => `${ref.kind}:${ref.target}`), ['link:./missing.md']);
    assert.ok(fs.readFileSync(renderIndexMarkdown(index.index), 'utf8').includes('失效引用报告'));
  } finally {
    temp.cleanup();
  }
});

test('migration + frontmatter + incremental index pipeline is reproducible from braced fixtures', () => {
  const temp = makeTempRoot();
  try {
    const contentRoot = 'content/articles';
    const sourceName = '{2026财经观察：市场综述-环球财经.md';
    fs.copyFileSync(path.join(FIXTURES, 'valid', sourceName.slice(1)), path.join(temp.root, sourceName));

    const migrated = migrateCorpus(temp.root, { contentRoot, year: '2026' });
    assert.equal(migrated.migrated, 1);
    assert.equal(migrated.status, 'completed');
    const verified = verifyMigration(temp.root, { contentRoot, year: '2026' });
    assert.equal(verified.ok, true);
    assert.equal(verified.checked, 1);

    const yearRoot = `${contentRoot}/2026`;
    backfillFrontmatter(temp.root, { contentRoot: yearRoot, schemaPath: SCHEMA_PATH, mode: 'backfill' });
    const statePath = 'metadata/index-state.json';
    const first = buildIncrementalIndex(temp.root, { contentRoot: yearRoot, schemaPath: SCHEMA_PATH, policy: 'incremental', statePath });
    assert.equal(first.index.rebuild.rebuilt, 1);
    assert.equal(first.index.indexed, 1);
    writeIndexState(first.statePath, first.state);
    writeIndex(temp.root, first.index, 'metadata/article-index.json');
    assert.equal(JSON.parse(fs.readFileSync(path.join(temp.root, 'metadata/article-index.json'), 'utf8')).indexed, 1);

    const unchanged = buildIncrementalIndex(temp.root, { contentRoot: yearRoot, schemaPath: SCHEMA_PATH, policy: 'incremental', statePath });
    assert.equal(unchanged.index.rebuild.reused, 1);
    assert.equal(unchanged.index.rebuild.rebuilt, 0);
    assert.deepEqual(unchanged.index.entries, first.index.entries);

    // Modify one file; incremental rebuild must only re-parse that file.
    const articlePath = path.join(temp.root, yearRoot, sourceName.slice(1));
    fs.appendFileSync(articlePath, '新增段落 ✅ 更新后的正文。\n', 'utf8');
    const changed = buildIncrementalIndex(temp.root, { contentRoot: yearRoot, schemaPath: SCHEMA_PATH, policy: 'auto', statePath });
    assert.equal(changed.index.rebuild.rebuilt, 1);
    assert.equal(changed.index.rebuild.reused, 0);
    assert.notEqual(changed.index.entries[0].checksum, first.index.entries[0].checksum);
  } finally {
    temp.cleanup();
  }
});
