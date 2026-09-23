import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const ROOT_PREFIX = '{';
export const MARKDOWN_EXT = '.md';
export const DEFAULT_CONTENT_ROOT = 'content/articles';
export const DEFAULT_MANIFEST_PATH = 'metadata/file-manifest.json';
export const MANIFEST_VERSION = 1;

export class NormalizationError extends Error {
  constructor(code, message, cause) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'NormalizationError';
    this.code = code;
  }
}

const INVALID_NAME_CHARS = /[\\/\0\r\n\t]/;

/**
 * Remove the stray leading "{" from a root corpus filename and validate the result.
 * Pure function: never touches the filesystem.
 */
export function normalizeFilename(filename) {
  if (typeof filename !== 'string' || filename.length === 0) {
    throw new NormalizationError('INVALID_FILENAME', 'Filename must be a non-empty string');
  }
  if (INVALID_NAME_CHARS.test(filename)) {
    throw new NormalizationError('INVALID_FILENAME', `Filename contains unsafe path characters: ${filename}`);
  }
  if (filename === '.' || filename === '..' || filename.includes('..')) {
    throw new NormalizationError('INVALID_FILENAME', `Filename contains parent-directory traversal: ${filename}`);
  }
  if (!filename.endsWith(MARKDOWN_EXT)) {
    throw new NormalizationError('UNSUPPORTED_EXTENSION', `Expected a ${MARKDOWN_EXT} file: ${filename}`);
  }

  const cleaned = filename.replace(/^\{+/, '');
  if (cleaned.length <= MARKDOWN_EXT.length) {
    throw new NormalizationError('EMPTY_STEM', `Filename has no stem after cleanup: ${filename}`);
  }
  return cleaned;
}

/**
 * Extract the 4-digit year prefix used to choose the target article directory.
 */
export function extractYear(normalizedFilename) {
  const match = /^(\d{4})(?=[^\d]|$)/.exec(normalizedFilename);
  if (!match) {
    throw new NormalizationError('MISSING_YEAR', `Filename lacks a 4-digit year prefix: ${normalizedFilename}`);
  }
  const year = Number(match[1]);
  if (year < 1900 || year > 2100) {
    throw new NormalizationError('INVALID_YEAR', `Year out of supported range: ${match[1]}`);
  }
  return match[1];
}

function toPosix(relativePath) {
  return relativePath.split(path.sep).join('/');
}

export function hashFile(filePath) {
  try {
    const digest = crypto.createHash('sha256');
    digest.update(fs.readFileSync(filePath));
    return digest.digest('hex');
  } catch (error) {
    throw new NormalizationError('HASH_FAILED', `Cannot read file for hashing: ${filePath}`, error);
  }
}

/**
 * List root-level Markdown files that still carry the stray leading "{".
 */
export function discoverCandidates(rootDir, options = {}) {
  const { year } = options;
  let dirents;
  try {
    dirents = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch (error) {
    throw new NormalizationError('ROOT_UNREADABLE', `Cannot read root directory: ${rootDir}`, error);
  }

  const candidates = [];
  for (const entry of dirents) {
    if (!entry.isFile()) continue;
    const sourceName = entry.name;
    if (!sourceName.startsWith(ROOT_PREFIX) || !sourceName.endsWith(MARKDOWN_EXT)) continue;

    const targetName = normalizeFilename(sourceName);
    const fileYear = extractYear(targetName);
    if (year !== undefined && fileYear !== String(year)) continue;

    candidates.push({
      source: sourceName,
      target: toPosix(path.join(DEFAULT_CONTENT_ROOT, fileYear, targetName)),
      year: fileYear,
      sourceName,
      targetName,
    });
  }

  candidates.sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0));
  return candidates;
}

export function buildManifest(candidates, rootDir, options = {}) {
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const entries = candidates.map((candidate) => {
    const sourcePath = path.join(rootDir, candidate.source);
    return {
      source: candidate.source,
      target: candidate.target,
      sha256: hashFile(sourcePath),
    };
  });

  return {
    version: MANIFEST_VERSION,
    generatedAt,
    year: options.year ?? '2026',
    sourceRoot: '.',
    targetRoot: `${DEFAULT_CONTENT_ROOT}/${options.year ?? '2026'}/`,
    count: entries.length,
    entries,
  };
}

function assertNoTargetCollisions(candidates) {
  const seen = new Map();
  for (const candidate of candidates) {
    if (seen.has(candidate.target)) {
      throw new NormalizationError(
        'TARGET_COLLISION',
        `Multiple sources map to the same target ${candidate.target}: ${seen.get(candidate.target)}, ${candidate.source}`,
      );
    }
    seen.set(candidate.target, candidate.source);
  }
}

