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

export function backfillFrontmatter(rootDir, options = {}) {
  const {
    contentRoot = DEFAULT_CONTENT_ROOT,
    schemaPath,
    dryRun = false,
    mode = 'backfill',
    generatedAt = new Date().toISOString(),
    categoryRules = [],
    defaultCategory = '综合资讯',
    delimiter = '---',
    titleSeparator = '✅',
    extension = '.md',
    minYear = 1900,
    maxYear = 2100,
  } = options;
  if (mode !== 'check' && mode !== 'backfill') {
    throw new MetadataError('INVALID_MODE', `Unsupported mode: ${mode}`);
  }
  if (!schemaPath) {
    throw new MetadataError('SCHEMA_MISSING', 'A metadata schema path is required');
  }

  const schema = loadSchema(schemaPath);
  const absoluteContent = path.resolve(rootDir, contentRoot);
  const filenames = collectMarkdownFiles(absoluteContent);
  const report = createReport(generatedAt);
  report.totalFiles = filenames.length;
  const relativeRoot = contentRoot.replace(/\\/g, '/').replace(/\/+$/, '');
  const parseOptions = { delimiter, titleSeparator, extension, minYear, maxYear, categoryRules, defaultCategory };

  for (const filename of filenames) {
    const relativeFile = `${relativeRoot}/${filename}`;
    const filePath = path.join(absoluteContent, filename);

    let content;
    try {
      content = fs.readFileSync(filePath, 'utf8');
    } catch {
      recordIssue(report, { file: relativeFile, issues: ['READ_FAILED'], action: 'none' });
      continue;
    }

    let parsed;
    let derived;
    try {
      parsed = parseFrontmatter(content, parseOptions);
      derived = deriveMetadata(filename, content, parseOptions);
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
      const next = serializeFrontmatter(derived, parsed.body, parseOptions);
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

    recordIssue(report, { file: relativeFile, issues, action: 'conflict' });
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

export { createReport, recordIssue, renderReportMarkdown, summarizeFields };
