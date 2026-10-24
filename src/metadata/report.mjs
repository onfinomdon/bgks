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

export function recordIssue(report, entry) {
  const normalized = {
    file: entry.file,
    issues: Array.isArray(entry.issues) ? entry.issues : [entry.issue],
    action: entry.action ?? 'none',
  };
  report.entries.push(normalized);
  report.issues += 1;
  return normalized;
}

