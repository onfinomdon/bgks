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
