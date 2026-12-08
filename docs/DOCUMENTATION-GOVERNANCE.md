# 文档治理与本地文件边界

本文是本仓库的文档治理政策：说明哪份内容有权威、本地与远程怎么分工、哪些文件永远不进仓库，
以及把同一套流程复用到其他项目时要检查什么。

## 权威来源

`Martin-ding0918/KShell` 的 `main` 分支是**源码、对外文档和当前 Release 的唯一权威**。

- 本地 clone 是工作副本，不是第二权威；本地与 `main` 冲突时以 `main` 为准。
- `.tmp/`、`local/`、`_snapshot-0.0.1.9/` 之类的本地内容不参与权威判定。
- 判断"最新版本是什么"看 `main` 上的 `CHANGELOG.md` 与 Releases，不看本机记录。

## 仓库分工

| 仓库 | 角色 | 是否权威 |
|---|---|---|
| `Martin-ding0918/KShell` | 源码、对外文档、当前 Release | 是 |
| `Martin-ding0918/KShell-public` | 已归档的旧发版载体，仅保留历史 | 否 |
| `Martin-ding0918/KShell-test` | 当前为 README 空壳 | 否 |

`KShell-public` 的旧 Release 与 `KShell-test` 的历史发布记录只作追溯，不作为发版目标，也不作为源码来源。

## Fork 与上游边界

本项目 fork 自 [Amwidtf/zshell](https://github.com/Amwidtf/zshell)，保留其归属与许可说明，upstream 关系不变。

- 本治理只向 fork（`Martin-ding0918/KShell`）提交，**不自动给上游开 PR**，也不修改 upstream remote。
- 若将来单独向上游贡献，必须重新审查本仓库的本地专属规则是否适用：本机路径、运维记录、
  本地忽略项都不应随补丁进入上游。

## 日常编辑流程

1. 从最新 `main` 建分支：`git switch -c docs/<主题>`。
2. 修改后先自查：`git diff --check`（无行尾空白/冲突标记）、相对链接指向真实存在的文件。
3. 通过 PR 合并到 `main`，不在本地直接向 `main` 提交。
4. 合并后本地 `git switch main && git pull --ff-only`，保持工作副本与权威一致。

本仓库的文档治理变更由维护者准备、通过 GitHub API 发布到分支并开 PR；准备方不持有仓库写入凭据，
也不执行 push。无论谁提交，最终都要走 PR。

## 换行符约定

- 沿用现有 `.gitattributes` 的 `* text=auto eol=lf` 与 `.editorconfig`（默认 LF）。
- Windows 专用脚本（`*.bat`、`*.cmd`、`*.ps1`）继续按现有例外使用 CRLF，不改成 LF。
- 已经满足 `git ls-files --eol` 显示 `i/lf w/lf` 的文件**不得再做 renormalize**：
  为了一致性而全库重写换行符只会制造无意义的大 diff。
- 只有确实混入 CRLF 的文本文件才单独修正，并在提交说明里写清这是换行符归一化。

## 本地文件归属

以下内容属于本机或可再生，**不得提交**；已由 `.gitignore` 与 `.zcodeignore` 同步忽略：

| 路径 | 性质 |
|---|---|
| `local/ops/README-STATUS.md` | 本机运维记录（接手、构建、真机验证、发版历史） |
| `.tmp/` | 私有调研区 |
| `_snapshot-0.0.1.9/` | 上游冻结基线快照，只供追溯；其中 53 处改动已合并进主目录，不清理、不维护 |
| `local.properties`、`.env`、`.env.*` | 本机配置与环境变量 |
| `*.jks`、`*.p12`、`*.keystore`、`signing-credential.*` | 签名材料（CI 走仓库 Secrets） |
| `node_modules/`、`dist/`、`build/`、`out/` | 依赖与构建产物 |

密钥、口令、令牌一律不进代码、日志、文档或提交信息。

## 复用检查单

把本政策套用到另一个项目时，按顺序执行，并对每个项目重新实测，不照抄结论：

1. **审计**：远程全部 tracked 文件与本地同名文件逐个做字节比较，区分一致／仅换行符差异／内容差异／本地缺失；
   出现内容差异、二进制差异、符号链接或非普通文件即停止，交人工分类。
2. **白名单**：明确哪几个文件允许改，其余一律不动；不用 `git add -A`。
3. **发布**：通过分支 + PR 落地，不直接推 `main`，不 force push。
4. **接管**：先旁路 clone 校验，再在同一文件系统内把旧目录改名备份、新副本改名到原路径；旧目录保留。
5. **备份**：改动前把白名单文件打包到同步目录之外的私有位置，记录 SHA-256。
6. **验收**：确认原路径是唯一且干净的 Git 工作副本、本地文件被忽略且未 tracked、构建产物未带入、
   换行符规则与改动前一致、备份可回滚。
