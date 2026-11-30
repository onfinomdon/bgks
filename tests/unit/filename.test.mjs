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

test('normalizeFilename strips leading stray braces and keeps Unicode stems', () => {
  assert.equal(normalizeFilename('{2026百度加速：大发平台邀请码怎么填-头条健身.md'), '2026百度加速：大发平台邀请码怎么填-头条健身.md');
  assert.equal(normalizeFilename('2026clean.md'), '2026clean.md');
  assert.equal(normalizeFilename('{{2026double.md'), '2026double.md');
  assert.equal(normalizeFilename('[[2026bracket.md', { rootPrefix: '[', extension: '.md' }), '[2026bracket.md');
  assert.equal(normalizeFilename('2026note.MD', { extension: '.MD' }), '2026note.MD');
  assert.equal(DEFAULT_ROOT_PREFIX, '{');
  assert.equal(DEFAULT_MARKDOWN_EXT, '.md');
});

test('normalizeFilename rejects unsafe, empty and wrong-extension inputs', () => {
  assert.throws(() => normalizeFilename(''), { code: 'INVALID_FILENAME' });
  assert.throws(() => normalizeFilename(null), { code: 'INVALID_FILENAME' });
  assert.throws(() => normalizeFilename(123), { code: 'INVALID_FILENAME' });
  assert.throws(() => normalizeFilename('..'), { code: 'INVALID_FILENAME' });
  assert.throws(() => normalizeFilename('.'), { code: 'INVALID_FILENAME' });
  assert.throws(() => normalizeFilename('../escape.md'), { code: 'INVALID_FILENAME' });
  assert.throws(() => normalizeFilename('2026..hidden.md'), { code: 'INVALID_FILENAME' });
  assert.throws(() => normalizeFilename('sub/2026.md'), { code: 'INVALID_FILENAME' });
  assert.throws(() => normalizeFilename('sub\\2026.md'), { code: 'INVALID_FILENAME' });
  assert.throws(() => normalizeFilename('2026\0bad.md'), { code: 'INVALID_FILENAME' });
  assert.throws(() => normalizeFilename('2026\r\nbad.md'), { code: 'INVALID_FILENAME' });
  assert.throws(() => normalizeFilename('{2026note.txt'), { code: 'UNSUPPORTED_EXTENSION' });
  assert.throws(() => normalizeFilename('{.md'), { code: 'EMPTY_STEM' });
  assert.throws(() => normalizeFilename('{2026.md'), { code: 'EMPTY_STEM' });
});

test('extractYear validates four-digit prefix and configured year bounds', () => {
  assert.equal(extractYear('2026百度加速：测试-头条健身.md'), '2026');
  assert.equal(extractYear('2024archive.md'), '2024');
  assert.equal(extractYear('1900old.md'), '1900');
  assert.equal(extractYear('2100future.md'), '2100');
  assert.throws(() => extractYear('nodate.md'), { code: 'MISSING_YEAR' });
  assert.throws(() => extractYear('abc.md'), { code: 'MISSING_YEAR' });
  assert.throws(() => extractYear('202.md'), { code: 'MISSING_YEAR' });
  assert.throws(() => extractYear('1800old.md'), { code: 'INVALID_YEAR' });
  assert.throws(() => extractYear('2200future.md'), { code: 'INVALID_YEAR' });
  assert.throws(() => extractYear('1899edge.md'), { code: 'INVALID_YEAR' });
  assert.throws(() => extractYear('2101edge.md'), { code: 'INVALID_YEAR' });
  assert.equal(extractYear('2026archive.md', { minYear: 2020, maxYear: 2026 }), '2026');
  assert.throws(() => extractYear('2019archive.md', { minYear: 2020, maxYear: 2026 }), { code: 'INVALID_YEAR' });
});

test('buildTargetPath and toPosixPath produce normalized POSIX paths', () => {
  assert.equal(toPosixPath('content\\articles\\2026'), 'content/articles/2026');
  assert.equal(buildTargetPath('2026', '2026测试-来源.md'), 'content/articles/2026/2026测试-来源.md');
  assert.equal(buildTargetPath('2025', '2025测试-来源.md', 'data\\archive/'), 'data/archive/2025/2025测试-来源.md');
});

test('planRename composes normalization, year extraction and target path', () => {
  assert.deepEqual(planRename('{2026第一观察：边界-测试源.md'), {
    sourceName: '{2026第一观察：边界-测试源.md',
    targetName: '2026第一观察：边界-测试源.md',
    year: '2026',
    target: 'content/articles/2026/2026第一观察：边界-测试源.md',
  });
  assert.deepEqual(
    planRename('{{2024旧文-来源.md', { contentRoot: 'archive', minYear: 2000, maxYear: 2024 }),
    {
      sourceName: '{{2024旧文-来源.md',
      targetName: '2024旧文-来源.md',
      year: '2024',
      target: 'archive/2024/2024旧文-来源.md',
    },
  );
  assert.throws(() => planRename('{2026../evil.md'), { code: 'INVALID_FILENAME' });
  assert.throws(() => planRename('{1899too-old.md'), { code: 'INVALID_YEAR' });
});
