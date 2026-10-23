import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_SCHEMA_PATH = path.resolve(SCRIPT_DIR, '..', '..', 'config', 'metadata-schema.json');

export const FRONTMATTER_DELIMITER = '---';
export const REQUIRED_FIELDS = [
  'title',
  'source',
  'category',
  'published_year',
  'slug',
  'checksum',
  'status',
];

export const ALLOWED_STATUSES = ['draft', 'published', 'needs-review'];

export class MetadataError extends Error {
  constructor(code, message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'MetadataError';
    this.code = code;
  }
}

export function loadSchema(schemaPath = DEFAULT_SCHEMA_PATH) {
  let schema;
  try {
    schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  } catch (error) {
    throw new MetadataError('SCHEMA_UNREADABLE', `Cannot read metadata schema: ${schemaPath}`, error);
  }
  if (!schema || typeof schema !== 'object' || !Array.isArray(schema.required)) {
    throw new MetadataError('SCHEMA_INVALID', `Metadata schema is invalid: ${schemaPath}`);
  }
  return schema;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Validate metadata against the declarative JSON schema (draft 2020-12 subset)
 * and the project's slug/checksum formula extensions.
 * Returns a sorted list of violation codes such as "missing:title" or "invalid:slug".
 */
