#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { backfillFrontmatter, writeReports } from './lib/backfill.mjs';
import { BackfillError } from '../../src/metadata/schema.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(SCRIPT_DIR, '..', '..');

const HELP = `Usage: node scripts/backfill-frontmatter/backfill.mjs [options]

Add unified frontmatter (title, source, category, published_year, slug,
checksum, status) to every article and emit a validation report for missing
or conflicting fields.

Options:
  --root <dir>        Repository root (default: repository containing this script)
  --content <dir>     Article directory relative to root (default: content/articles/2026)
  --schema <path>     Schema path relative to root (default: config/metadata-schema.json)
  --report-json <p>   JSON report path relative to root (default: metadata/frontmatter-report.json)
  --report-md <p>     Markdown report path relative to root (default: metadata/frontmatter-report.md)
  --check             Read-only validation; do not modify article files
  --dry-run           Preview backfill without writing articles or reports
  --no-report         Do not write report files
  -h, --help          Show this help
`;
