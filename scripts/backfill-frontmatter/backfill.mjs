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

function parseArgs(argv) {
  const options = { root: DEFAULT_ROOT, mode: 'backfill', dryRun: false, writeReport: true };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    switch (arg) {
      case '--check':
        options.mode = 'check';
        break;
      case '--dry-run':
        options.dryRun = true;
        break;
      case '--no-report':
        options.writeReport = false;
        break;
      case '--help':
      case '-h':
        options.help = true;
        break;
      case '--root':
      case '--content':
      case '--schema':
      case '--report-json':
      case '--report-md': {
        const value = argv[i + 1];
        if (!value || value.startsWith('--')) {
          throw new BackfillError('MISSING_OPTION_VALUE', `Option ${arg} requires a value`);
        }
        if (arg === '--root') options.root = path.resolve(value);
        if (arg === '--content') options.contentRoot = value;
        if (arg === '--schema') options.schemaPath = value;
        if (arg === '--report-json') options.reportJson = value;
        if (arg === '--report-md') options.reportMarkdown = value;
        i += 1;
        break;
      }
      default:
        throw new BackfillError('UNKNOWN_OPTION', `Unknown option: ${arg}`);
    }
  }
  return options;
}

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`[backfill-frontmatter] ${error.message}`);
    process.exitCode = 1;
    return;
  }
  if (options.help) {
    process.stdout.write(HELP);
    return;
  }

  try {
    const report = backfillFrontmatter(options.root, options);
    if (options.writeReport && !options.dryRun) {
      writeReports(options.root, report, options);
    }
    console.log(
      `[backfill-frontmatter] ${options.mode}${options.dryRun ? ' (dry-run)' : ''}: ` +
        `total=${report.totalFiles}, backfilled=${report.backfilled}, ` +
        `unchanged=${report.unchanged}, valid=${report.valid}, issues=${report.issues}`,
    );
    if (report.entries.length > 0 && options.mode === 'check') {
      for (const entry of report.entries.slice(0, 20)) {
        console.error(`  ${entry.file}: ${entry.issues.join(', ')}`);
      }
      if (report.entries.length > 20) {
        console.error(`  ... and ${report.entries.length - 20} more (see report)`);
      }
    }
    process.exitCode = report.issues > 0 && options.mode === 'check' ? 1 : 0;
  } catch (error) {
    console.error(`[backfill-frontmatter] ${error.name}: ${error.message}`);
    process.exitCode = 1;
  }
}

main();