function moveFile(sourcePath, targetPath, expectedHash) {
  const sourceHash = hashFile(sourcePath);
  try {
    fs.renameSync(sourcePath, targetPath);
  } catch (error) {
    // Cross-device rename fallback: copy then remove the original.
    if (error.code !== 'EXDEV') {
      throw new NormalizationError('MOVE_FAILED', `Cannot move ${sourcePath} to ${targetPath}`, error);
    }
    try {
      fs.copyFileSync(sourcePath, targetPath);
      fs.unlinkSync(sourcePath);
    } catch (fallbackError) {
      throw new NormalizationError('MOVE_FAILED', `Cannot copy ${sourcePath} to ${targetPath}`, fallbackError);
    }
  }

  const targetHash = hashFile(targetPath);
  if (targetHash !== expectedHash || targetHash !== sourceHash) {
    throw new NormalizationError('INTEGRITY_MISMATCH', `Content hash changed while moving ${sourcePath} -> ${targetPath}`);
  }
  return targetHash;
}

/**
 * Migrate all root-level "{2026...md" files into content/articles/2026/.
 * Idempotent: already-migrated targets with matching hashes are reconciled.
 */
export function migrateCorpus(rootDir, options = {}) {
  const {
    year = '2026',
    dryRun = false,
    writeManifest = true,
    manifestPath = DEFAULT_MANIFEST_PATH,
    generatedAt = new Date().toISOString(),
  } = options;

  const candidates = discoverCandidates(rootDir, { year });
  assertNoTargetCollisions(candidates);
  const manifest = buildManifest(candidates, rootDir, { year, generatedAt });

  if (dryRun) {
    return { status: 'dry-run', migrated: 0, skipped: 0, planned: candidates.length, manifest };
  }

  let migrated = 0;
  let skipped = 0;
  const targets = new Set();

  for (const [index, candidate] of candidates.entries()) {
    const sourcePath = path.join(rootDir, candidate.source);
    const targetPath = path.join(rootDir, candidate.target);
    const expectedHash = manifest.entries[index].sha256;

    if (fs.existsSync(targetPath)) {
      const existingHash = hashFile(targetPath);
      if (existingHash !== expectedHash) {
        throw new NormalizationError(
          'TARGET_CONFLICT',
          `Target already exists with different content: ${candidate.target}`,
        );
      }
      // Already migrated: clean up the duplicate root file, if any.
      fs.unlinkSync(sourcePath);
      skipped += 1;
    } else {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      moveFile(sourcePath, targetPath, expectedHash);
      migrated += 1;
    }
    targets.add(candidate.target);
  }

  if (writeManifest) {
    const absoluteManifest = path.resolve(rootDir, manifestPath);
    // A repeat run with no remaining candidates must not erase the existing manifest.
    if (candidates.length === 0 && fs.existsSync(absoluteManifest)) {
      try {
        const existing = JSON.parse(fs.readFileSync(absoluteManifest, 'utf8'));
        if (existing && Array.isArray(existing.entries) && existing.entries.length > 0) {
          return { status: 'completed', migrated, skipped, planned: 0, manifest: existing, targets };
        }
      } catch {
        // Falls through to rewrite a corrupt manifest.
      }
    }
    fs.mkdirSync(path.dirname(absoluteManifest), { recursive: true });
    fs.writeFileSync(absoluteManifest, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  }

  return { status: 'completed', migrated, skipped, planned: candidates.length, manifest, targets };
}

/**
 * Verify a completed migration against its manifest.
 */
export function verifyMigration(rootDir, options = {}) {
  const { year = '2026', manifestPath = DEFAULT_MANIFEST_PATH } = options;
  const absoluteManifest = path.resolve(rootDir, manifestPath);
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(absoluteManifest, 'utf8'));
  } catch (error) {
    throw new NormalizationError('MANIFEST_UNREADABLE', `Cannot read manifest: ${absoluteManifest}`, error);
  }
  if (!manifest || !Array.isArray(manifest.entries)) {
    throw new NormalizationError('MANIFEST_INVALID', `Manifest is missing an entries array: ${absoluteManifest}`);
  }

  const missing = [];
  const mismatched = [];
  for (const entry of manifest.entries) {
    const targetPath = path.join(rootDir, entry.target);
    if (!fs.existsSync(targetPath)) {
      missing.push(entry.target);
      continue;
    }
    if (entry.sha256 && hashFile(targetPath) !== entry.sha256) {
      mismatched.push(entry.target);
    }
  }

  const leftovers = discoverCandidates(rootDir, { year }).map((candidate) => candidate.source);
  const duplicates = manifest.entries.length !== new Set(manifest.entries.map((entry) => entry.target)).size;

  return {
    ok: missing.length === 0 && mismatched.length === 0 && leftovers.length === 0 && !duplicates,
    checked: manifest.entries.length,
    missing,
    mismatched,
    leftovers,
    duplicates,
  };
}
