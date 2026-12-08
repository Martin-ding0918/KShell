# AGENTS.md — ZCode Workspace Agent Guide

面向 AI 编码代理与新贡献者的仓库工作指南。先读 [README.md](./README.md) 了解项目定位。

源码、对外文档与当前 Release 的**唯一权威**是 `Martin-ding0918/KShell` 的 `main` 分支；本地 clone 只是工作副本。
`KShell-public` 是已归档的旧发版载体（仅历史），`KShell-test` 当前是 README 空壳，两者都不作为权威或写入目标。
详细边界见 [docs/DOCUMENTATION-GOVERNANCE.md](./docs/DOCUMENTATION-GOVERNANCE.md)。

## 仓库布局

- `packages/core-shell` — **零框架依赖**的纯 TS 核心逻辑（配对解析 / endpoint 选择 / 状态机 / 机器注册表 / 应用锁 / 加密原语）。配 vitest 测试。
- `packages/patch-bundle` — 注入官方页面的行为补丁 JS（导出为字符串）。
- `apps/mobile` — React Native 0.82 应用（仅 Android）。
- `patches/` — npm `patchedDependencies` 补丁（勿删）。
- `docs/` — 项目文档（架构 / 构建 / 发版 / 合规 + 法律文本）。
- `CHANGELOG.md` — 更新日志，Release 说明的数据源。
- `.tmp/` — **私有调研区，永不提交**（已被 .gitignore 排除）。
- `local/ops/` — **本机运维记录**（接手、构建、真机验证、发版历史），由 `.gitignore` 与 `.zcodeignore` 的 `/local/` 规则忽略，永不提交。
- `_snapshot-0.0.1.9/` — 上游 `Amwidtf/zshell` 的冻结基线快照（独立 Git 仓库），**只供追溯**：其中 53 处未提交改动已合并进主目录，不再维护、不清理、不提交，并被 `/local/` 同级的忽略规则排除。

## 常用命令

```bash
npm install                                  # 根目录安装（workspaces + npm patch 生效）
npx vitest run                               # 共享核心与纯逻辑单元测试（用例数以运行结果为准）
(cd apps/mobile && npm run typecheck)        # 移动端 TypeScript 类型检查
(cd apps/mobile && npm test)                 # 移动端 Jest 组件测试
cd apps/mobile/android && ./gradlew assembleDebug   # Android 调试包
cd apps/mobile && npm start                  # Metro（开发时 JS 热载）
```

