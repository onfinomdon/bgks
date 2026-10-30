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

