import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeFilename,
  extractYear,
  buildTargetPath,
  planRename,
  toPosixPath,
  DEFAULT_ROOT_PREFIX,
  DEFAULT_MARKDOWN_EXT,
} from '../../src/core/filename.mjs';
