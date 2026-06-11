#!/usr/bin/env node
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import * as cheerio from 'cheerio';
import { itemsPath } from '../src/paths.js';
import { ensureStorage } from '../src/storage.js';

const execFileAsync = promisify(execFile);
const HERMES_BIN = process.env.HERMES_BIN || '/Users/homemac/.local/bin/hermes';
const weakSummary = (item) => !item.summary || item.summary === '暂无摘要' || item.summary.trim().length < 20;

await ensureStorage();
const items = (await fs.readFile(itemsPath, 'utf8'))
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line));

let updated = 0;
for (const item of items) {
  if (!weakSummary(item)) continue;
  const pageText = await fetchPageText(item.originalUrl).catch(() => '');
  item.summary = await summarizeItem(item, pageText);
  updated += 1;
}

await fs.writeFile(itemsPath, `${items.map((item) => JSON.stringify(item)).join('\n')}\n`, 'utf8');
console.log(`Enriched ${updated} summaries.`);

async function summarizeItem(item, pageText) {
  const sourceText = pageText.slice(0, 3500);
  const prompt = [
    '你是通信标准、3GPP、O-RAN、AI-RAN 领域的信息分析助手。',
    '请为下面这条资讯生成一段中文摘要，面向通信标准和研究团队。',
    '要求：1 句话，80-130 个中文字符；说明这条资讯的核心事件和对标准/研究跟踪的意义；不要编造未给出的事实；不要输出标题、项目符号或引号。',
    '',
    `标题：${item.title}`,
    `链接：${item.originalUrl}`,
    `类型：${item.type}`,
    `标签：${(item.tags || []).join(', ')}`,
    `正文摘录：${sourceText || '无正文，仅可基于标题和链接判断。'}`
  ].join('\n');

  try {
    const { stdout } = await execFileAsync(HERMES_BIN, ['-z', prompt], {
      timeout: 120000,
      maxBuffer: 1024 * 1024
    });
    const summary = stdout.trim().replace(/^["“]|["”]$/g, '');
    if (summary.length >= 20) return summary.slice(0, 260);
  } catch (error) {
    console.error(`LLM summary failed for ${item.id}: ${error.message}`);
  }

  return fallbackSummary(item);
}

async function fetchPageText(url) {
  const response = await fetch(url, {
    headers: {
      'user-agent': '3gpp-oran-ai-ran-intel/0.1 summary-enricher',
      accept: 'text/html,application/xhtml+xml'
    }
  });
  if (!response.ok) throw new Error(`Fetch failed ${response.status}`);
  const html = await response.text();
  const $ = cheerio.load(html);
  $('script, style, svg, nav, header, footer, noscript, form').remove();
  return $('article, main, [role="main"], body').text().replace(/\s+/g, ' ').trim();
}

function fallbackSummary(item) {
  const label = (item.tags || []).includes('3GPP') ? '3GPP' : '该来源';
  return `${label}发布“${item.title}”相关动态，建议团队关注其对标准会议节奏、RAN 工作组议题和后续研究选题的潜在影响。`;
}
