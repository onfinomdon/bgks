/**
 * Backward-compatible façade over src/core/markdown.mjs.
 */
export {
  sha256,
  normalizeBody,
  computeChecksum,
  computeSlug,
  parseFrontmatter,
  serializeFrontmatter,
  extractFilenameFields,
  extractTitle,
  deriveMetadata,
  findConflicts,
  isCanonicalChecksum,
  isCanonicalSlug,
} from '../core/markdown.mjs';

export { MetadataError } from '../core/errors.mjs';

import { DEFAULT_ROOT, loadCategoryRules, resolveRuntimePath } from '../config/runtime.mjs';

const schemaRules = loadCategoryRules(resolveRuntimePath({ rootDir: DEFAULT_ROOT, paths: { schema: 'config/metadata-schema.json' } }, 'schema'));
export const CATEGORY_KEYWORDS = schemaRules.rules;
export const DEFAULT_CATEGORY = schemaRules.defaultCategory;
