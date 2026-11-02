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
