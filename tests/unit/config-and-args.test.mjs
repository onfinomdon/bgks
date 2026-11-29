import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertSafeRelativePath,
  loadRuntimeConfig,
  loadCategoryRules,
  resolveRuntimePath,
  ConfigError,
} from '../../src/config/runtime.mjs';
import { parseArguments, renderHelp, COMMON_OPTIONS } from '../../src/core/args.mjs';
import { CoreError, NormalizationError, MetadataError } from '../../src/core/errors.mjs';
import { createLogger, formatLogLine } from '../../src/core/logger.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const COMMANDS = {
  migrate: { description: 'Migrate', options: [{ flag: '--dry-run', key: 'dryRun', value: false, description: 'Preview' }] },
  verify: { description: 'Verify', options: [] },
};

function withTempConfig(raw) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bgks-config-'));
  const configPath = path.join(dir, 'runtime.json');
  fs.writeFileSync(configPath, `${JSON.stringify(raw, null, 2)}\n`, 'utf8');
  return { dir, configPath, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

function baseConfig() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'config', 'runtime.json'), 'utf8'));
}

test('assertSafeRelativePath normalizes separators and rejects traversal/absolute paths', () => {
  assert.equal(assertSafeRelativePath('content\\articles/2026/'), 'content/articles/2026');
  assert.equal(assertSafeRelativePath('metadata/index-state.json'), 'metadata/index-state.json');
  assert.throws(() => assertSafeRelativePath(''), { code: 'CONFIG_INVALID' });
  assert.throws(() => assertSafeRelativePath(null), { code: 'CONFIG_INVALID' });
  assert.throws(() => assertSafeRelativePath('/etc/passwd'), { code: 'CONFIG_INVALID' });
  assert.throws(() => assertSafeRelativePath('C:\\Windows\\system32'), { code: 'CONFIG_INVALID' });
  assert.throws(() => assertSafeRelativePath('../outside'), { code: 'CONFIG_INVALID' });
  assert.throws(() => assertSafeRelativePath('content/../escape'), { code: 'CONFIG_INVALID' });
  assert.throws(() => assertSafeRelativePath('content\0bad'), { code: 'CONFIG_INVALID' });
});
