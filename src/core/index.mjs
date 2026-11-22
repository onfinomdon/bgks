import fs from 'node:fs';
import path from 'node:path';
import { CoreError } from './errors.mjs';
import { sha256, computeChecksum, parseFrontmatter, deriveMetadata, findConflicts, isCanonicalSlug, isCanonicalChecksum } from './markdown.mjs';
import { loadSchema, validateMetadata } from './metadata.mjs';

export const INDEX_VERSION = 2;
export const INDEX_STATE_VERSION = 1;
export const DEFAULT_REBUILD_POLICY = 'auto';
export const REBUILD_POLICIES = ['auto', 'full', 'incremental'];
export const DEFAULT_STATE_PATH = 'metadata/index-state.json';

export function collectArticles(contentRoot, extension = '.md') {
  let dirents;
  try {
    dirents = fs.readdirSync(contentRoot, { withFileTypes: true });
  } catch (error) {
    throw new CoreError('CONTENT_UNREADABLE', `Cannot read article directory: ${contentRoot}`, error);
  }
  return dirents
    .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/**
 * Build a reusable article index (slug -> entry) from validated frontmatter.
 * Documents with invalid or missing metadata are reported rather than crashing the build.
 */
export function buildArticleIndex(rootDir, options = {}) {
  const {
    contentRoot,
    schemaPath,
    generatedAt = new Date().toISOString(),
    includeInvalid = false,
    categoryRules = [],
    defaultCategory = '综合资讯',
    delimiter = '---',
    titleSeparator = '✅',
    extension = '.md',
    minYear = 1900,
    maxYear = 2100,
  } = options;
  if (!contentRoot || !schemaPath) {
    throw new CoreError('INDEX_CONFIG_MISSING', 'contentRoot and schemaPath are required to build the index');
  }
  const schema = loadSchema(schemaPath);
  const absoluteContent = path.resolve(rootDir, contentRoot);
  const filenames = collectArticles(absoluteContent, extension);
  const relativeRoot = contentRoot.replace(/\\/g, '/').replace(/\/+$/, '');
  const parseOptions = { delimiter, titleSeparator, extension, minYear, maxYear, categoryRules, defaultCategory };

  const entries = [];
  const bySlug = new Map();
  const byCategory = {};
  const issues = [];
  const seenSlugs = new Set();

  for (const filename of filenames) {
    const file = `${relativeRoot}/${filename}`;
    let content;
    try {
      content = fs.readFileSync(path.join(absoluteContent, filename), 'utf8');
    } catch (error) {
      issues.push({ file, issues: ['READ_FAILED'] });
      continue;
    }

    let parsed;
    let derived;
    try {
      parsed = parseFrontmatter(content, parseOptions);
      derived = deriveMetadata(filename, content, parseOptions);
    } catch (error) {
      issues.push({ file, issues: [error.code ?? 'DERIVE_FAILED'] });
      continue;
    }

    const violations = parsed.metadata
      ? [...parsed.violations, ...validateMetadata(parsed.metadata, schema)]
      : ['MISSING_FRONTMATTER'];
    const conflicts = parsed.metadata
      ? findConflicts(parsed.metadata, derived).map((conflict) => `${conflict.reason}:${conflict.field}`)
      : [];
    const fileIssues = [...new Set([...violations, ...conflicts])];
    if (fileIssues.length > 0) {
      issues.push({ file, issues: fileIssues });
      if (!includeInvalid) continue;
    }

    const slug = parsed.metadata?.slug ?? derived.slug;
    if (seenSlugs.has(slug)) {
      issues.push({ file, issues: ['DUPLICATE_SLUG'] });
      if (!includeInvalid) continue;
    }
    seenSlugs.add(slug);

    const category = parsed.metadata?.category ?? derived.category;
    const entry = {
      slug,
      file,
      title: parsed.metadata?.title ?? derived.title,
      source: parsed.metadata?.source ?? derived.source,
      category,
      published_year: parsed.metadata?.published_year ?? derived.published_year,
      checksum: parsed.metadata?.checksum ?? derived.checksum,
      status: parsed.metadata?.status ?? derived.status,
    };
    bySlug.set(slug, entry);
    byCategory[category] = (byCategory[category] ?? 0) + 1;
    entries.push(entry);
  }

  entries.sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  return {
    version: INDEX_VERSION,
    generatedAt,
    contentRoot: relativeRoot,
    totalFiles: filenames.length,
    indexed: entries.length,
    issues,
    byCategory,
    entries,
  };
}

export function writeIndex(rootDir, index, indexPath) {
  if (!indexPath) {
    throw new CoreError('INDEX_CONFIG_MISSING', 'An index output path is required');
  }
  const absolutePath = path.resolve(rootDir, indexPath);
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
  fs.writeFileSync(absolutePath, `${JSON.stringify(index, null, 2)}\n`, 'utf8');
  return absolutePath;
}
