#!/usr/bin/env node
/**
 * Legacy entry point: forwards to the unified CLI's `migrate` / `verify` commands.
 * All default paths, year and filename rules now come from config/runtime.json.
 */
import { main } from '../../src/cli/index.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(SCRIPT_DIR, '..', '..');

function parseArgs(argv) {
  const options = { root: DEFAULT_ROOT, year: '2026', dryRun: false, verify: false, writeManifest: true };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    switch (arg) {
      case '--dry-run':
        options.dryRun = true;
        break;
      case '--verify':
        options.verify = true;
        break;
      case '--no-manifest':
        options.writeManifest = false;
        break;
      case '--root':
      case '--year':
      case '--manifest': {
        const value = argv[i + 1];
        if (!value || value.startsWith('--')) {
          throw new NormalizationError('MISSING_OPTION_VALUE', `Option ${arg} requires a value`);
        }
        if (arg === '--root') options.root = path.resolve(value);
        if (arg === '--year') options.year = value;
        if (arg === '--manifest') options.manifestPath = value;
        i += 1;
        break;
      }
      case '--help':
      case '-h':
        options.help = true;
        break;
      default:
        throw new NormalizationError('UNKNOWN_OPTION', `Unknown option: ${arg}`);
    }
  }
  return options;
}

const HELP = `Usage: node scripts/normalize_corpus/normalize.mjs [options]

Normalize root-level "{2026...md" corpus files by removing the stray leading
"{" and moving them to content/articles/2026/, recording a path manifest.

Options:
  --root <dir>       Repository root (default: repository containing this script)
  --year <yyyy>      Year prefix to migrate (default: 2026)
  --manifest <path>  Manifest path relative to root (default: metadata/file-manifest.json)
  --dry-run          Report planned moves without touching files
  --verify           Verify migrated files against the manifest
  --no-manifest      Do not write the manifest during migration
  -h, --help         Show this help
`;

function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`[normalize_corpus] ${error.message}`);
    process.exitCode = 1;
    return;
  }

  if (options.help) {
    process.stdout.write(HELP);
    return;
  }

  try {
    if (options.verify) {
      const report = verifyMigration(options.root, options);
      console.log(
        `[normalize_corpus] verify: ${report.ok ? 'OK' : 'FAILED'} ` +
          `(checked=${report.checked}, missing=${report.missing.length}, ` +
          `mismatched=${report.mismatched.length}, leftovers=${report.leftovers.length}, ` +
          `duplicates=${report.duplicates})`,
      );
      if (!report.ok) {
        console.error(JSON.stringify(report, null, 2));
        process.exitCode = 1;
      }
      return;
    }

    const result = migrateCorpus(options.root, options);
    if (result.status === 'dry-run') {
      console.log(`[normalize_corpus] dry-run: ${result.planned} file(s) would be migrated`);
    } else {
      console.log(
        `[normalize_corpus] migrated=${result.migrated}, skipped=${result.skipped}, ` +
          `manifest=${options.manifestPath ?? 'metadata/file-manifest.json'} ` +
          `(${result.manifest.count} entries)`,
      );
    }
  } catch (error) {
    console.error(`[normalize_corpus] ${error.name}: ${error.message}`);
    process.exitCode = 1;
  }
}

main();
