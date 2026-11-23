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
 * Extract links, images and bare URLs from Markdown body text, ignoring fenced code blocks.
 * Returns a deterministic, sorted list of { kind, target, external }.
 */
export function extractReferences(body) {
  const linkPattern = /(!?)\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  const bareUrlPattern = /https?:\/\/[^\s<>"')\]]+/g;
  const found = new Set();
  const lines = String(body ?? '').replace(/\r\n/g, '\n').split('\n');
  let inFence = false;

  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    for (const match of line.matchAll(linkPattern)) {
      const kind = match[1] ? 'image' : 'link';
      const target = match[3].trim();
      if (target) found.add(`${kind}\0${target}`);
    }
    for (const match of line.matchAll(bareUrlPattern)) {
      found.add(`url\0${match[0]}`);
    }
  }

  return [...found]
    .sort()
    .map((key) => {
      const [kind, target] = key.split('\0');
      return { kind, target, external: /^[a-z][a-z\d+.-]*:/i.test(target) || target.startsWith('//') };
    });
}

export function sortCountMap(counts) {
  const sorted = {};
  for (const key of Object.keys(counts).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    sorted[key] = counts[key];
  }
  return sorted;
}

export function toPublicIndex(index) {
  return {
    version: index.version,
    generatedAt: index.generatedAt,
    contentRoot: index.contentRoot,
    totalFiles: index.totalFiles,
    indexed: index.indexed,
    byCategory: sortCountMap(index.byCategory ?? {}),
    bySource: sortCountMap(index.bySource ?? {}),
    duplicateTitles: index.duplicateTitles ?? [],
    brokenReferences: index.brokenReferences ?? [],
    issues: index.issues ?? [],
    entries: index.entries ?? [],
    ...(index.rebuild ? { rebuild: index.rebuild } : {}),
  };
}

function byFileOrder(a, b) {
  return a.file < b.file ? -1 : a.file > b.file ? 1 : 0;
}

function bySlugOrder(a, b) {
  return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
}

/**
 * Parse and validate a single Markdown document into an index entry, or an issue record.
 */
export function analyzeDocument({ filename, relativeFile, content, schema, parseOptions, includeInvalid }) {
  let parsed;
  let derived;
  try {
    parsed = parseFrontmatter(content, parseOptions);
    derived = deriveMetadata(filename, content, parseOptions);
  } catch (error) {
    return { entry: null, issues: [error.code ?? 'DERIVE_FAILED'] };
  }

  const violations = parsed.metadata
    ? [...parsed.violations, ...validateMetadata(parsed.metadata, schema)]
    : ['MISSING_FRONTMATTER'];
  const conflicts = parsed.metadata
    ? findConflicts(parsed.metadata, derived).map((conflict) => `${conflict.reason}:${conflict.field}`)
    : [];
  const issues = [...new Set([...violations, ...conflicts])];
  if (issues.length > 0 && !includeInvalid) {
    return { entry: null, issues };
  }

  const slug = typeof parsed.metadata?.slug === 'string' ? parsed.metadata.slug.trim() : derived.slug;
  const title = String(parsed.metadata?.title ?? derived.title).trim();
  const category = String(parsed.metadata?.category ?? derived.category);
  const checksum = String(parsed.metadata?.checksum ?? derived.checksum);
  if (!isCanonicalSlug(slug)) issues.push('INVALID_SLUG_FORMAT');
  if (!isCanonicalChecksum(checksum)) issues.push('INVALID_CHECKSUM_FORMAT');

  const references = extractReferences(parsed.body);
  const brokenReferences = references.filter((ref) => !ref.external);
  if (brokenReferences.length > 0) issues.push('BROKEN_REFERENCE');

  return {
    entry: {
      slug,
      file: relativeFile,
      title,
      source: String(parsed.metadata?.source ?? derived.source),
      category,
      published_year: parsed.metadata?.published_year ?? derived.published_year,
      checksum: computeChecksum(parsed.body),
      status: String(parsed.metadata?.status ?? derived.status),
      references,
      brokenReferences,
      duplicateTitle: false,
    },
    issues: [...new Set(issues)],
  };
}

