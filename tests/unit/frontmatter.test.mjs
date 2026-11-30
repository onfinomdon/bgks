import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  sha256,
  normalizeBody,
  computeChecksum,
  computeSlug,
  parseFrontmatter,
  serializeFrontmatter,
  extractFilenameFields,
  extractTitle,
  classifyCategory,
  deriveMetadata,
  findConflicts,
  isCanonicalSlug,
  isCanonicalChecksum,
} from '../../src/core/markdown.mjs';

const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
