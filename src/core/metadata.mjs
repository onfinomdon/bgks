import fs from 'node:fs';
import path from 'node:path';
import { MetadataError } from './errors.mjs';
import { deriveMetadata, findConflicts, parseFrontmatter, serializeFrontmatter } from './markdown.mjs';
import { createReport, recordIssue, renderReportMarkdown, summarizeFields } from './report.mjs';

export const DEFAULT_CONTENT_ROOT = 'content/articles/2026';
export const DEFAULT_REPORT_JSON = 'metadata/frontmatter-report.json';
export const DEFAULT_REPORT_MD = 'metadata/frontmatter-report.md';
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

export function loadSchema(schemaPath) {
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

