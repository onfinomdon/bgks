import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSchema, validateMetadata, REQUIRED_FIELDS, ALLOWED_STATUSES } from '../../src/core/metadata.mjs';
import { deriveMetadata } from '../../src/core/markdown.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCHEMA_PATH = path.join(ROOT, 'config', 'metadata-schema.json');

