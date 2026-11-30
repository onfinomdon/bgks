import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSchema, validateMetadata, REQUIRED_FIELDS, ALLOWED_STATUSES } from '../../src/core/metadata.mjs';
import { deriveMetadata } from '../../src/core/markdown.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCHEMA_PATH = path.join(ROOT, 'config', 'metadata-schema.json');

function validMetadata() {
  return {
    title: '2026财经观察：市场综述',
    source: '环球财经',
    category: '财经观察',
    published_year: 2026,
    slug: 'y2026-0123456789ab',
    checksum: 'a'.repeat(64),
    status: 'published',
  };
}

test('loadSchema reads the shipped schema and rejects unreadable or malformed schemas', () => {
  const schema = loadSchema(SCHEMA_PATH);
  assert.ok(Array.isArray(schema.required));
  assert.deepEqual(schema.required, REQUIRED_FIELDS);
  assert.deepEqual(schema.properties.status.enum, ALLOWED_STATUSES);
  assert.throws(() => loadSchema(path.join(ROOT, 'config', 'missing-schema.json')), { code: 'SCHEMA_UNREADABLE' });
});

test('validateMetadata accepts derived valid metadata without violations', () => {
  const schema = loadSchema(SCHEMA_PATH);
  const derived = deriveMetadata('2026财经观察：市场综述-环球财经.md', '2026财经观察：市场综述 ✅ 正文');
  assert.deepEqual(validateMetadata(derived, schema), []);
  assert.deepEqual(validateMetadata(validMetadata(), schema), []);
});

test('validateMetadata detects non-object roots, missing fields and unknown fields', () => {
  const schema = loadSchema(SCHEMA_PATH);
  assert.deepEqual(validateMetadata(null, schema), ['invalid:root']);
  assert.deepEqual(validateMetadata([], schema), ['invalid:root']);
  assert.deepEqual(validateMetadata('text', schema), ['invalid:root']);
  assert.deepEqual(validateMetadata({}, schema), [
    'missing:category',
    'missing:checksum',
    'missing:published_year',
    'missing:slug',
    'missing:source',
    'missing:status',
    'missing:title',
  ]);
  assert.deepEqual(validateMetadata({ ...validMetadata(), extra: 'x' }, schema), ['unknown:extra']);
});
