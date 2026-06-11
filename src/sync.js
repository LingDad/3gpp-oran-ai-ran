import * as cheerio from 'cheerio';
import crypto from 'node:crypto';
import { appendItems, appendRun, readSources, saveSources } from './storage.js';

const USER_AGENT = '3gpp-oran-ai-ran-intel/0.1 (+local team intelligence collector)';

export async function syncAllSources({ sourceId = null, limitPerSource = 8 } = {}) {
  const startedAt = new Date().toISOString();
  const sources = (await readSources({ enabled: true })).filter((source) => !sourceId || source.id === sourceId);
  const results = [];
  for (const source of sources) {
    results.push(await syncSource(source, { limitPerSource }));
  }
  const finishedAt = new Date().toISOString();
  return {
    startedAt,
    finishedAt,
    sourceCount: sources.length,
    itemCount: results.reduce((sum, result) => sum + result.itemCount, 0),
    results
  };
}

export async function syncSource(source, { limitPerSource = 8 } = {}) {
  const startedAt = new Date().toISOString();
  try {
    const items = await fetchSourceItems(source, limitPerSource);
    const accepted = await appendItems(items);
    await markSourceRun(source.id);
    await appendRun({
      sourceId: source.id,
      status: 'ok',
      startedAt,
      finishedAt: new Date().toISOString(),
      itemCount: accepted.length
    });
    return {
      sourceId: source.id,
      sourceName: source.name,
      status: 'ok',
      itemCount: accepted.length
    };
  } catch (error) {
    await appendRun({
      sourceId: source.id,
      status: 'error',
      startedAt,
      finishedAt: new Date().toISOString(),
      itemCount: 0,
      error: error.message
    });
    return {
      sourceId: source.id,
      sourceName: source.name,
      status: 'error',
      itemCount: 0,
      error: error.message
    };
  }
}

async function fetchSourceItems(source, limit) {
  if (source.type === 'rss') return fetchRssItems(source, limit);
  if (source.type === 'paper') return fetchPaperItems(source, limit);
  if (source.type === 'wechat_link') return fetchSinglePageItem(source, 'wechat', ['wechat', ...source.tags]);
  return fetchWebsiteItems(source, limit);
}

async function fetchRssItems(source, limit) {
  const xml = await fetchText(source.url);
  const entries = [...extractXmlBlocks(xml, 'item'), ...extractXmlBlocks(xml, 'entry')].slice(0, limit);
  return entries.map((entry) => ({
    sourceId: source.id,
    title: decodeHtml(stripTags(firstXmlValue(entry, ['title']))),
    summary: decodeHtml(stripTags(firstXmlValue(entry, ['description', 'summary', 'content']))).slice(0, 520),
    originalUrl: firstXmlValue(entry, ['link']) || firstXmlHref(entry) || source.url,
    publishedAt: normalizeDate(firstXmlValue(entry, ['pubDate', 'published', 'updated', 'dc:date'])),
    type: inferType(source),
    tags: source.tags,
    contentHash: hashKey(source.id, firstXmlValue(entry, ['guid']) || firstXmlValue(entry, ['link']) || firstXmlValue(entry, ['title']))
  }));
}

async function fetchPaperItems(source, limit) {
  const query = encodeURIComponent(source.query || '("AI-RAN" OR "O-RAN" OR "Open RAN")');
  const url = source.url.includes('export.arxiv.org')
    ? `${source.url}?search_query=all:${query}&start=0&max_results=${limit}&sortBy=submittedDate&sortOrder=descending`
    : source.url;
  const xml = await fetchText(url);
  const entries = extractXmlBlocks(xml, 'entry').slice(0, limit);
  return entries.map((entry) => ({
    sourceId: source.id,
    title: decodeHtml(stripTags(firstXmlValue(entry, ['title']))).replace(/\s+/g, ' '),
    summary: decodeHtml(stripTags(firstXmlValue(entry, ['summary']))).replace(/\s+/g, ' ').slice(0, 720),
    originalUrl: firstXmlHref(entry) || source.url,
    publishedAt: normalizeDate(firstXmlValue(entry, ['published', 'updated'])),
    type: 'paper',
    tags: source.tags,
    contentHash: hashKey(source.id, firstXmlValue(entry, ['id']) || firstXmlValue(entry, ['title']))
  }));
}

async function fetchWebsiteItems(source, limit) {
  const html = await fetchText(source.url);
  const $ = cheerio.load(html);
  const candidates = [];
  $('article, main a, h1 a, h2 a, h3 a, .news a, .post a, .card a').each((_, element) => {
    if (candidates.length >= limit * 4) return;
    const node = $(element);
    const linkNode = node.is('a') ? node : node.find('a').first();
    const title = cleanText(linkNode.text() || node.find('h1,h2,h3').first().text());
    const href = linkNode.attr('href');
    if (!title || title.length < 8 || !href) return;
    const originalUrl = new URL(href, source.url).toString();
    const summary = cleanText(node.closest('article,.card,.post,li,div').text()).replace(title, '').slice(0, 520);
    candidates.push({
      sourceId: source.id,
      title,
      summary,
      originalUrl,
      publishedAt: extractDate(node.text()) || new Date().toISOString(),
      type: inferType(source),
      tags: source.tags,
      contentHash: hashKey(source.id, originalUrl)
    });
  });
  if (candidates.length) return uniqueByHash(candidates).slice(0, limit);
  return fetchSinglePageItem(source, inferType(source), source.tags);
}

