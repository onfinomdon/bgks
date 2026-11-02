import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { NormalizationError } from './errors.mjs';
import { planRename, toPosixPath } from './filename.mjs';

export const DEFAULT_MANIFEST_PATH = 'metadata/file-manifest.json';
export const DEFAULT_CONTENT_ROOT = 'content/articles';

export function hashFile(filePath) {
  try {
    const digest = crypto.createHash('sha256');
    digest.update(fs.readFileSync(filePath));
    return digest.digest('hex');
  } catch (error) {
    throw new NormalizationError('HASH_FAILED', `Cannot read file for hashing: ${filePath}`, error);
  }
}

export function discoverCandidates(rootDir, options = {}) {
  const {
    year,
    rootPrefix,
    extension = '.md',
    contentRoot = DEFAULT_CONTENT_ROOT,
    minYear,
    maxYear,
  } = options;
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
    if (!sourceName.startsWith(rootPrefix) || !sourceName.endsWith(extension)) continue;

    const renamed = planRename(sourceName, {
      rootPrefix,
      extension,
      contentRoot,
      minYear,
      maxYear,
    });
    if (year !== undefined && renamed.year !== String(year)) continue;
    candidates.push({ ...renamed, source: sourceName, target: renamed.target });
  }

  candidates.sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0));
  return candidates;
}

export function buildManifest(candidates, rootDir, options = {}) {
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  const year = options.year ?? '2026';
  const contentRoot = options.contentRoot ?? DEFAULT_CONTENT_ROOT;
  const entries = candidates.map((candidate) => ({
    source: candidate.source,
    target: candidate.target,
    sha256: hashFile(path.join(rootDir, candidate.source)),
  }));

  return {
    version: 1,
    generatedAt,
    year,
    sourceRoot: '.',
    targetRoot: `${contentRoot.replace(/\\/g, '/').replace(/\/+$/, '')}/${year}/`,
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

export function migrateCorpus(rootDir, options = {}) {
  const {
    year = '2026',
    dryRun = false,
    writeManifest = true,
    manifestPath = DEFAULT_MANIFEST_PATH,
    generatedAt = new Date().toISOString(),
    ...coreOptions
  } = options;

  const candidates = discoverCandidates(rootDir, { ...coreOptions, year });
  assertNoTargetCollisions(candidates);
  const manifest = buildManifest(candidates, rootDir, { ...coreOptions, year, generatedAt });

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

export function verifyMigration(rootDir, options = {}) {
  const {
    year = '2026',
    manifestPath = DEFAULT_MANIFEST_PATH,
    ...coreOptions
  } = options;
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
    if (!entry || typeof entry.target !== 'string' || entry.target.includes('..')) {
      throw new NormalizationError('MANIFEST_INVALID', `Manifest contains an invalid entry: ${absoluteManifest}`);
    }
    const targetPath = path.join(rootDir, entry.target);
    if (!fs.existsSync(targetPath)) {
      missing.push(entry.target);
      continue;
    }
    if (entry.sha256 && hashFile(targetPath) !== entry.sha256) {
      mismatched.push(toPosixPath(entry.target));
    }
  }

  const leftovers = discoverCandidates(rootDir, { ...coreOptions, year }).map((candidate) => candidate.source);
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
