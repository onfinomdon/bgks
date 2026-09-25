# CHANGELOG

All notable changes to this project are documented here. Dates follow the Asia/Shanghai local date.

## [Unreleased] — 2026-10-23

### Milestone 1: 目录基线规范化

- 清点根目录全部 500 个 Markdown 文件，确认均以孤立 `{` 开头且年份前缀为 `2026`，清理后无重名冲突。
- 移除文件名开头孤立 `{`，将 500 篇文章迁移至 `content/articles/2026/`，根目录不再保留 Markdown 文件。
- 新增 `scripts/normalize_corpus/` 迁移工具：
  - `lib/normalize.mjs`：文件名与年份校验、候选发现、SHA-256 摘要、路径映射清单生成、幂等迁移与完整性校验；对非法文件名、目标冲突、缺失清单等提供明确错误码。
  - `normalize.mjs`：CLI 入口，支持 `--dry-run`、`--verify`、`--root`、`--year`、`--manifest`、`--no-manifest`。
  - `test/normalize.test.mjs`：13 项 `node --test` 单元测试，覆盖纯函数校验、目录发现、迁移幂等性、冲突处理、干跑与校验。
- 新增 `metadata/file-manifest.json`：500 条原始路径到规范路径的映射记录，含 `sha256` 内容摘要、生成时间与目标根目录。
- 新增 `README.md`：说明新目录结构、迁移/校验命令与映射清单格式。
- 新增 `CHANGELOG.md`：记录本次迁移。

验证结果：`node --test scripts/normalize_corpus/test/normalize.test.mjs` 13/13 通过；`node scripts/normalize_corpus/normalize.mjs --verify` 返回 `OK (checked=500, missing=0, mismatched=0, leftovers=0, duplicates=false)`。
