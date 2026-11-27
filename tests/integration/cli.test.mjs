import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../../src/cli/index.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIXTURES = path.join(ROOT, 'tests', 'fixtures');

function capture() {
  let out = '';
  let err = '';
  return {
    stdout: { write: (s) => { out += s; } },
    stderr: { write: (s) => { err += s; } },
    get out() { return out; },
    get err() { return err; },
  };
}

function makeTempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bgks-cli-'));
  fs.mkdirSync(path.join(root, 'config'), { recursive: true });
  for (const file of ['runtime.json', 'metadata-schema.json']) {
    fs.copyFileSync(path.join(ROOT, 'config', file), path.join(root, 'config', file));
  }
  return { root, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('CLI help and invalid argument handling exit cleanly', () => {
  const io = capture();
  assert.equal(main(['--help'], io), 0);
  assert.equal(main(), 0);
  const invalid = capture();
  const result = main(['missing-command'], invalid);
  assert.equal(result.exitCode, 1);
  assert.equal(result.error.code, 'UNKNOWN_COMMAND');
  assert.ok(invalid.err.includes('Unknown command'));
});

test('CLI migrate/verify/index run against a temporary corpus', () => {
  const temp = makeTempRoot();
  try {
    const sourceName = '{2026财经观察：CLI回归-测试源.md';
    fs.copyFileSync(path.join(FIXTURES, 'valid', '2026财经观察：市场综述-环球财经.md'), path.join(temp.root, sourceName));
    const dry = capture();
    assert.equal(main(['migrate', '--root', temp.root, '--dry-run'], dry).exitCode, 0);
    assert.ok(dry.out.includes('dry-run: 1 file(s) would be migrated'));
    assert.ok(fs.existsSync(path.join(temp.root, sourceName)));

    const mig = capture();
    assert.equal(main(['migrate', '--root', temp.root], mig).exitCode, 0);
    assert.ok(mig.out.includes('migrated=1, skipped=0'));
    assert.equal(main(['verify', '--root', temp.root, '--no-frontmatter'], capture()).exitCode, 0);

    const idx = capture();
    assert.equal(main(['index', '--root', temp.root, '--policy', 'incremental'], idx).exitCode, 0);
    assert.ok(idx.out.includes('indexed=1/1'));
    assert.ok(fs.existsSync(path.join(temp.root, 'metadata', 'index-state.json')));
    assert.ok(fs.existsSync(path.join(temp.root, 'metadata', 'article-index.json')));
    assert.ok(fs.existsSync(path.join(temp.root, 'metadata', 'article-index.md')));

    const second = capture();
    assert.equal(main(['index', '--root', temp.root, '--policy', 'incremental'], second).exitCode, 0);
    assert.ok(second.out.includes('reused=1, rebuilt=0'));
  } finally {
    temp.cleanup();
  }
});

test('CLI verify reports failure and non-zero exit code on broken frontmatter', () => {
  const temp = makeTempRoot();
  try {
    const contentDir = path.join(temp.root, 'content', 'articles', '2026');
    fs.mkdirSync(contentDir, { recursive: true });
    fs.copyFileSync(path.join(FIXTURES, 'invalid', '2026热点快报：未闭合-测试源.md'), path.join(contentDir, '2026热点快报：未闭合-测试源.md'));
    const io = capture();
    const result = main(['verify', '--root', temp.root, '--no-frontmatter'], io);
    assert.equal(result.exitCode, 0);
    const withFrontmatter = capture();
    const failed = main(['verify', '--root', temp.root], withFrontmatter);
    assert.equal(failed.exitCode, 1);
    assert.equal(failed.result.frontmatter.issues, 1);
    assert.ok(withFrontmatter.err.includes('FRONTMATTER_UNCLOSED'));
  } finally {
    temp.cleanup();
  }
});
