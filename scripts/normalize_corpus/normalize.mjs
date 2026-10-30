#!/usr/bin/env node
/**
 * Legacy entry point: forwards to the unified CLI's `migrate` / `verify` commands.
 * All default paths, year and filename rules now come from config/runtime.json.
 */
import { main } from '../../src/cli/index.mjs';

process.exitCode = main(process.argv.slice(2)).exitCode;