/**
 * Assemble the deterministic public index from per-document parse results.
 * Duplicate titles, slugs and broken references are resolved in stable file order.
 */
export function assembleIndex({ rootDir, relativeRoot, generatedAt, records, rebuildMode, reused = 0, rebuilt = 0 }) {
  const entries = [];
  const byCategory = {};
  const bySource = {};
  const issues = [];
  const duplicateTitles = [];
  const brokenReferences = [];
  const seenTitles = new Map();
  const seenSlugs = new Set();

  for (const record of records) {
    const file = record.file;
    const issuesForFile = [...(record.issues ?? [])];
    if (!record.entry) {
      issues.push({ file, issues: issuesForFile });
      continue;
    }

    const entry = { ...record.entry, duplicateTitle: false };
    const previousTitleFile = seenTitles.get(entry.title);
    if (previousTitleFile !== undefined) {
      entry.duplicateTitle = true;
      issuesForFile.push('DUPLICATE_TITLE');
      duplicateTitles.push({ file, title: entry.title, slug: entry.slug, firstSeen: previousTitleFile });
    } else {
      seenTitles.set(entry.title, file);
    }

    if (seenSlugs.has(entry.slug)) {
      issuesForFile.push('DUPLICATE_SLUG');
    } else {
      seenSlugs.add(entry.slug);
      byCategory[entry.category] = (byCategory[entry.category] ?? 0) + 1;
      bySource[entry.source] = (bySource[entry.source] ?? 0) + 1;
      entries.push(entry);
    }

    if (entry.brokenReferences?.length > 0) {
      brokenReferences.push({ file, references: entry.brokenReferences });
    }
    if (issuesForFile.length > 0) {
      issues.push({ file, issues: [...new Set(issuesForFile)] });
    }
  }

  entries.sort(bySlugOrder);
  issues.sort(byFileOrder);
  duplicateTitles.sort(byFileOrder);
  brokenReferences.sort(byFileOrder);

  return toPublicIndex({
    version: INDEX_VERSION,
    generatedAt,
    contentRoot: relativeRoot,
    totalFiles: records.length,
    indexed: entries.length,
    byCategory,
    bySource,
    duplicateTitles,
    brokenReferences,
    issues,
    entries,
    rebuild: { mode: rebuildMode, reused, rebuilt, total: records.length },
  });
}

function readContent(rootDir, file) {
  try {
    return fs.readFileSync(path.resolve(rootDir, file), 'utf8');
  } catch (error) {
    throw new CoreError('READ_FAILED', `Cannot read article: ${file}`, error);
  }
}

function makeState({ statePath, relativeRoot, policy, generatedAt, records, index }) {
  return {
    version: INDEX_STATE_VERSION,
    contentRoot: relativeRoot,
    rebuildPolicy: policy,
    generatedAt,
    documents: records.map((record) => ({
      file: record.file,
      checksum: record.checksum,
      entry: record.entry ? { ...record.entry, duplicateTitle: false } : null,
      issues: record.issues ?? [],
    })),
    byCategory: index.byCategory,
    bySource: index.bySource,
    statePath: path.basename(statePath),
  };
}

