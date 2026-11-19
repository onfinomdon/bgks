#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { articleDirectory, loadRuntimeConfig, loadCategoryRules, resolveRuntimePath } from '../config/runtime.mjs';
import { createLogger } from '../core/logger.mjs';
import { parseArguments, renderHelp } from '../core/args.mjs';
import { migrateCorpus, verifyMigration } from '../core/migrate.mjs';
import { backfillFrontmatter, writeReports } from '../core/metadata.mjs';
import { buildIncrementalIndex, writeIndex, writeIndexState, renderIndexMarkdown } from '../core/index.mjs';

export const COMMANDS = {
  migrate: {
    description: 'Migrate root-level braced Markdown files and update the manifest',
    options: [
      { flag: '--manifest', key: 'manifest', value: true, description: 'Manifest path relative to root' },
      { flag: '--content', key: 'contentRoot', value: true, description: 'Article root directory relative to root' },
      { flag: '--dry-run', key: 'dryRun', value: false, description: 'Preview planned moves without touching files' },
      { flag: '--no-manifest', key: 'noManifest', value: false, description: 'Do not write the manifest' },
    ],
  },
  verify: {
    description: 'Verify corpus migration and frontmatter consistency',
    options: [
      { flag: '--manifest', key: 'manifest', value: true, description: 'Manifest path relative to root' },
      { flag: '--content', key: 'contentRoot', value: true, description: 'Article directory relative to root' },
      { flag: '--schema', key: 'schema', value: true, description: 'Metadata schema path relative to root' },
      { flag: '--check-frontmatter', key: 'checkFrontmatter', value: false, description: 'Also validate frontmatter (default on)' },
      { flag: '--no-frontmatter', key: 'noFrontmatter', value: false, description: 'Skip frontmatter validation' },
      { flag: '--report-json', key: 'reportJson', value: true, description: 'Frontmatter report JSON path relative to root' },
      { flag: '--report-md', key: 'reportMarkdown', value: true, description: 'Frontmatter report Markdown path relative to root' },
      { flag: '--write-report', key: 'writeReport', value: false, description: 'Write frontmatter report files during verify' },
    ],
  },
  index: {
    description: 'Build a reusable article index from validated frontmatter',
    options: [
      { flag: '--content', key: 'contentRoot', value: true, description: 'Article directory relative to root' },
      { flag: '--schema', key: 'schema', value: true, description: 'Metadata schema path relative to root' },
      { flag: '--output', key: 'output', value: true, description: 'Index JSON output path relative to root' },
      { flag: '--output-md', key: 'outputMarkdown', value: true, description: 'Index Markdown report path relative to root' },
      { flag: '--state', key: 'statePath', value: true, description: 'Checksum state path relative to root' },
      { flag: '--policy', key: 'rebuildPolicy', value: true, description: 'Rebuild policy: auto|full|incremental' },
      { flag: '--include-invalid', key: 'includeInvalid', value: false, description: 'Include documents with metadata issues' },
      { flag: '--no-markdown', key: 'noMarkdown', value: false, description: 'Skip writing the Markdown index report' },
      { flag: '--dry-run', key: 'dryRun', value: false, description: 'Preview index counts without writing any files' },
    ],
  },
};

function relativeToRoot(rootDir, absolutePath) {
  return path.relative(rootDir, absolutePath).replace(/\\/g, '/');
}

function buildContext(cliOptions, logger) {
  const config = loadRuntimeConfig({
    rootDir: cliOptions.root,
    configPath: cliOptions.configPath,
    overrides: {
      year: cliOptions.year,
      logging: cliOptions.logLevel ? { level: cliOptions.logLevel } : undefined,
    },
  });
  const log = createLogger({ ...config.logging, stdout: logger.stdout, stderr: logger.stderr, timestamp: logger.timestamp });
  const schemaPath = cliOptions.schema
    ? path.resolve(config.rootDir, cliOptions.schema)
    : resolveRuntimePath(config, 'schema');
  const categoryConfig = loadCategoryRules(schemaPath);
  const year = config.year;
  return {
    config,
    log,
    year,
    schemaPath,
    markdownOptions: {
      delimiter: categoryConfig.delimiter,
      categoryRules: categoryConfig.rules,
      defaultCategory: categoryConfig.defaultCategory,
      minYear: config.filename.minYear,
      maxYear: config.filename.maxYear,
      extension: config.filename.extension,
    },
    fileOptions: {
      rootPrefix: config.filename.rootPrefix,
      extension: config.filename.extension,
      contentRoot: cliOptions.contentRoot ?? config.paths.contentRoot,
      minYear: config.filename.minYear,
      maxYear: config.filename.maxYear,
    },
    yearContentRoot: relativeToRoot(config.rootDir, articleDirectory(config, year)),
    manifestPath: cliOptions.manifest ?? config.paths.manifest,
  };
}

export function runMigrate(cliOptions, context) {
  const { log, config, year, manifestPath, fileOptions } = context;
  const dryRun = Boolean(cliOptions.dryRun);
  log.info(`migrate: year=${year} dry-run=${dryRun}`);
  const result = migrateCorpus(config.rootDir, {
    ...fileOptions,
    year,
    dryRun,
    writeManifest: !cliOptions.noManifest && !dryRun,
    manifestPath,
  });
  if (result.status === 'dry-run') {
    log.info(`dry-run: ${result.planned} file(s) would be migrated`);
  } else {
    log.info(`migrated=${result.migrated}, skipped=${result.skipped}, manifest=${manifestPath} (${result.manifest.count} entries)`);
  }
  return result;
}

