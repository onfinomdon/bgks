import crypto from 'node:crypto';
import { FRONTMATTER_DELIMITER, MetadataError } from './schema.mjs';

export const CATEGORY_KEYWORDS = [
  {
    category: '财经观察',
    keywords: ['财经', '金融', '证券', '汇市', '投资', '市场', '基金', '产业', '企业', '宏观', '经济', '消费', '版图', '信托', '保险', '地产'],
  },
  {
    category: '技巧攻略',
    keywords: ['技巧', '攻略', '玩法', '打法', '教程', '指南', '公式', '规律', '口诀', '计划', '推算', '计算', '杀号', '倍投', '走势', '预测', '秘籍', '方案', '方法', '分析', '复盘'],
  },
  {
    category: '科普教程',
    keywords: ['科普', '常识', '讲解', '知识', '入门', '合法', '靠谱', '是什么', '怎么填', '在哪里', '疑问'],
  },
  {
    category: '评测推荐',
    keywords: ['测评', '评测', '推荐', '精选', '严选', '榜单', '必读', '对比', '怎么选', '实测'],
  },
  {
    category: '专栏访谈',
    keywords: ['专栏', '访谈', '述评', '纪实', '周报', '日报', '手记', '智库'],
  },
  {
    category: '热点快报',
    keywords: ['快报', '焦点', '要闻', '热搜', '热点', '速递', '速闻', '速览', '首发', '上线', '直击', '风讯', '焦报', '观察', '洞察', '万象', '甄选'],
  },
];
export const DEFAULT_CATEGORY = '综合资讯';

const SLUG_PATTERN = /^y\d{4}-[a-f0-9]{12}$/;
const CHECKSUM_PATTERN = /^[a-f0-9]{64}$/;
const FRONTMATTER_LINE = /^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/;

export function sha256(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

export function normalizeBody(body) {
  return body.replace(/\r\n/g, '\n');
}

export function computeChecksum(body) {
  return sha256(normalizeBody(body));
}

export function computeSlug(filenameStem, publishedYear) {
  return `y${publishedYear}-${sha256(filenameStem).slice(0, 12)}`;
}

export function classifyCategory(titleOrFilename) {
  const text = String(titleOrFilename ?? '');
  for (const rule of CATEGORY_KEYWORDS) {
    if (rule.keywords.some((keyword) => text.includes(keyword))) {
      return rule.category;
    }
  }
  return DEFAULT_CATEGORY;
}

/**
 * Parse a Markdown document into optional frontmatter metadata and body text.
 * Preserves the original line endings of the body; supports both CRLF and LF.
 */
export function parseFrontmatter(content) {
  if (typeof content !== 'string') {
    throw new MetadataError('CONTENT_INVALID', 'Document content must be a string');
  }
  const normalized = content.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  if (lines[0].trim() !== FRONTMATTER_DELIMITER) {
    return { metadata: null, body: content, violations: [] };
  }

  const closeIndex = lines.findIndex((line, index) => index > 0 && line.trim() === FRONTMATTER_DELIMITER);
  if (closeIndex === -1) {
    throw new MetadataError('FRONTMATTER_UNCLOSED', 'Frontmatter is missing its closing "---" delimiter');
  }

  const metadata = {};
  const violations = [];
  for (let i = 1; i < closeIndex; i += 1) {
    const line = lines[i];
    if (line.trim() === '') continue;
    const match = FRONTMATTER_LINE.exec(line);
    if (!match) {
      violations.push(`malformed-line:${i + 1}`);
      continue;
    }
    const [, key, rawValue] = match;
    if (Object.prototype.hasOwnProperty.call(metadata, key)) {
      violations.push(`duplicate:${key}`);
      continue;
    }
    const trimmed = rawValue.trim();
    if (trimmed !== '') {
      metadata[key] = unquote(trimmed);
    }
  }

  const bodyLineCount = lines.length - (closeIndex + 1);
  let body = lines.slice(closeIndex + 1).join('\n');
  if (content.includes('\r\n') && bodyLineCount > 0) {
    body = body.replace(/\n/g, '\r\n');
  }
  return { metadata, body, violations };
}

function unquote(value) {
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1);
  }
  return value;
}

export function serializeFrontmatter(metadata, body) {
  const lines = [FRONTMATTER_DELIMITER];
  for (const [key, value] of Object.entries(metadata)) {
    lines.push(`${key}: ${String(value)}`);
  }
  lines.push(FRONTMATTER_DELIMITER);
  const header = `${lines.join('\n')}\n`;
  return body.includes('\r\n') ? `${header.replace(/\n/g, '\r\n')}${body}` : `${header}${body}`;
}

export function extractFilenameFields(filename) {
  if (typeof filename !== 'string' || !filename.endsWith('.md')) {
    throw new MetadataError('INVALID_FILENAME', `Expected a .md filename: ${filename}`);
  }
  const stem = filename.slice(0, -3);
  const yearMatch = /^(\d{4})/.exec(stem);
  if (!yearMatch) {
    throw new MetadataError('MISSING_YEAR', `Filename lacks a 4-digit year prefix: ${filename}`);
  }
  const year = Number(yearMatch[1]);
  if (year < 1900 || year > 2100) {
    throw new MetadataError('INVALID_YEAR', `Year out of supported range: ${yearMatch[1]}`);
  }
  const dashIndex = stem.lastIndexOf('-');
  if (dashIndex < 0) {
    throw new MetadataError('MISSING_SOURCE', `Filename lacks a "-<source>" suffix: ${filename}`);
  }
  const source = stem.slice(dashIndex + 1).trim();
  if (!source) {
    throw new MetadataError('MISSING_SOURCE', `Filename has an empty source suffix: ${filename}`);
  }
  return {
    stem,
    publishedYear: year,
    source,
    slug: computeSlug(stem, year),
  };
}

export function extractTitle(body) {
  const firstLine = normalizeBody(body).split('\n')[0] ?? '';
  const title = firstLine.split('✅')[0].trim();
  if (!title) {
    throw new MetadataError('MISSING_TITLE', 'First body line has no title before the "✅" separator');
  }
  return title;
}

export function deriveMetadata(filename, content) {
  const file = extractFilenameFields(filename);
  const { body } = parseFrontmatter(content);
  const title = extractTitle(body);
  return {
    title,
    source: file.source,
    category: classifyCategory(`${filename} ${title}`),
    published_year: file.publishedYear,
    slug: file.slug,
    checksum: computeChecksum(body),
    status: 'published',
  };
}

/**
 * Compare declared metadata against derived values; return conflict entries.
 */
export function findConflicts(metadata, derived) {
  const conflicts = [];
  if (!metadata || typeof metadata !== 'object') {
    return [{ field: '*', expected: null, actual: null, reason: 'MISSING_FRONTMATTER' }];
  }
  for (const [field, expected] of Object.entries(derived)) {
    if (metadata[field] === undefined || metadata[field] === null || metadata[field] === '') {
      conflicts.push({ field, expected, actual: metadata[field] ?? null, reason: 'MISSING_FIELD' });
    } else if (metadata[field] !== expected) {
      conflicts.push({ field, expected, actual: metadata[field], reason: 'VALUE_MISMATCH' });
    }
  }
  return conflicts;
}

export function isCanonicalChecksum(value) {
  return typeof value === 'string' && CHECKSUM_PATTERN.test(value);
}

export function isCanonicalSlug(value) {
  return typeof value === 'string' && SLUG_PATTERN.test(value);
}
