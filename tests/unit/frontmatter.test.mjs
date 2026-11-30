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

test('parseFrontmatter returns null metadata and original body when no frontmatter is present', () => {
  const content = '标题 ✅ 正文\r\n第二行\r\n';
  const result = parseFrontmatter(content);
  assert.equal(result.metadata, null);
  assert.equal(result.body, content);
  assert.deepEqual(result.violations, []);
});

test('parseFrontmatter preserves CRLF body and normalizes CRLF frontmatter', () => {
  const file = path.join(FIXTURES, 'valid', '2026科普教程：入门讲解-百科图鉴.md');
  const content = fs.readFileSync(file, 'utf8');
  assert.ok(content.includes('\r\n'), 'fixture should use CRLF line endings');
  const parsed = parseFrontmatter(content);
  assert.equal(parsed.metadata, null);
  assert.equal(parsed.body, content);
  assert.equal(computeChecksum(parsed.body), sha256(content.replace(/\r\n/g, '\n')));
});

test('parseFrontmatter parses quoted values, skips blanks and reports malformed/duplicate lines', () => {
  const content = '---\ntitle: "带引号标题"\n\nsource: \'测试源\'\nkey: value\nkey: other\nbroken line\nempty:\n---\n正文\n';
  const parsed = parseFrontmatter(content);
  assert.equal(parsed.metadata.title, '带引号标题');
  assert.equal(parsed.metadata.source, '测试源');
  assert.equal(parsed.metadata.empty, undefined);
  assert.deepEqual(parsed.violations, ['duplicate:key', 'malformed-line:8']);
  assert.equal(parsed.body, '正文\n');
});

test('parseFrontmatter supports custom delimiters and rejects invalid content/delimiter', () => {
  const parsed = parseFrontmatter('+++\ntitle: 自定义\n+++\n正文', { delimiter: '+++' });
  assert.deepEqual(parsed.metadata, { title: '自定义' });
  assert.equal(parsed.body, '正文');
  assert.throws(() => parseFrontmatter(null), { code: 'CONTENT_INVALID' });
  assert.throws(() => parseFrontmatter('---\ntitle: x\n---', { delimiter: '' }), { code: 'INVALID_DELIMITER' });
  assert.throws(() => parseFrontmatter('---\ntitle: x\n无结束行'), { code: 'FRONTMATTER_UNCLOSED' });
});

test('serializeFrontmatter round-trips metadata and preserves CRLF body', () => {
  const metadata = { title: '标题', source: '来源', published_year: 2026 };
  const body = '标题 ✅ 正文\r\n第二行';
  const serialized = serializeFrontmatter(metadata, body);
  assert.ok(serialized.startsWith('---\r\n'));
  assert.deepEqual(parseFrontmatter(serialized).metadata, {
    title: '标题',
    source: '来源',
    published_year: '2026',
  });
  assert.equal(parseFrontmatter(serialized).body, body);
  assert.throws(() => serializeFrontmatter(null, 'x'), { code: 'METADATA_INVALID' });
  assert.throws(() => serializeFrontmatter([], 'x'), { code: 'METADATA_INVALID' });
  assert.throws(() => serializeFrontmatter({ 'bad-key': 'v' }, 'x'), { code: 'METADATA_INVALID' });
  assert.throws(() => serializeFrontmatter({}, null), { code: 'CONTENT_INVALID' });
});

test('frontmatter helpers compute stable slug, checksum and canonical format checks', () => {
  assert.equal(normalizeBody('a\r\nb'), 'a\nb');
  assert.equal(sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(computeChecksum('a\r\nb'), computeChecksum('a\nb'));
  assert.match(computeSlug('2026测试-来源', 2026), /^y2026-[a-f0-9]{12}$/);
  assert.equal(isCanonicalSlug('y2026-0123456789ab'), true);
  assert.equal(isCanonicalSlug('y2026-ZZZZZZZZZZZZ'), false);
  assert.equal(isCanonicalSlug(null), false);
  assert.equal(isCanonicalChecksum('a'.repeat(64)), true);
  assert.equal(isCanonicalChecksum('A'.repeat(64)), false);
  assert.equal(isCanonicalChecksum('abc'), false);
});

test('extractFilenameFields and extractTitle enforce filename and title boundaries', () => {
  const fields = extractFilenameFields('2026财经观察：市场综述-环球财经.md');
  assert.equal(fields.publishedYear, 2026);
  assert.equal(fields.source, '环球财经');
  assert.equal(fields.slug, computeSlug(fields.stem, 2026));
  assert.throws(() => extractFilenameFields('not-valid.txt'), { code: 'INVALID_FILENAME' });
  assert.throws(() => extractFilenameFields('no-year-source.md'), { code: 'MISSING_YEAR' });
  assert.throws(() => extractFilenameFields('1800old-source.md'), { code: 'INVALID_YEAR' });
  assert.throws(() => extractFilenameFields('2026nosource.md'), { code: 'MISSING_SOURCE' });
  assert.throws(() => extractFilenameFields('2026empty-.md'), { code: 'MISSING_SOURCE' });
  assert.equal(extractTitle('标题 ✅ 正文'), '标题');
  assert.throws(() => extractTitle('✅ 只有分隔符'), { code: 'MISSING_TITLE' });
  assert.throws(() => extractTitle(''), { code: 'MISSING_TITLE' });
  assert.equal(extractTitle('标题 ✅ 正文', { titleSeparator: '|' }), '标题 ✅ 正文');
});

test('classifyCategory, deriveMetadata and findConflicts detect declared/derived divergence', () => {
  assert.equal(classifyCategory('2026财经观察：市场', [{ category: '财经观察', keywords: ['财经'] }]), '财经观察');
  assert.equal(classifyCategory('未知标题', [{ category: '财经观察', keywords: ['财经'] }]), '综合资讯');
  const derived = deriveMetadata('2026财经观察：市场综述-环球财经.md', '2026财经观察：市场综述 ✅ 内容');
  assert.equal(derived.title, '2026财经观察：市场综述');
  assert.equal(derived.source, '环球财经');
  assert.equal(derived.category, '财经观察');
  assert.equal(derived.status, 'published');
  assert.deepEqual(findConflicts(derived, derived), []);
  assert.deepEqual(findConflicts(null, derived), [{ field: '*', expected: null, actual: null, reason: 'MISSING_FRONTMATTER' }]);
  const conflicts = findConflicts({ ...derived, title: '不同标题' }, derived);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].reason, 'VALUE_MISMATCH');
  assert.equal(conflicts[0].field, 'title');
});
