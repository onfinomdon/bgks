import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  assertSafeRelativePath,
  loadRuntimeConfig,
  loadCategoryRules,
  resolveRuntimePath,
  ConfigError,
} from '../../src/config/runtime.mjs';
import { parseArguments, renderHelp, COMMON_OPTIONS } from '../../src/core/args.mjs';
import { CoreError, NormalizationError, MetadataError } from '../../src/core/errors.mjs';
import { createLogger, formatLogLine } from '../../src/core/logger.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const COMMANDS = {
  migrate: { description: 'Migrate', options: [{ flag: '--dry-run', key: 'dryRun', value: false, description: 'Preview' }] },
  verify: { description: 'Verify', options: [] },
};