开发调试使用小米 17，参见 [真机调试步骤](docs/build.md#小米-17-真机调试windows--usb)。

## 硬约束（违反会导致构建损坏或合规风险）

1. **core-shell 保持零依赖、严格 TS 子集**：不 import react-native、不使用 `any`、类型显式。
2. **patch-bundle 自防护**：每个补丁必须 try/catch 全包裹 + 重入标志（`__zshellPatchApplied`）+ 环境探针（环境已正常则自动停用）。只允许针对**精确字符串**打补丁，禁止大范围覆盖。
3. **monorepo 路径**：依赖提升到根 `node_modules`。`apps/mobile/android/settings.gradle`（gradle-plugin 提升路径解析）与 `app/build.gradle` 的 `react{}` 三路径（`../../../../node_modules/...`，相对 android/app 解析）勿改回模板默认。
4. **npm patch**：`patches/rn-gradle-plugin-drop-foojay.patch` 修复 RN 0.82.1 自带 foojay-resolver 0.5.0 与 Gradle 9 的不兼容。重装依赖后用 `grep foojay node_modules/@react-native/gradle-plugin/settings.gradle.kts` 验证补丁生效（应无结果）。
5. **新增原生依赖前先评估 Windows 260 字符路径限制**：codegen 源路径长的库会在 `.cxx` 构建报 `Filename longer than 260 characters`，先例：react-native-safe-area-context 已因此移除。
6. **公开仓库合规**：代码/文档/提交信息中不得出现内部调研路径（`.tmp/...`）、反编译符号名、逆向过程叙述。协议行为用"observed"等中性描述。
7. **凭据红线**：任何日志、剪贴板、遥测不得接触 `credentials.hash`；存储只经 `SecureKvStore` 端口。
8. **平台能力只经端口**：生物识别、安全存储等通过 `core-shell/ports.ts` 接口 + 应用侧适配器注入，便于替换实现。

## 构建环境备忘（本机）

- 通用 Android 工具链集中在 `D:\android-build\`：JDK（`jdk17.0.21_0`）、SDK（`sdk/`）、
  Gradle 缓存（`gradle/`，构建经 `GRADLE_USER_HOME` 固定指向，C 盘 `~/.gradle` 已弃用）、
  adb（`platform-tools/`）、gh.exe（`bin/`）；发版入口脚本 `build-release.ps1`
  负责设置 `JAVA_HOME`/`GRADLE_USER_HOME` 并装载签名凭据
- Gradle 分发已用腾讯镜像（`gradle-wrapper.properties`）
- Android SDK 路径由构建副本的 `android/local.properties` 指向 `D:/android-build/sdk`（勿提交）
- 构建与测试一律在本地盘构建副本执行，勿在同步目录内安装依赖或跑测试

## 代码风格

- 主题 token 统一取自 `apps/mobile/src/theme.ts`，禁止散落硬编码色值；样式用
  `makeStyles((colors, font) => ({…}))` 生成 hook（勿在模块级 `StyleSheet.create` 引用颜色，
  否则无法随深色模式切换），行内颜色取 `useTheme()`；新增 token 时浅 / 深两套调色板同时补齐，
  应用背景色另需同步 `android/app/src/main/res/values{,-night}/colors.xml`
- 屏幕组件单文件置于 `src/screens/`；简单导航用 App.tsx 内栈状态，引入 react-navigation 前先讨论
- 测试随代码同提交；`packages/*/test/*.test.ts` 由根 vitest 收集
- 变更日志：后续每次用户可见变更都需同步更新 `CHANGELOG.md`（未发版可先记在 `## [Unreleased]`；推进 `main` 触发 CI / Telegram 推送或打 tag 发版时，通过 `scripts/bump-version.mjs` 同步版本号并将段落标题改为对应的 `## [<versionName>] - YYYY-MM-DD`，确保工作流按 `build.gradle` 的 `versionName` 提取到最新说明）
- 提交信息：中文、祈使句概述 + 空行 + 详情（参照 `git log`）

## 发布检查单（每次发版）

- [ ] 根目录 `npx vitest run` 和 `apps/mobile` 下的 `npm run typecheck`、`npm test` 均通过
- [ ] `./gradlew assemblePublicRelease` 成功，唯一的 APK 为 `arm64-v8a`，
      包名为 `io.github.martinding0918.kshell`，使用原有正式签名
- [ ] 版本号已用脚本同步：`node scripts/bump-version.mjs <版本号>|pre [versionCode]`
      一次写入根 `package.json`、`apps/mobile/package.json`、`android/app/build.gradle`
      （versionName/versionCode）、`src/version.ts`，并顺带同步 `package-lock.json`
      头部；勿再手改散落的版本字段
- [ ] 免责声明 / 隐私政策内容仍与实际行为一致（docs/PRIVACY.md 中的权限与第三方清单），
      且与 `apps/mobile/src/legal.ts`（应用内展示版）同步；实质性变更时提升
      `LEGAL_DOC_VERSION` 触发重新征求同意
- [ ] CHANGELOG.md 已添加对应版本段落，GitHub Release 说明使用该段落
- [ ] Android 真机冒烟：配对 → 控制台 → 收藏 → 锁屏
- [ ] 用待发布 APK 完成 Kimi Code 和 ZCode 的[控制台实机冒烟](./docs/release.md#控制台实机冒烟)。
