import crypto from 'node:crypto';
import { MetadataError } from './errors.mjs';

export const DEFAULT_FRONTMATTER_DELIMITER = '---';
export const DEFAULT_TITLE_SEPARATOR = '✅';
const FRONTMATTER_LINE = /^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/;
const SLUG_PATTERN = /^y\d{4}-[a-f0-9]{12}$/;
const CHECKSUM_PATTERN = /^[a-f0-9]{64}$/;

export function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

export function normalizeBody(body) {
  return body.replace(/\r\n/g, '\n');
}

export function computeChecksum(body) {
  return sha256(normalizeBody(body));
}

export function computeSlug(filenameStem, publishedYear) {
  return `y${publishedYear}-${sha256(filenameStem).slice(0, 12)}`;
}

export function isCanonicalChecksum(value) {
  return typeof value === 'string' && CHECKSUM_PATTERN.test(value);
}

export function isCanonicalSlug(value) {
  return typeof value === 'string' && SLUG_PATTERN.test(value);
}

function unquote(value) {
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  return value;
}

/**
 * Parse a Markdown document into optional frontmatter metadata and body text.
 * Preserves the original line endings of the body; supports CRLF and LF.
 */
export function parseFrontmatter(content, options = {}) {
  const delimiter = options.delimiter ?? DEFAULT_FRONTMATTER_DELIMITER;
  if (typeof content !== 'string') {
    throw new MetadataError('CONTENT_INVALID', 'Document content must be a string');
  }
  if (typeof delimiter !== 'string' || !delimiter) {
    throw new MetadataError('INVALID_DELIMITER', 'Frontmatter delimiter must be a non-empty string');
  }
  const normalized = content.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  if (lines[0].trim() !== delimiter) {
    return { metadata: null, body: content, violations: [] };
  }

  const closeIndex = lines.findIndex((line, index) => index > 0 && line.trim() === delimiter);
  if (closeIndex === -1) {
    throw new MetadataError('FRONTMATTER_UNCLOSED', `Frontmatter is missing its closing "${delimiter}" delimiter`);
  }

  const metadata = {};
  const violations = [];
  for (let i = 1; i < closeIndex; i += 1) {
    const line = lines[i];
    if (line.trim() === '') continue;
    const match = FRONTMATTER_LINE.exec(line);
    if (!match) {
      violations.push(`malformed-line:${i + 1}`);
      continue;
    }
    const [, key, rawValue] = match;
    if (Object.prototype.hasOwnProperty.call(metadata, key)) {
      violations.push(`duplicate:${key}`);
      continue;
    }
    const trimmed = rawValue.trim();
    if (trimmed !== '') {
      metadata[key] = unquote(trimmed);
    }
  }

  const bodyLineCount = lines.length - (closeIndex + 1);
  let body = lines.slice(closeIndex + 1).join('\n');
  if (content.includes('\r\n') && bodyLineCount > 0) {
    body = body.replace(/\n/g, '\r\n');
  }
  return { metadata, body, violations };
}

export function serializeFrontmatter(metadata, body, options = {}) {
  const delimiter = options.delimiter ?? DEFAULT_FRONTMATTER_DELIMITER;
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw new MetadataError('METADATA_INVALID', 'Frontmatter metadata must be an object');
  }
  if (typeof body !== 'string') {
    throw new MetadataError('CONTENT_INVALID', 'Document body must be a string');
  }
  const lines = [delimiter];
  for (const [key, value] of Object.entries(metadata)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      throw new MetadataError('METADATA_INVALID', `Invalid frontmatter key: ${key}`);
    }
    lines.push(`${key}: ${String(value)}`);
  }
  lines.push(delimiter);
  const header = `${lines.join('\n')}\n`;
  return body.includes('\r\n') ? `${header.replace(/\n/g, '\r\n')}${body}` : `${header}${body}`;
}

export function extractFilenameFields(filename, options = {}) {
  const extension = options.extension ?? DEFAULT_MARKDOWN_EXT;
  const minYear = options.minYear ?? 1900;
  const maxYear = options.maxYear ?? 2100;
  if (typeof filename !== 'string' || !filename.endsWith(extension)) {
    throw new MetadataError('INVALID_FILENAME', `Expected a ${extension} filename: ${filename}`);
  }
  const stem = filename.slice(0, -extension.length);
  const yearMatch = /^(\d{4})/.exec(stem);
  if (!yearMatch) {
    throw new MetadataError('MISSING_YEAR', `Filename lacks a 4-digit year prefix: ${filename}`);
  }
  const year = Number(yearMatch[1]);
  if (year < minYear || year > maxYear) {
    throw new MetadataError('INVALID_YEAR', `Year out of supported range: ${yearMatch[1]}`);
  }
  const dashIndex = stem.lastIndexOf('-');
  if (dashIndex < 0) {
    throw new MetadataError('MISSING_SOURCE', `Filename lacks a "-<source>" suffix: ${filename}`);
  }
  const source = stem.slice(dashIndex + 1).trim();
  if (!source) {
    throw new MetadataError('MISSING_SOURCE', `Filename has an empty source suffix: ${filename}`);
  }
  return {
    stem,
    publishedYear: year,
    source,
    slug: computeSlug(stem, year),
  };
}

export function extractTitle(body, options = {}) {
  const separator = options.titleSeparator ?? DEFAULT_TITLE_SEPARATOR;
  const firstLine = normalizeBody(body).split('\n')[0] ?? '';
  const title = firstLine.split(separator)[0].trim();
  if (!title) {
    throw new MetadataError('MISSING_TITLE', `First body line has no title before the "${separator}" separator`);
  }
  return title;
}

export function classifyCategory(titleOrFilename, rules = [], defaultCategory = '综合资讯') {
  const text = String(titleOrFilename ?? '');
  for (const rule of rules) {
    if (Array.isArray(rule.keywords) && rule.keywords.some((keyword) => text.includes(keyword))) {
      return rule.category;
    }
  }
  return defaultCategory;
}

export function deriveMetadata(filename, content, options = {}) {
  const file = extractFilenameFields(filename, options);
  const { body } = parseFrontmatter(content, options);
  const title = extractTitle(body, options);
  return {
    title,
    source: file.source,
    category: classifyCategory(`${filename} ${title}`, options.categoryRules ?? [], options.defaultCategory ?? '综合资讯'),
    published_year: file.publishedYear,
    slug: file.slug,
    checksum: computeChecksum(body),
    status: options.status ?? 'published',
  };
}

/**
 * Compare declared metadata against derived values; return conflict entries.
 */
export function findConflicts(metadata, derived) {
  const conflicts = [];
  if (!metadata || typeof metadata !== 'object') {
    return [{ field: '*', expected: null, actual: null, reason: 'MISSING_FRONTMATTER' }];
  }
  for (const [field, expected] of Object.entries(derived)) {
    if (metadata[field] === undefined || metadata[field] === null || metadata[field] === '') {
      conflicts.push({ field, expected, actual: metadata[field] ?? null, reason: 'MISSING_FIELD' });
    } else if (metadata[field] !== expected) {
      conflicts.push({ field, expected, actual: metadata[field], reason: 'VALUE_MISMATCH' });
    }
  }
  return conflicts;
}
