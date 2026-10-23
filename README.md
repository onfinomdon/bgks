# bgks 语料库

本项目存放 2026 年中文 Markdown 语料，并附带用于目录规范化与一致性校验的零依赖脚本。

## 目录结构

```text
.
├── content/
│   └── articles/
│       └── 2026/                     # 500 篇按年份归档的规范文章（文件名已去除开头孤立“{”）
├── metadata/
│   └── file-manifest.json            # 原始路径 → 规范路径映射清单（含 SHA-256 内容摘要）
├── scripts/
│   └── normalize_corpus/
│       ├── normalize.mjs             # 命令行入口（迁移 / 干跑 / 校验）
│       ├── lib/
│       │   └── normalize.mjs         # 纯逻辑与文件系统迁移核心实现
│       └── test/
│           └── normalize.test.mjs    # node --test 单元测试
├── README.md
└── CHANGELOG.md
```

根目录不再保留散落的 Markdown 文件；所有文章统一归档在 `content/articles/<年份>/` 下，文件名以四位年份开头，不包含前导 `{`。

## 使用方式

```bash
# 预览待迁移文件（不改动任何文件）
node scripts/normalize_corpus/normalize.mjs --dry-run

# 迁移根目录带前导“{”的 Markdown 文件并生成/更新映射清单
node scripts/normalize_corpus/normalize.mjs

# 按清单校验已迁移文件（检查缺失、内容篡改、残留根目录文件）
node scripts/normalize_corpus/normalize.mjs --verify

# 运行单元测试
node --test scripts/normalize_corpus/test/normalize.test.mjs
```

可选参数：`--root <dir>`、`--year <yyyy>`（默认 `2026`）、`--manifest <path>`（默认 `metadata/file-manifest.json`）、`--no-manifest`、`-h/--help`。

## 映射清单格式

`metadata/file-manifest.json` 记录每项迁移的原始文件名、规范相对路径以及迁移前内容的 SHA-256 摘要：

```json
{
  "version": 1,
  "generatedAt": "2026-10-23T08:53:56.000Z",
  "year": "2026",
  "sourceRoot": ".",
  "targetRoot": "content/articles/2026/",
  "count": 500,
  "entries": [
    {
      "source": "{2026一分钟观察：大小单双数量怎么计划分析-联闻.md",
      "target": "content/articles/2026/2026一分钟观察：大小单双数量怎么计划分析-联闻.md",
      "sha256": "ed6f64959d074d26a52bd8eea3f2f6c843e9d3d9512a0878a380c2c7e2a4b915"
    }
  ]
}
```

迁移脚本为幂等操作：重复执行不会覆盖或清空清单；若目标文件已存在且内容一致，则仅清理根目录残留；若内容冲突则抛出 `TARGET_CONFLICT` 并保留原目标文件。
