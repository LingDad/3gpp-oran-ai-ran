import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { nanoid } from 'nanoid';
import { dataDir, hermesPath, itemsPath, runsPath, sourcesPath } from './paths.js';

const starterSources = [
  {
    id: 'src-3gpp-news',
    name: '3GPP News',
    type: 'website',
    url: 'https://www.3gpp.org/news-events/3gpp-news',
    query: '',
    tags: ['3GPP', 'standard'],
    frequency: 'daily',
    enabled: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    lastRunAt: null
  },
  {
    id: 'src-oran-news',
    name: 'O-RAN Alliance News',
    type: 'website',
    url: 'https://www.o-ran.org/news-and-events',
    query: '',
    tags: ['O-RAN', 'standard'],
    frequency: 'daily',
    enabled: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    lastRunAt: null
  },
  {
    id: 'src-arxiv-ai-ran',
    name: 'arXiv AI-RAN Search',
    type: 'paper',
    url: 'https://export.arxiv.org/api/query',
    query: '("AI-RAN" OR "O-RAN" OR "Open RAN" OR "radio access network")',
    tags: ['AI-RAN', 'paper'],
    frequency: 'daily',
    enabled: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    lastRunAt: null
  }
];

export async function ensureStorage() {
  await fs.mkdir(dataDir, { recursive: true });
  await ensureFile(sourcesPath, JSON.stringify(starterSources, null, 2));
  await ensureFile(itemsPath, '');
  await ensureFile(runsPath, '');
  await ensureFile(hermesPath, JSON.stringify({ jobId: null, jobName: '通信资讯同步' }, null, 2));
}

async function ensureFile(filePath, contents) {
  try {
    await fs.access(filePath);
  } catch {
    await fs.writeFile(filePath, contents, 'utf8');
  }
}

export async function readSources({ enabled } = {}) {
  await ensureStorage();
  const sources = JSON.parse(await fs.readFile(sourcesPath, 'utf8'));
  if (enabled === undefined) return sources;
  return sources.filter((source) => Boolean(source.enabled) === Boolean(enabled));
}

export async function saveSources(sources) {
  await ensureStorage();
  await fs.writeFile(sourcesPath, `${JSON.stringify(sources, null, 2)}\n`, 'utf8');
}

export async function createSource(input) {
  const now = new Date().toISOString();
  const source = {
    id: `src-${nanoid(10)}`,
    name: String(input.name || '').trim(),
    type: input.type,
    url: String(input.url || '').trim(),
    query: String(input.query || '').trim(),
    tags: normalizeTags(input.tags),
    frequency: input.frequency || 'daily',
    enabled: input.enabled !== false,
    createdAt: now,
    updatedAt: now,
    lastRunAt: null
  };
  validateSource(source);
  const sources = await readSources();
  sources.unshift(source);
  await saveSources(sources);
  return source;
}

export async function updateSource(id, patch) {
  const sources = await readSources();
  const index = sources.findIndex((source) => source.id === id);
  if (index === -1) return null;
  const next = {
    ...sources[index],
    ...patch,
    id,
    tags: patch.tags === undefined ? sources[index].tags : normalizeTags(patch.tags),
    updatedAt: new Date().toISOString()
  };
  validateSource(next);
  sources[index] = next;
  await saveSources(sources);
  return next;
}

export async function readItems(filters = {}) {
  await ensureStorage();
  const rows = await readJsonLines(itemsPath);
  return rows
    .filter((item) => matchesFilters(item, filters))
    .sort((a, b) => new Date(b.publishedAt || b.capturedAt) - new Date(a.publishedAt || a.capturedAt));
}

export async function appendItems(items) {
  await ensureStorage();
  const existing = await readJsonLines(itemsPath);
  const seen = new Set(existing.map((item) => item.contentHash || hashItem(item)));
  const accepted = [];
  for (const item of items) {
    const normalized = normalizeItem(item);
    if (seen.has(normalized.contentHash)) continue;
    seen.add(normalized.contentHash);
    accepted.push(normalized);
  }
  if (accepted.length) {
    await fs.appendFile(itemsPath, accepted.map((item) => JSON.stringify(item)).join('\n') + '\n', 'utf8');
  }
  return accepted;
}

export async function appendRun(run) {
  await ensureStorage();
  const normalized = {
    id: run.id || `run-${nanoid(10)}`,
    sourceId: run.sourceId || null,
    status: run.status || 'ok',
    startedAt: run.startedAt || new Date().toISOString(),
    finishedAt: run.finishedAt || new Date().toISOString(),
    itemCount: Number(run.itemCount || 0),
    error: run.error || null
  };
  await fs.appendFile(runsPath, `${JSON.stringify(normalized)}\n`, 'utf8');
  return normalized;
}

export async function readRuns(limit = 80) {
  await ensureStorage();
  const rows = await readJsonLines(runsPath);
  return rows.slice(-limit).reverse();
}

export async function readHermesConfig() {
  await ensureStorage();
  return JSON.parse(await fs.readFile(hermesPath, 'utf8'));
}

export async function saveHermesConfig(config) {
  await ensureStorage();
  await fs.writeFile(hermesPath, `${JSON.stringify(config, null, 2)}\n`, 'utf8');
}

async function readJsonLines(filePath) {
  const contents = await fs.readFile(filePath, 'utf8');
  return contents
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function validateSource(source) {
  if (!source.name) throw new Error('Source name is required.');
  if (!['website', 'rss', 'paper', 'wechat_link'].includes(source.type)) throw new Error('Unsupported source type.');
  if (!source.url || !/^https?:\/\//i.test(source.url)) throw new Error('Source URL must start with http:// or https://.');
}

function normalizeTags(tags) {
  if (Array.isArray(tags)) return tags.map(String).map((tag) => tag.trim()).filter(Boolean);
  return String(tags || '')
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function normalizeItem(item) {
  const now = new Date().toISOString();
  const normalized = {
    id: item.id || `item-${nanoid(12)}`,
    sourceId: item.sourceId,
    title: String(item.title || 'Untitled').trim(),
    summary: String(item.summary || '').trim(),
    originalUrl: String(item.originalUrl || '').trim(),
    publishedAt: item.publishedAt || now,
    capturedAt: item.capturedAt || now,
    type: item.type || 'news',
    tags: normalizeTags(item.tags),
    contentHash: item.contentHash || hashItem(item)
  };
  return normalized;
}

function hashItem(item) {
  const key = [item.originalUrl, item.title, item.publishedAt].filter(Boolean).join('|');
  return crypto.createHash('sha256').update(key || JSON.stringify(item)).digest('hex');
}

function matchesFilters(item, filters) {
  const q = String(filters.q || '').toLowerCase().trim();
  const source = String(filters.source || '').trim();
  const type = String(filters.type || '').trim();
  const tag = String(filters.tag || '').trim();
  const from = filters.from ? new Date(filters.from) : null;
  const to = filters.to ? new Date(filters.to) : null;
  const itemDate = new Date(item.publishedAt || item.capturedAt);
  if (q) {
    const haystack = [item.title, item.summary, item.originalUrl, ...(item.tags || [])].join(' ').toLowerCase();
    if (!haystack.includes(q)) return false;
  }
  if (source && item.sourceId !== source) return false;
  if (type && item.type !== type) return false;
  if (tag && !(item.tags || []).includes(tag)) return false;
  if (from && itemDate < from) return false;
  if (to && itemDate > to) return false;
  return true;
}
