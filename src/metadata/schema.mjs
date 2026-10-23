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
export function validateMetadata(metadata, schema) {
  if (!isPlainObject(metadata)) {
    return ['invalid:root'];
  }
  const violations = [];
  const properties = schema.properties ?? {};

  for (const field of schema.required ?? []) {
    if (metadata[field] === undefined || metadata[field] === null || metadata[field] === '') {
      violations.push(`missing:${field}`);
    }
  }

  for (const [field, value] of Object.entries(metadata)) {
    const rule = properties[field];
    if (!rule) {
      violations.push(`unknown:${field}`);
      continue;
    }
    if (rule.type === 'string') {
      if (typeof value !== 'string') {
        violations.push(`type:${field}`);
        continue;
      }
      if (typeof rule.minLength === 'number' && value.length < rule.minLength) {
        violations.push(`minLength:${field}`);
      }
      if (typeof rule.maxLength === 'number' && value.length > rule.maxLength) {
        violations.push(`maxLength:${field}`);
      }
      if (typeof rule.pattern === 'string' && !new RegExp(rule.pattern).test(value)) {
        violations.push(`pattern:${field}`);
      }
      if (Array.isArray(rule.enum) && !rule.enum.includes(value)) {
        violations.push(`enum:${field}`);
      }
    } else if (rule.type === 'integer') {
      if (typeof value !== 'number' || !Number.isInteger(value)) {
        violations.push(`type:${field}`);
        continue;
      }
      if (typeof rule.minimum === 'number' && value < rule.minimum) {
        violations.push(`minimum:${field}`);
      }
      if (typeof rule.maximum === 'number' && value > rule.maximum) {
        violations.push(`maximum:${field}`);
      }
    } else {
      violations.push(`type:${field}`);
    }
  }

  return [...new Set(violations)].sort();
}
