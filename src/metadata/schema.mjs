/**
 * Backward-compatible façade over src/core/metadata.mjs and src/config/runtime.mjs.
 */
import path from 'node:path';
import { DEFAULT_CONFIG_PATH, DEFAULT_ROOT, resolveRuntimePath } from '../config/runtime.mjs';

export const DEFAULT_SCHEMA_PATH = resolveRuntimePath(
  { rootDir: DEFAULT_ROOT, paths: { schema: DEFAULT_CONFIG_PATH } },
  'schema',
);

export {
  FRONTMATTER_DELIMITER,
  REQUIRED_FIELDS,
  ALLOWED_STATUSES,
  MetadataError,
  loadSchema,
  validateMetadata,
} from '../core/metadata.mjs';
