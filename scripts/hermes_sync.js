#!/usr/bin/env node
import { syncAllSources } from '../src/sync.js';
import { ensureStorage } from '../src/storage.js';

await ensureStorage();

const result = await syncAllSources();
await import('./enrich_summaries.js');
await import('./export_github_pages.js');
const failed = result.results.filter((item) => item.status !== 'ok');

console.log(
  JSON.stringify(
    {
      task: '通信标准与 AI-RAN 资讯同步',
      status: failed.length ? 'partial' : 'ok',
      startedAt: result.startedAt,
      finishedAt: result.finishedAt,
      sourceCount: result.sourceCount,
      itemCount: result.itemCount,
      results: result.results
    },
    null,
    2
  )
);
