import fs from 'node:fs';
import path from 'node:path';
import {
  deriveMetadata,
  findConflicts,
  parseFrontmatter,
  serializeFrontmatter,
} from '../../../src/metadata/core.mjs';
import { loadSchema, validateMetadata } from '../../../src/metadata/schema.mjs';
import { createReport, recordIssue, renderReportMarkdown } from '../../../src/metadata/report.mjs';

export const DEFAULT_CONTENT_ROOT = 'content/articles/2026';
export const DEFAULT_REPORT_JSON = 'metadata/frontmatter-report.json';
export const DEFAULT_REPORT_MD = 'metadata/frontmatter-report.md';

export class BackfillError extends Error {
  constructor(code, message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'BackfillError';
    this.code = code;
  }
}

function collectMarkdownFiles(directory) {
  let dirents;
  try {
    dirents = fs.readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    throw new BackfillError('CONTENT_UNREADABLE', `Cannot read article directory: ${directory}`, error);
  }
  return dirents
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => entry.name)
    .sort();
}

/**
 * Inspect or backfill frontmatter for every Markdown article under a content root.
 *
 * modes:
 *  - 'check': read-only validation, records missing fields and conflicts
 *  - 'backfill': writes canonical frontmatter for documents missing it;
 *    reports but never overwrites existing frontmatter that conflicts
 */
