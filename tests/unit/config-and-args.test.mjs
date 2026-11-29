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

test('loadRuntimeConfig validates shipped config and override boundaries', () => {
  const config = loadRuntimeConfig({ rootDir: ROOT });
  assert.equal(config.year, '2026');
  assert.equal(config.filename.extension, '.md');
  assert.equal(config.commands.index.rebuildPolicy, 'auto');
  assert.equal(resolveRuntimePath(config, 'schema'), path.join(ROOT, 'config', 'metadata-schema.json'));
  const rules = loadCategoryRules(path.join(ROOT, 'config', 'metadata-schema.json'));
  assert.ok(rules.rules.length > 0);
  assert.equal(rules.defaultCategory, '综合资讯');
  assert.equal(rules.delimiter, '---');

  assert.throws(() => loadRuntimeConfig({ rootDir: ROOT, overrides: { year: '26' } }), { code: 'CONFIG_INVALID' });
  assert.throws(() => loadRuntimeConfig({ rootDir: ROOT, overrides: { logging: { level: 'verbose' } } }), { code: 'CONFIG_INVALID' });
  assert.throws(() => loadRuntimeConfig({ rootDir: ROOT, overrides: { filename: { minYear: 2100, maxYear: 1900 } } }), { code: 'CONFIG_INVALID' });
});

test('loadRuntimeConfig rejects malformed config files with CONFIG_INVALID', () => {
  const bad = withTempConfig({ ...baseConfig(), version: 99 });
  try {
    assert.throws(() => loadRuntimeConfig({ rootDir: bad.dir, configPath: bad.configPath }), { code: 'CONFIG_INVALID' });
    assert.throws(() => loadRuntimeConfig({ rootDir: bad.dir, configPath: path.join(bad.dir, 'absent.json') }), { code: 'CONFIG_UNREADABLE' });
  } finally {
    bad.cleanup();
  }
  const traversal = withTempConfig((() => { const c = baseConfig(); c.paths.contentRoot = '../outside'; return c; })());
  try {
    assert.throws(() => loadRuntimeConfig({ rootDir: traversal.dir, configPath: traversal.configPath }), ConfigError);
  } finally {
    traversal.cleanup();
  }
});

test('parseArguments parses commands, options and reports explicit errors', () => {
  assert.deepEqual(parseArguments(['migrate', '--dry-run', '--year', '2025'], COMMANDS), {
    command: 'migrate',
    root: undefined,
    configPath: undefined,
    year: '2025',
    logLevel: undefined,
    help: false,
    dryRun: true,
  });
  assert.equal(parseArguments(['-h'], COMMANDS).help, true);
  assert.equal(parseArguments(['verify', '--help'], COMMANDS).help, true);
  assert.throws(() => parseArguments([], COMMANDS), { code: 'MISSING_COMMAND' });
  assert.throws(() => parseArguments(['unknown'], COMMANDS), { code: 'UNKNOWN_COMMAND' });
  assert.throws(() => parseArguments(['--unknown'], COMMANDS), { code: 'UNKNOWN_OPTION' });
  assert.throws(() => parseArguments(['migrate', '--year'], COMMANDS), { code: 'MISSING_OPTION_VALUE' });
  assert.throws(() => parseArguments(['migrate', '--year', '--dry-run'], COMMANDS), { code: 'MISSING_OPTION_VALUE' });
  const help = renderHelp(COMMANDS, { configPath: 'config/runtime.json', year: '2026' });
  assert.ok(help.includes('Usage:'));
  assert.ok(help.includes('--dry-run'));
  assert.ok(COMMON_OPTIONS.some((option) => option.flag === '--root'));
});
