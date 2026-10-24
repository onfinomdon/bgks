import { REQUIRED_FIELDS } from './schema.mjs';

export const REPORT_VERSION = 1;

export function createReport(generatedAt = new Date().toISOString()) {
  return {
    version: REPORT_VERSION,
    generatedAt,
    totalFiles: 0,
    backfilled: 0,
    unchanged: 0,
    valid: 0,
    issues: 0,
    categoryCounts: {},
    entries: [],
  };
}
