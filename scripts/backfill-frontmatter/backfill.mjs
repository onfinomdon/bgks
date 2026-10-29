#!/usr/bin/env node
/**
 * Legacy entry point: forwards to the unified CLI's `verify` command.
 * Shared paths, schema and category rules are loaded from config/runtime.json.
 */
import { main } from '../../src/cli/index.mjs';

process.exitCode = main(['verify', ...process.argv.slice(2)]).exitCode;
