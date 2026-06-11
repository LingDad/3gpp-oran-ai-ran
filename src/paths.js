import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const rootDir = path.resolve(__dirname, '..');
export const dataDir = path.join(rootDir, 'data');
export const sourcesPath = path.join(dataDir, 'sources.json');
export const itemsPath = path.join(dataDir, 'items.jsonl');
export const runsPath = path.join(dataDir, 'runs.jsonl');
export const hermesPath = path.join(dataDir, 'hermes.json');
