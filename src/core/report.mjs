export const REPORT_VERSION = 1;

export const REQUIRED_FIELDS = [
  'title',
  'source',
  'category',
  'published_year',
  'slug',
  'checksum',
  'status',
];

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

export function renderReportMarkdown(report) {
  const lines = [
    '# 元数据校验报告',
    '',
    `- 生成时间：${report.generatedAt}`,
    `- 扫描文章数：${report.totalFiles}`,
    `- 回填文章数：${report.backfilled}`,
    `- 已规范文章数：${report.unchanged}`,
    `- 校验通过数：${report.valid}`,
    `- 问题条目数：${report.issues}`,
    '',
    '## 分类分布',
    '',
    '| 分类 | 文章数 |',
    '| --- | ---: |',
  ];
  for (const [category, count] of Object.entries(report.categoryCounts ?? {}).sort()) {
    lines.push(`| ${category} | ${count} |`);
  }
  lines.push('', '## 缺失与冲突明细', '');
  if (report.entries.length === 0) {
    lines.push('无缺失字段或冲突记录。', '');
  } else {
    lines.push('| 文件 | 处理动作 | 问题代码 |', '| --- | --- | --- |');
    for (const entry of report.entries) {
      lines.push(`| ${entry.file} | ${entry.action} | ${entry.issues.join(', ')} |`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

export function summarizeFields(issues) {
  const byField = {};
  for (const field of REQUIRED_FIELDS) {
    byField[field] = 0;
  }
  for (const issue of issues) {
    const field = issue.split(':')[1] ?? issue;
    byField[field] = (byField[field] ?? 0) + 1;
  }
  return byField;
}
