#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { rootDir } from '../src/paths.js';
import { ensureStorage, readHermesConfig, readItems, readSources } from '../src/storage.js';

const docsDir = path.join(rootDir, 'docs');
const publicDir = path.join(rootDir, 'public');

await ensureStorage();
await fs.rm(docsDir, { recursive: true, force: true });
await fs.mkdir(docsDir, { recursive: true });

const indexHtml = await fs.readFile(path.join(publicDir, 'index.html'), 'utf8');
await fs.writeFile(
  path.join(docsDir, 'index.html'),
  indexHtml.replace('<script src="app.js" type="module"></script>', '<script>window.RAN_INTEL_STATIC = true;</script>\n    <script src="app.js" type="module"></script>'),
  'utf8'
);

for (const file of ['styles.css', 'app.js']) {
  await fs.copyFile(path.join(publicDir, file), path.join(docsDir, file));
}

const [items, sources, hermes] = await Promise.all([readItems(), readSources(), readHermesConfig()]);
await fs.writeFile(path.join(docsDir, 'items.json'), `${JSON.stringify(items, null, 2)}\n`, 'utf8');
await fs.writeFile(path.join(docsDir, 'sources.json'), `${JSON.stringify(publicSources(sources), null, 2)}\n`, 'utf8');
await fs.writeFile(
  path.join(docsDir, 'hermes-status.json'),
  `${JSON.stringify(
    {
      jobId: hermes.jobId || 'local-hermes',
      hermesBin: '本机 Hermes 定时生成',
      generatedAt: new Date().toISOString(),
      cronList: ''
    },
    null,
    2
  )}\n`,
  'utf8'
);

console.log(`Exported ${items.length} items and ${sources.length} sources to ${docsDir}`);

function publicSources(sources) {
  return sources.map(({ id, name, type, url, tags, frequency, enabled, lastRunAt }) => ({
    id,
    name,
    type,
    url,
    tags,
    frequency,
    enabled,
    lastRunAt
  }));
}
