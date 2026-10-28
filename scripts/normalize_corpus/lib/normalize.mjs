/**
 * Backward-compatible façade over src/core/filename.mjs and src/core/migrate.mjs.
 * Keeps the existing export surface for normalize_corpus tests and callers.
 */
export {
  DEFAULT_MANIFEST_PATH,
  DEFAULT_CONTENT_ROOT,
  discoverCandidates,
  migrateCorpus,
  verifyMigration,
  buildManifest,
  hashFile,
} from '../../../src/core/migrate.mjs';

export {
  DEFAULT_ROOT_PREFIX as ROOT_PREFIX,
  DEFAULT_MARKDOWN_EXT as MARKDOWN_EXT,
  normalizeFilename,
  extractYear,
  buildTargetPath,
  planRename,
} from '../../../src/core/filename.mjs';

export { NormalizationError } from '../../../src/core/errors.mjs';
export { MANIFEST_VERSION } from '../../../src/config/runtime.mjs';
