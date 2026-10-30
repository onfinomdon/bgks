import path from 'node:path';
import { NormalizationError } from './errors.mjs';

export const DEFAULT_ROOT_PREFIX = '{';
export const DEFAULT_MARKDOWN_EXT = '.md';
export const DEFAULT_MIN_YEAR = 1900;
export const DEFAULT_MAX_YEAR = 2100;
const INVALID_NAME_CHARS = /[\\/\0\r\n\t]/;

/**
 * Pure filename normalization: strips leading stray braces and validates safety.
 */
export function normalizeFilename(filename, options = {}) {
  const {
    rootPrefix = DEFAULT_ROOT_PREFIX,
    extension = DEFAULT_MARKDOWN_EXT,
  } = options;

  if (typeof filename !== 'string' || filename.length === 0) {
    throw new NormalizationError('INVALID_FILENAME', 'Filename must be a non-empty string');
  }
  if (INVALID_NAME_CHARS.test(filename)) {
    throw new NormalizationError('INVALID_FILENAME', `Filename contains unsafe path characters: ${filename}`);
  }
  if (filename === '.' || filename === '..' || filename.includes('..')) {
    throw new NormalizationError('INVALID_FILENAME', `Filename contains parent-directory traversal: ${filename}`);
  }
  if (!filename.endsWith(extension)) {
    throw new NormalizationError('UNSUPPORTED_EXTENSION', `Expected a ${extension} file: ${filename}`);
  }

  const prefix = rootPrefix.length > 1 ? `(?:${rootPrefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})+` : rootPrefix;
  const cleaned = filename.replace(new RegExp(`^${prefix}`), '');
  if (cleaned.length <= extension.length) {
    throw new NormalizationError('EMPTY_STEM', `Filename has no stem after cleanup: ${filename}`);
  }
  return cleaned;
}

/**
 * Extract and range-check the 4-digit year prefix.
 */
export function extractYear(normalizedFilename, options = {}) {
  const { minYear = DEFAULT_MIN_YEAR, maxYear = DEFAULT_MAX_YEAR } = options;
  const match = /^(\d{4})(?=[^\d]|$)/.exec(normalizedFilename);
  if (!match) {
    throw new NormalizationError('MISSING_YEAR', `Filename lacks a 4-digit year prefix: ${normalizedFilename}`);
  }
  const year = Number(match[1]);
  if (year < minYear || year > maxYear) {
    throw new NormalizationError('INVALID_YEAR', `Year out of supported range: ${match[1]}`);
  }
  return match[1];
}

export function toPosixPath(relativePath) {
  return relativePath.split(path.sep).join('/');
}

export function buildTargetPath(year, normalizedFilename, contentRoot = 'content/articles') {
  return toPosixPath(path.posix.join(contentRoot.replace(/\\/g, '/').replace(/\/+$/, ''), year, normalizedFilename));
}

/**
 * Resolve a source filename into its normalized target path and derived fields.
 */
export function planRename(sourceName, options = {}) {
  const rules = {
    rootPrefix: options.rootPrefix ?? DEFAULT_ROOT_PREFIX,
    extension: options.extension ?? DEFAULT_MARKDOWN_EXT,
    minYear: options.minYear ?? DEFAULT_MIN_YEAR,
    maxYear: options.maxYear ?? DEFAULT_MAX_YEAR,
  };
  const contentRoot = options.contentRoot ?? 'content/articles';
  const targetName = normalizeFilename(sourceName, rules);
  const year = extractYear(targetName, rules);
  return {
    sourceName,
    targetName,
    year,
    target: buildTargetPath(year, targetName, contentRoot),
  };
}
