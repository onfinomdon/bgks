/**
 * Backward-compatible façade over src/core/report.mjs.
 */
export {
  REPORT_VERSION,
  REQUIRED_FIELDS,
  createReport,
  recordIssue,
  renderReportMarkdown,
  summarizeFields,
} from '../core/report.mjs';