export function readJsonFile(absolutePath) {
  try {
    return JSON.parse(fs.readFileSync(absolutePath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw new CoreError('INDEX_STATE_UNREADABLE', `Cannot read index state: ${absolutePath}`, error);
  }
}

/**
 * Validate a state file against the current corpus and build options.
 * Returns null when the state is missing, malformed or out of date.
 */
export function loadValidState(rootDir, state, relativeRoot, options = {}) {
  if (!state || state.version !== INDEX_STATE_VERSION || state.contentRoot !== relativeRoot) return null;
  if (!Array.isArray(state.documents)) return null;
  if (state.includeInvalid !== undefined && state.includeInvalid !== Boolean(options.includeInvalid)) return null;
  if (state.rebuildPolicy === 'full') return null;

  const filenames = collectArticles(path.resolve(rootDir, relativeRoot), options.extension ?? '.md');
  const currentFiles = filenames.map((name) => `${relativeRoot}/${name}`);
  if (state.documents.length !== currentFiles.length) return null;
  const byFile = new Map(state.documents.map((doc) => [doc.file, doc]));
  for (const file of currentFiles) {
    const cached = byFile.get(file);
    if (!cached || typeof cached.checksum !== 'string' || !cached.checksum) return null;
    if (sha256(readContent(rootDir, file)) !== cached.checksum) return null;
  }
  return { byFile, order: currentFiles };
}

/**
 * Build a full deterministic index from validated frontmatter (no state reuse).
 * Exposed for callers that need a self-contained build without writing state.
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
  const relativeRoot = contentRoot.replace(/\\/g, '/').replace(/\/+$/, '');
  const parseOptions = { delimiter, titleSeparator, extension, minYear, maxYear, categoryRules, defaultCategory };
  const filenames = collectArticles(path.resolve(rootDir, relativeRoot), extension);

  const records = filenames.map((filename) => {
    const file = `${relativeRoot}/${filename}`;
    const content = readContent(rootDir, file);
    const result = analyzeDocument({
      filename,
      relativeFile: file,
      content,
      schema,
      parseOptions,
      includeInvalid,
    });
    return { file, checksum: sha256(content), ...result };
  });

  return assembleIndex({
    rootDir,
    relativeRoot,
    generatedAt,
    records,
    rebuildMode: 'full',
    reused: 0,
    rebuilt: records.length,
  });
}

/**
 * Checksum-based incremental index builder.
 * - `auto`: reuse cached results when all file checksums match, otherwise rebuild only changed files.
 * - `incremental`: same, but fail with INDEX_STATE_STALE when no valid state exists.
 * - `full`: ignore state and parse every document.
 */
export function buildIncrementalIndex(rootDir, options = {}) {
  const {
    policy = DEFAULT_REBUILD_POLICY,
    statePath = DEFAULT_STATE_PATH,
    generatedAt = new Date().toISOString(),
    contentRoot,
    schemaPath,
    includeInvalid = false,
    extension = '.md',
    ...rest
  } = options;
  if (!REBUILD_POLICIES.includes(policy)) {
    throw new CoreError('INDEX_INVALID_POLICY', `Unsupported index rebuild policy: ${policy}`);
  }
  if (!contentRoot || !schemaPath) {
    throw new CoreError('INDEX_CONFIG_MISSING', 'contentRoot and schemaPath are required to build the index');
  }
  const relativeRoot = contentRoot.replace(/\\/g, '/').replace(/\/+$/, '');
  const absoluteState = path.resolve(rootDir, statePath);
  const state = readJsonFile(absoluteState);
  const validState = policy === 'full' ? null : loadValidState(rootDir, state, relativeRoot, { includeInvalid, extension });

  if (policy === 'incremental' && !validState) {
    throw new CoreError('INDEX_STATE_STALE', `Incremental rebuild requires a valid state file: ${statePath}`);
  }

  if (validState) {
    const records = validState.order.map((file) => {
      const cached = validState.byFile.get(file);
      return {
        file,
        checksum: cached.checksum,
        entry: cached.entry ? { ...cached.entry } : null,
        issues: cached.issues ?? [],
      };
    });
    const index = assembleIndex({
      rootDir,
      relativeRoot,
      generatedAt,
      records,
      rebuildMode: 'incremental',
      reused: records.length,
      rebuilt: 0,
    });
    return { index, state: makeState({ statePath, relativeRoot, policy, generatedAt, records, index }), statePath: absoluteState };
  }

  const schema = loadSchema(schemaPath);
  const parseOptions = {
    delimiter: rest.delimiter ?? '---',
    titleSeparator: rest.titleSeparator ?? '✅',
    extension,
    minYear: rest.minYear ?? 1900,
    maxYear: rest.maxYear ?? 2100,
    categoryRules: rest.categoryRules ?? [],
    defaultCategory: rest.defaultCategory ?? '综合资讯',
  };
  const previous = state?.version === INDEX_STATE_VERSION && state.contentRoot === relativeRoot
    ? new Map((state.documents ?? []).map((doc) => [doc.file, doc]))
    : new Map();
  const filenames = collectArticles(path.resolve(rootDir, relativeRoot), extension);
  const records = [];
  let reused = 0;
  let rebuilt = 0;

  for (const filename of filenames) {
    const file = `${relativeRoot}/${filename}`;
    const content = readContent(rootDir, file);
    const checksum = sha256(content);
    const cached = previous.get(file);
    if (cached && cached.checksum === checksum && (cached.entry || cached.issues)) {
      records.push({ file, checksum, entry: cached.entry ? { ...cached.entry } : null, issues: cached.issues ?? [] });
      reused += 1;
      continue;
    }
    const result = analyzeDocument({
      filename,
      relativeFile: file,
      content,
      schema,
      parseOptions,
      includeInvalid,
    });
    records.push({ file, checksum, ...result });
    rebuilt += 1;
  }

  const index = assembleIndex({
    rootDir,
    relativeRoot,
    generatedAt,
    records,
    rebuildMode: policy === 'full' ? 'full' : 'incremental',
    reused,
    rebuilt,
  });
  return { index, state: makeState({ statePath, relativeRoot, policy, generatedAt, records, index }), statePath: absoluteState };
}

export function writeIndex(rootDir, index, indexPath) {
  if (!indexPath) {
    throw new CoreError('INDEX_CONFIG_MISSING', 'An index output path is required');
  }
  const absolutePath = path.resolve(rootDir, indexPath);
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
  fs.writeFileSync(absolutePath, `${JSON.stringify(toPublicIndex(index), null, 2)}\n`, 'utf8');
  return absolutePath;
}

export function writeIndexState(statePath, state) {
  if (!statePath) {
    throw new CoreError('INDEX_CONFIG_MISSING', 'An index state path is required');
  }
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  return statePath;
}

export function renderIndexMarkdown(index) {
  const lines = [
    '# 文章目录索引',
    '',
    `- 生成时间：${index.generatedAt}`,
    `- 扫描文章数：${index.totalFiles}`,
    `- 已索引文章数：${index.indexed}`,
    `- 重建模式：${index.rebuild?.mode ?? 'full'}`,
    '',
    '## 分类统计',
    '',
    '| 分类 | 文章数 |',
    '| --- | ---: |',
  ];
  for (const [category, count] of Object.entries(index.byCategory ?? {})) {
    lines.push(`| ${category} | ${count} |`);
  }
  lines.push('', '## 标题去重结果', '');
  if ((index.duplicateTitles ?? []).length === 0) {
    lines.push('无重复标题。', '');
  } else {
    lines.push('| 文件 | 标题 | Slug | 首次出现 |', '| --- | --- | --- | --- |');
    for (const item of index.duplicateTitles) {
      lines.push(`| ${item.file} | ${item.title} | ${item.slug} | ${item.firstSeen ?? ''} |`);
    }
    lines.push('');
  }
  lines.push('## 失效引用报告', '');
  if ((index.brokenReferences ?? []).length === 0) {
    lines.push('无失效引用。', '');
  } else {
    lines.push('| 文件 | 引用 |', '| --- | --- |');
    for (const item of index.brokenReferences) {
      for (const ref of item.references) {
        lines.push(`| ${item.file} | ${ref.kind}: ${ref.target} |`);
      }
    }
    lines.push('');
  }
  return lines.join('\n');
}
