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
export function backfillFrontmatter(rootDir, options = {}) {
  const {
    contentRoot = DEFAULT_CONTENT_ROOT,
    schemaPath,
    dryRun = false,
    mode = 'backfill',
    generatedAt = new Date().toISOString(),
  } = options;
  if (mode !== 'check' && mode !== 'backfill') {
    throw new BackfillError('INVALID_MODE', `Unsupported mode: ${mode}`);
  }

  const schema = loadSchema(schemaPath);
  const absoluteContent = path.resolve(rootDir, contentRoot);
  const filenames = collectMarkdownFiles(absoluteContent);
  const report = createReport(generatedAt);
  report.totalFiles = filenames.length;

  for (const filename of filenames) {
    const relativeFile = `${contentRoot.replace(/\\/g, '/').replace(/\/$/, '')}/${filename}`;
    const filePath = path.join(absoluteContent, filename);

    let content;
    try {
      content = fs.readFileSync(filePath, 'utf8');
    } catch (error) {
      recordIssue(report, { file: relativeFile, issues: ['READ_FAILED'], action: 'none' });
      continue;
    }

    let parsed;
    let derived;
    try {
      parsed = parseFrontmatter(content);
      derived = deriveMetadata(filename, content);
    } catch (error) {
      recordIssue(report, {
        file: relativeFile,
        issues: [error.code ?? 'DERIVE_FAILED'],
        action: 'none',
      });
      continue;
    }

    const schemaViolations = parsed.metadata ? validateMetadata(parsed.metadata, schema) : [];
    const conflicts = parsed.metadata ? findConflicts(parsed.metadata, derived) : [];
    const issues = [
      ...parsed.violations,
      ...schemaViolations,
      ...conflicts.map((conflict) => `${conflict.reason}:${conflict.field}`),
    ];

    if (parsed.metadata === null) {
      if (mode === 'check' || dryRun) {
        recordIssue(report, {
          file: relativeFile,
          issues: ['MISSING_FRONTMATTER', ...issues],
          action: mode === 'check' ? 'none' : 'planned',
        });
        continue;
      }
      const next = serializeFrontmatter(derived, parsed.body);
      fs.writeFileSync(filePath, next, 'utf8');
      report.backfilled += 1;
      report.valid += 1;
      report.categoryCounts[derived.category] = (report.categoryCounts[derived.category] ?? 0) + 1;
      continue;
    }

    if (issues.length === 0) {
      report.unchanged += 1;
      report.valid += 1;
      report.categoryCounts[derived.category] = (report.categoryCounts[derived.category] ?? 0) + 1;
      continue;
    }

    recordIssue(report, {
      file: relativeFile,
      issues,
      action: 'conflict',
    });
  }

  return report;
}

export function writeReports(rootDir, report, options = {}) {
  const jsonPath = path.resolve(rootDir, options.reportJson ?? DEFAULT_REPORT_JSON);
  const mdPath = path.resolve(rootDir, options.reportMarkdown ?? DEFAULT_REPORT_MD);
  fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
  fs.mkdirSync(path.dirname(mdPath), { recursive: true });
  fs.writeFileSync(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  fs.writeFileSync(mdPath, renderReportMarkdown(report), 'utf8');
  return { jsonPath, mdPath };
}
