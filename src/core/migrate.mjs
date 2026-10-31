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
