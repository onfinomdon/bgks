/**
 * Backward-compatible façade over src/core/metadata.mjs.
 */
export {
  DEFAULT_CONTENT_ROOT,
  DEFAULT_REPORT_JSON,
  DEFAULT_REPORT_MD,
  backfillFrontmatter,
  writeReports,
  loadSchema,
  validateMetadata,
  createReport,
  recordIssue,
  renderReportMarkdown,
  summarizeFields,
} from '../../../src/core/metadata.mjs';

export { MetadataError } from '../../../src/core/errors.mjs';
