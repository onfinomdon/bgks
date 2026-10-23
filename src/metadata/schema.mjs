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

