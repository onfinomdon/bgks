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

function collectMarkdownFiles(directory) {
  let dirents;
  try {
    dirents = fs.readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    throw new MetadataError('CONTENT_UNREADABLE', `Cannot read article directory: ${directory}`, error);
  }
  return dirents
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => entry.name)
    .sort();
}

