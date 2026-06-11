import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  appendItems,
  appendRun,
  createSource,
  ensureStorage,
  readItems,
  readRuns,
  readSources,
  updateSource
} from './storage.js';
import { getHermesState, triggerHermesRun } from './hermes.js';
import { syncAllSources } from './sync.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const port = Number(process.env.PORT || 5173);

await ensureStorage();

app.use(express.json({ limit: '1mb' }));
app.get('/favicon.ico', (_req, res) => res.status(204).end());
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/api/sources', async (req, res) => {
  const enabled = req.query.enabled === undefined ? undefined : req.query.enabled === 'true';
  res.json(await readSources({ enabled }));
});

app.post('/api/sources', async (req, res) => {
  try {
    const source = await createSource(req.body);
    let hermes = null;
    if (req.query.refresh !== 'false') {
      hermes = await triggerHermesRun();
    }
    res.status(201).json({ source, hermes });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.patch('/api/sources/:id', async (req, res) => {
  try {
    const source = await updateSource(req.params.id, req.body);
    if (!source) return res.status(404).json({ error: 'Source not found.' });
    res.json(source);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get('/api/items', async (req, res) => {
  res.json(await readItems(req.query));
});

app.post('/api/items', async (req, res) => {
  try {
    const items = Array.isArray(req.body) ? req.body : req.body.items;
    const accepted = await appendItems(items || []);
    res.status(201).json({ accepted: accepted.length, items: accepted });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get('/api/runs', async (req, res) => {
  res.json(await readRuns(Number(req.query.limit || 80)));
});

app.post('/api/runs', async (req, res) => {
  try {
    res.status(201).json(await appendRun(req.body));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get('/api/hermes', async (_req, res) => {
  res.json(await getHermesState());
});

app.post('/api/hermes/run', async (_req, res) => {
  try {
    res.json(await triggerHermesRun());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/sync', async (req, res) => {
  try {
    res.json(await syncAllSources({ sourceId: req.body?.sourceId || null }));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.listen(port, () => {
  console.log(`3GPP/O-RAN/AI-RAN intel timeline running at http://localhost:${port}`);
});
