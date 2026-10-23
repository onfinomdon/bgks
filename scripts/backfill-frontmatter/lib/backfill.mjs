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

