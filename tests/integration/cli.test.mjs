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
