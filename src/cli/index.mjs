#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { articleDirectory, loadRuntimeConfig, loadCategoryRules, resolveRuntimePath } from '../config/runtime.mjs';
import { createLogger } from '../core/logger.mjs';
import { parseArguments, renderHelp } from '../core/args.mjs';
import { migrateCorpus, verifyMigration } from '../core/migrate.mjs';
import { backfillFrontmatter, writeReports } from '../core/metadata.mjs';
import { buildArticleIndex, writeIndex } from '../core/index.mjs';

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
      { flag: '--output', key: 'output', value: true, description: 'Index output path relative to root' },
      { flag: '--include-invalid', key: 'includeInvalid', value: false, description: 'Include documents with metadata issues' },
      { flag: '--dry-run', key: 'dryRun', value: false, description: 'Preview index counts without writing the file' },
    ],
  },
};
