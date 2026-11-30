#!/usr/bin/env node
// 将 CHANGELOG / 提交摘要安全格式化为 Telegram HTML 消息，并按 Telegram 的
// 解析后字符数限制（sendDocument caption <= 1024，sendMessage <= 4096）
// 决定单条图文发送或拆分为文件 + 文本消息。零依赖，仅使用 Node 内置模块。

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// 留出少量安全余量，避免边界误差触发 400 MEDIA_CAPTION_TOO_LONG / MESSAGE_TOO_LONG。
const MAX_CAPTION_CHARS = 1000;
const MAX_MESSAGE_CHARS = 3900;
const TRUNCATION_SUFFIX = '\n…（摘要过长，完整内容见 CHANGELOG 或 Release 说明）';

export function escapeHtml(text) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * 将单行 Markdown 转为 Telegram 安全 HTML：
 * - 先切分 `code` 片段，再在非代码片段内转换 **bold**，避免产生交叉嵌套标签；
 * - 标题行 `# ...` 整体加粗；
 * - 所有字面文本先做 HTML 实体转义。
 */
export function markdownLineToTelegramHtml(line) {
  const heading = /^#{1,6}\s+(.+)$/.exec(line);
  if (heading) {
    return `<b>${escapeHtml(heading[1].trim())}</b>`;
  }
  const parts = line.split(/(`[^`]+`)/g);
  return parts
    .map((part) => {
      if (part.length >= 2 && part.startsWith('`') && part.endsWith('`')) {
        return `<code>${escapeHtml(part.slice(1, -1))}</code>`;
      }
      return escapeHtml(part).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
    })
    .join('');
}

export function markdownToTelegramHtml(markdown) {
  return markdown
    .split(/\r?\n/)
    .map(markdownLineToTelegramHtml)
    .join('\n');
}

/** 估算 Telegram 解析 HTML 实体与标签后的可见字符数（UTF-16 码元计）。 */
export function renderedCharLength(html) {
  return html
    .replace(/<\/?(?:b|code)>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>').length;
}

/** 按 Unicode 码点安全截断纯文本，避免切碎代理对或 Markdown 标记。 */
export function truncatePlainText(text, maxChars) {
  if (text.length <= maxChars) return text;
  const budget = Math.max(0, maxChars - TRUNCATION_SUFFIX.length);
  const lines = text.split(/\r?\n/);
  const kept = [];
  let used = 0;
  for (const line of lines) {
    const add = (kept.length > 0 ? 1 : 0) + line.length;
    if (used + add > budget) {
      if (kept.length === 0 && budget > 0) {
        // 单行超长：按完整 Unicode 码点截断，不拆分代理对。
        let slice = '';
        for (const ch of line) {
          if (slice.length + ch.length > budget) break;
          slice += ch;
        }
        kept.push(slice);
      }
      break;
    }
    kept.push(line);
    used += add;
  }
  return kept.join('\n') + TRUNCATION_SUFFIX;
}

export function buildTelegramNotice({ version, apkName, apkSize, apkSha, summaryMarkdown }) {
  const headerHtml = [
    `<b>KShell v${escapeHtml(version)} 构建完成</b>`,
    '',
    `<code>${escapeHtml(apkName)}</code>`,
    `大小 ${escapeHtml(apkSize)}`,
    `SHA-256 <code>${escapeHtml(apkSha)}</code>`,
    '',
    '<b>更新内容</b>',
  ].join('\n');

  const headerChars = renderedCharLength(headerHtml) + 2; // leading + trailing newlines around summary
  const fullSummaryHtml = markdownToTelegramHtml(summaryMarkdown.trim());
  const fullHtml = `${headerHtml}\n${fullSummaryHtml}\n`;
  const fullChars = renderedCharLength(fullHtml);

  if (fullChars <= MAX_CAPTION_CHARS) {
    return { mode: 'single', html: fullHtml, renderedChars: fullChars };
  }

  const maxSummaryChars = Math.max(100, MAX_MESSAGE_CHARS - headerChars);
  const boundedMarkdown = truncatePlainText(summaryMarkdown.trim(), maxSummaryChars);
  const splitHtml = `${headerHtml}\n${markdownToTelegramHtml(boundedMarkdown)}\n`;
  return {
    mode: 'split',
    html: splitHtml,
    renderedChars: renderedCharLength(splitHtml),
  };
}

function main() {
  const [summaryPath, outHtmlPath, outModePath] = process.argv.slice(2);
  if (!summaryPath || !outHtmlPath) {
    console.error('Usage: format-telegram-notice.mjs <summary.txt> <out.html> [mode.txt]');
    process.exit(1);
  }
  const summaryMarkdown = readFileSync(summaryPath, 'utf8');
  const result = buildTelegramNotice({
    version: process.env.VER ?? '',
    apkName: process.env.APK_NAME ?? '',
    apkSize: process.env.APK_SIZE ?? '',
    apkSha: process.env.APK_SHA ?? '',
    summaryMarkdown,
  });
  writeFileSync(outHtmlPath, result.html, 'utf8');
  if (outModePath) {
    writeFileSync(outModePath, `${result.mode}\n`, 'utf8');
  }
  console.log(`Telegram notice mode=${result.mode} renderedChars=${result.renderedChars}`);
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) main();
