/**
 * Backward-compatible façade over src/core/filename.mjs and src/core/migrate.mjs.
 * Keeps the existing export surface for normalize_corpus tests and callers.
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