export function runVerify(cliOptions, context) {
  const { log, config, year, manifestPath, fileOptions, schemaPath, yearContentRoot, markdownOptions } = context;
  const migration = verifyMigration(config.rootDir, { ...fileOptions, year, manifestPath });
  log.info(`verify migration: ${migration.ok ? 'OK' : 'FAILED'} (checked=${migration.checked}, missing=${migration.missing.length}, mismatched=${migration.mismatched.length}, leftovers=${migration.leftovers.length}, duplicates=${migration.duplicates})`);

  const checkFrontmatter = cliOptions.checkFrontmatter || (!cliOptions.noFrontmatter && config.commands.verify?.checkFrontmatter !== false);
  let frontmatter = null;
  if (checkFrontmatter) {
    frontmatter = backfillFrontmatter(config.rootDir, {
      ...markdownOptions,
      contentRoot: cliOptions.contentRoot ?? yearContentRoot,
      schemaPath,
      mode: 'check',
    });
    log.info(`verify frontmatter: total=${frontmatter.totalFiles}, valid=${frontmatter.valid}, issues=${frontmatter.issues}`);
    for (const entry of frontmatter.entries.slice(0, 20)) {
      log.warn(`  ${entry.file}: ${entry.issues.join(', ')}`);
    }
    if (frontmatter.entries.length > 20) {
      log.warn(`  ... and ${frontmatter.entries.length - 20} more`);
    }
    if (cliOptions.writeReport) {
      writeReports(config.rootDir, frontmatter, {
        reportJson: cliOptions.reportJson ?? config.paths.reportJson,
        reportMarkdown: cliOptions.reportMarkdown ?? config.paths.reportMarkdown,
      });
    }
  }

  const ok = migration.ok && (frontmatter === null || frontmatter.issues === 0);
  return { ok, migration, frontmatter };
}

export function runIndex(cliOptions, context) {
  const { log, config, schemaPath, yearContentRoot, markdownOptions } = context;
  const indexConfig = config.commands.index ?? {};
  const contentRoot = cliOptions.contentRoot ?? yearContentRoot;
  const indexPath = cliOptions.output ?? config.paths.index;
  const mdPath = cliOptions.outputMarkdown ?? config.paths.indexMarkdown;
  const statePath = cliOptions.statePath ?? indexConfig.statePath ?? config.paths.indexState;
  const policy = cliOptions.rebuildPolicy ?? indexConfig.rebuildPolicy ?? 'auto';
  const includeInvalid = Boolean(cliOptions.includeInvalid ?? indexConfig.includeInvalid);
  const writeMarkdown = !cliOptions.noMarkdown && indexConfig.writeMarkdown !== false;
  const { index, state } = buildIncrementalIndex(config.rootDir, {
    ...markdownOptions,
    contentRoot,
    schemaPath,
    includeInvalid,
    policy,
    statePath,
  });
  const outputs = { index: indexPath, markdown: writeMarkdown ? mdPath : null, state: statePath };
  if (!cliOptions.dryRun) {
    writeIndex(config.rootDir, index, indexPath);
    writeIndexState(path.resolve(config.rootDir, statePath), state);
    if (writeMarkdown) {
      const absoluteMd = path.resolve(config.rootDir, mdPath);
      fs.mkdirSync(path.dirname(absoluteMd), { recursive: true });
      fs.writeFileSync(absoluteMd, renderIndexMarkdown(index), 'utf8');
    }
  }
  log.info(`index: ${cliOptions.dryRun ? 'dry-run ' : ''}mode=${index.rebuild.mode} (reused=${index.rebuild.reused}, rebuilt=${index.rebuild.rebuilt}), indexed=${index.indexed}/${index.totalFiles}, categories=${Object.keys(index.byCategory).length}, duplicateTitles=${index.duplicateTitles.length}, brokenReferences=${index.brokenReferences.length}, issues=${index.issues.length}, output=${indexPath}`);
  return { index, state, outputs };
}

export function main(argv = process.argv.slice(2), io = {}) {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  const baseLogger = createLogger({ level: 'info', prefix: 'bgks', stdout, stderr });
  let cliOptions;
  try {
    cliOptions = parseArguments(argv, COMMANDS);
    if (cliOptions.help) {
      stdout.write(renderHelp(COMMANDS));
      return { exitCode: 0 };
    }
  } catch (error) {
    stderr.write(`[bgks] ${error.message}\n`);
    return { exitCode: 1, error };
  }

  try {
    const context = buildContext(cliOptions, baseLogger);
    if (cliOptions.help) {
      stdout.write(renderHelp(COMMANDS, context.config));
      return { exitCode: 0 };
    }
    if (cliOptions.command === 'migrate') runMigrate(cliOptions, context);
    else if (cliOptions.command === 'verify') {
      const result = runVerify(cliOptions, context);
      return { exitCode: result.ok ? 0 : 1, result };
    } else if (cliOptions.command === 'index') runIndex(cliOptions, context);
    return { exitCode: 0 };
  } catch (error) {
    stderr.write(`[bgks] ${error.name}: ${error.message}\n`);
    return { exitCode: 1, error };
  }
}

const scriptPath = path.resolve(fileURLToPath(import.meta.url));
if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  const result = main();
  process.exitCode = result.exitCode;
}