async function fetchSinglePageItem(source, type, tags) {
  const html = await fetchText(source.url);
  const $ = cheerio.load(html);
  $('script, style, svg, nav, header, footer, noscript, form').remove();
  const title = cleanText($('meta[property="og:title"]').attr('content') || $('title').text() || $('h1').first().text());
  const bodyText = $('article, main, [role="main"], .content, .main-content')
    .map((_, element) => cleanText($(element).text()))
    .get()
    .sort((a, b) => b.length - a.length)[0];
  const headingSummary = summarizeHeadings($);
  const summary = cleanText(
    $('meta[property="og:description"]').attr('content') ||
      $('meta[name="description"]').attr('content') ||
      headingSummary ||
      bodyText ||
      $('body').text()
  ).slice(0, 720);
  return [
    {
      sourceId: source.id,
      title,
      summary,
      originalUrl: source.url,
      publishedAt: new Date().toISOString(),
      type,
      tags,
      contentHash: hashKey(source.id, source.url)
    }
  ];
}

async function markSourceRun(sourceId) {
  const sources = await readSources();
  const now = new Date().toISOString();
  const next = sources.map((source) => (source.id === sourceId ? { ...source, lastRunAt: now } : source));
  await saveSources(next);
}

async function fetchText(url) {
  const response = await fetch(url, {
    headers: {
      'user-agent': USER_AGENT,
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
    }
  });
  if (!response.ok) throw new Error(`Fetch failed ${response.status} ${response.statusText}`);
  return response.text();
}

function extractXmlBlocks(xml, tag) {
  const regex = new RegExp(`<${tag}(?:\\s[^>]*)?>[\\s\\S]*?<\\/${tag}>`, 'gi');
  return xml.match(regex) || [];
}

function firstXmlValue(xml, names) {
  for (const name of names) {
    const escaped = name.replace(':', '\\:');
    const match = xml.match(new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i'));
    if (match?.[1]) return match[1].trim();
  }
  return '';
}

function firstXmlHref(xml) {
  const alternate = xml.match(/<link[^>]+rel=["']alternate["'][^>]+href=["']([^"']+)["'][^>]*>/i);
  if (alternate?.[1]) return alternate[1];
  const href = xml.match(/<link[^>]+href=["']([^"']+)["'][^>]*>/i);
  return href?.[1] || '';
}

function stripTags(value) {
  return String(value || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/<[^>]*>/g, ' ');
}

function decodeHtml(value) {
  return String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function cleanText(value) {
  return decodeHtml(stripTags(value)).replace(/\s+/g, ' ').trim();
}

function normalizeDate(value) {
  const date = value ? new Date(cleanText(value)) : new Date();
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function extractDate(text) {
  const match = String(text).match(/\b(20\d{2}[-/.]\d{1,2}[-/.]\d{1,2})\b/);
  if (!match) return null;
  return normalizeDate(match[1].replace(/\//g, '-').replace(/\./g, '-'));
}

function inferType(source) {
  if (source.type === 'paper') return 'paper';
  if ((source.tags || []).some((tag) => /patent/i.test(tag))) return 'patent';
  if ((source.tags || []).some((tag) => /standard|3gpp|o-ran|oran/i.test(tag))) return 'standard';
  return 'news';
}

function summarizeHeadings($) {
  const navLabels = new Set([
    'Membership',
    'Membership info',
    'About Us',
    'Technical Groups',
    'Contact',
    'Specifications',
    'Speciﬁcations',
    'White Papers and Resources',
    'Software',
    'PlugFests',
    'Certification and Badging Program',
    'OTICs',
    'Best Practices',
    'Ecosystem Publications',
    'Research Reports',
    'Virtual Exhibition',
    'O-RAN Map',
    'Press Releases',
    'Statements and Announcements',
    'White Papers',
    'In the News',
    'Events'
  ]);
  const headings = $('h1,h2,h3')
    .map((_, element) => cleanText($(element).text()))
    .get()
    .filter(Boolean);
  const newsIndex = headings.findLastIndex((heading) => /news\s*&\s*events/i.test(heading));
  const candidates = headings
    .slice(newsIndex >= 0 ? newsIndex + 1 : 0)
    .filter((heading) => heading.length > 18 && !navLabels.has(heading))
    .slice(0, 5);
  return candidates.join(' · ');
}

function hashKey(...parts) {
  return crypto.createHash('sha256').update(parts.filter(Boolean).join('|')).digest('hex');
}

function uniqueByHash(items) {
  const seen = new Set();
  return items.filter((item) => {
    if (seen.has(item.contentHash)) return false;
    seen.add(item.contentHash);
    return true;
  });
}
