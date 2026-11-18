import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CoreError } from '../core/errors.mjs';

const CONFIG_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT = path.resolve(CONFIG_DIR, '..', '..');
export const DEFAULT_CONFIG_PATH = 'config/runtime.json';
export const REQUIRED_PATH_KEYS = [
  'contentRoot',
  'manifest',
  'schema',
  'reportJson',
  'reportMarkdown',
  'index',
  'indexMarkdown',
  'indexState',
];
export const INDEX_REBUILD_POLICIES = ['auto', 'full', 'incremental'];
export const LOG_LEVELS = ['silent', 'error', 'warn', 'info', 'debug'];
export const LOG_LEVEL_ORDER = { silent: 0, error: 1, warn: 2, info: 3, debug: 4 };
export const MANIFEST_VERSION = 1;

export class ConfigError extends CoreError {
  constructor(code, message, cause) {
    super(code, message, cause);
    this.name = 'ConfigError';
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Validate a configuration path is relative, safe, and normalized to POSIX separators.
 */
export function assertSafeRelativePath(value, label = 'path') {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new ConfigError('CONFIG_INVALID', `${label} must be a non-empty string`);
  }
  if (path.isAbsolute(value) || /^[A-Za-z]:[\\/]/.test(value)) {
    throw new ConfigError('CONFIG_INVALID', `${label} must be relative to the repository root: ${value}`);
  }
  const normalized = value.replace(/\\/g, '/');
  if (/[\0\r\n]/.test(normalized) || normalized.split('/').some((segment) => segment === '..')) {
    throw new ConfigError('CONFIG_INVALID', `${label} contains unsafe path segments: ${value}`);
  }
  return normalized.replace(/\/+$/, '');
}

function mergeSection(base, override) {
  return isPlainObject(override) ? { ...base, ...override } : base;
}

function normalizeRuntimeConfig(raw, rootDir, configPath) {
  if (!isPlainObject(raw)) {
    throw new ConfigError('CONFIG_INVALID', `Runtime config must be a JSON object: ${configPath}`);
  }
  if (raw.version !== MANIFEST_VERSION) {
    throw new ConfigError('CONFIG_INVALID', `Unsupported runtime config version: ${raw.version}`);
  }
  if (typeof raw.year !== 'string' || !/^\d{4}$/.test(raw.year)) {
    throw new ConfigError('CONFIG_INVALID', 'Runtime config "year" must be a 4-digit string');
  }
  if (!isPlainObject(raw.paths)) {
    throw new ConfigError('CONFIG_INVALID', 'Runtime config "paths" must be an object');
  }
  const paths = {};
  for (const key of REQUIRED_PATH_KEYS) {
    paths[key] = assertSafeRelativePath(raw.paths[key], `paths.${key}`);
  }

  const filenameRules = isPlainObject(raw.filename) ? raw.filename : {};
  const rootPrefix = filenameRules.rootPrefix ?? '{';
  const extension = filenameRules.extension ?? '.md';
  const minYear = filenameRules.minYear ?? 1900;
  const maxYear = filenameRules.maxYear ?? 2100;
  if (typeof rootPrefix !== 'string' || !rootPrefix) {
    throw new ConfigError('CONFIG_INVALID', 'filename.rootPrefix must be a non-empty string');
  }
  if (typeof extension !== 'string' || !extension.startsWith('.') || extension.length < 2) {
    throw new ConfigError('CONFIG_INVALID', 'filename.extension must start with "."');
  }
  if (!Number.isInteger(minYear) || !Number.isInteger(maxYear) || minYear > maxYear) {
    throw new ConfigError('CONFIG_INVALID', 'filename.minYear/maxYear must be ordered integers');
  }

  const logging = isPlainObject(raw.logging) ? raw.logging : {};
  const level = logging.level ?? 'info';
  const prefix = logging.prefix ?? 'bgks';
  if (!LOG_LEVELS.includes(level)) {
    throw new ConfigError('CONFIG_INVALID', `Unsupported log level: ${level}`);
  }
  if (typeof prefix !== 'string') {
    throw new ConfigError('CONFIG_INVALID', 'logging.prefix must be a string');
  }

  const commands = isPlainObject(raw.commands) ? raw.commands : {};
  const indexConfig = isPlainObject(commands.index) ? commands.index : {};
  const rebuildPolicy = indexConfig.rebuildPolicy ?? 'auto';
  if (!INDEX_REBUILD_POLICIES.includes(rebuildPolicy)) {
    throw new ConfigError('CONFIG_INVALID', `Unsupported commands.index.rebuildPolicy: ${rebuildPolicy}`);
  }
  const statePath = assertSafeRelativePath(indexConfig.statePath ?? paths.indexState, 'commands.index.statePath');
  if (indexConfig.includeInvalid !== undefined && typeof indexConfig.includeInvalid !== 'boolean') {
    throw new ConfigError('CONFIG_INVALID', 'commands.index.includeInvalid must be a boolean');
  }
  if (indexConfig.writeMarkdown !== undefined && typeof indexConfig.writeMarkdown !== 'boolean') {
    throw new ConfigError('CONFIG_INVALID', 'commands.index.writeMarkdown must be a boolean');
  }

  return {
    rootDir,
    configPath,
    version: raw.version,
    year: raw.year,
    paths,
    filename: { rootPrefix, extension, minYear, maxYear },
    logging: { level, prefix },
    commands: {
      ...commands,
      index: {
        ...indexConfig,
        includeInvalid: Boolean(indexConfig.includeInvalid),
        rebuildPolicy,
        statePath,
        writeMarkdown: indexConfig.writeMarkdown !== false,
      },
    },
  };
}

/**
 * Load config/runtime.json and apply optional CLI overrides (without mutating the file).
 */
export function loadRuntimeConfig(options = {}) {
  const rootDir = options.rootDir ? path.resolve(options.rootDir) : DEFAULT_ROOT;
  const configPath = path.resolve(rootDir, options.configPath ?? DEFAULT_CONFIG_PATH);
  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (error) {
    throw new ConfigError('CONFIG_UNREADABLE', `Cannot read runtime config: ${configPath}`, error);
  }
  const merged = {
    ...raw,
    paths: mergeSection(raw?.paths, options.overrides?.paths),
    filename: mergeSection(raw?.filename, options.overrides?.filename),
    logging: mergeSection(raw?.logging, options.overrides?.logging),
    commands: mergeSection(raw?.commands, options.overrides?.commands),
  };
  if (options.overrides?.year !== undefined) merged.year = options.overrides.year;
  if (options.overrides?.version !== undefined) merged.version = options.overrides.version;
  return normalizeRuntimeConfig(merged, rootDir, configPath);
}

export function resolveRuntimePath(config, key) {
  if (!Object.prototype.hasOwnProperty.call(config.paths, key)) {
    throw new ConfigError('CONFIG_UNKNOWN_PATH', `Unknown runtime path key: ${key}`);
  }
  return path.resolve(config.rootDir, config.paths[key]);
}

export function articleDirectory(config, year = config.year) {
  if (typeof year !== 'string' || !/^\d{4}$/.test(year)) {
    throw new ConfigError('CONFIG_INVALID_YEAR', `Expected 4-digit year, got: ${year}`);
  }
  return path.resolve(config.rootDir, config.paths.contentRoot, year);
}

/**
 * Read the declarative category rules from the metadata schema (single source of truth).
 */
export function loadCategoryRules(schemaPath) {
  let schema;
  try {
    schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  } catch (error) {
    throw new ConfigError('SCHEMA_UNREADABLE', `Cannot read metadata schema: ${schemaPath}`, error);
  }
  if (!Array.isArray(schema?.['x-category-rules']) || schema['x-category-rules'].length === 0) {
    throw new ConfigError('SCHEMA_INVALID', `Metadata schema lacks x-category-rules: ${schemaPath}`);
  }
  for (const rule of schema['x-category-rules']) {
    if (!isPlainObject(rule) || typeof rule.category !== 'string' || !Array.isArray(rule.keywords)) {
      throw new ConfigError('SCHEMA_INVALID', `Invalid category rule in schema: ${schemaPath}`);
    }
  }
  return {
    rules: schema['x-category-rules'],
    defaultCategory: typeof schema['x-default-category'] === 'string' ? schema['x-default-category'] : '综合资讯',
    delimiter: typeof schema['x-frontmatter-delimiter'] === 'string' ? schema['x-frontmatter-delimiter'] : '---',
  };
}
