#!/usr/bin/env node
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { saveHermesJob } from '../src/hermes.js';
import { ensureStorage } from '../src/storage.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const rootDir = path.resolve(path.dirname(__filename), '..');
const hermesBin = process.env.HERMES_BIN || '/Users/homemac/.local/bin/hermes';
const jobName = '通信资讯同步';
const schedule = process.env.HERMES_NEWS_SCHEDULE || '20 7 * * *';
const hermesScriptName = '3gpp_oran_ai_ran_sync.py';
const hermesScriptsDir = path.join(os.homedir(), '.hermes', 'scripts');
const hermesScriptPath = path.join(hermesScriptsDir, hermesScriptName);

await ensureStorage();
await ensureHermesWrapper();

const listOutput = await runHermes(['cron', 'list']);
const existing = findExistingJob(listOutput, jobName);
if (existing) {
  await saveHermesJob(existing, jobName);
  console.log(`Reused Hermes cron job ${existing} (${jobName}).`);
  process.exit(0);
}

const prompt = [
  '本次脚本已经完成通信标准、O-RAN、AI-RAN、论文等资讯同步。',
  '请只根据脚本输出做一个简短状态摘要，不要额外抓取网页。',
  '完整资讯已经写入本地 Web 系统的数据文件。'
].join('\n');

const created = await runHermes([
  'cron',
  'create',
  schedule,
  prompt,
  '--name',
  jobName,
  '--deliver',
  'local',
  '--script',
  hermesScriptName,
  '--workdir',
  rootDir
]);

const afterCreate = await runHermes(['cron', 'list']);
const jobId = findExistingJob(afterCreate, jobName) || findCreatedJobId(created);
if (!jobId) {
  throw new Error(`Hermes job was created but the job id could not be detected.\n${created}`);
}

await saveHermesJob(jobId, jobName);
console.log(`Registered Hermes cron job ${jobId} (${jobName}) on schedule "${schedule}".`);

async function runHermes(args) {
  const { stdout, stderr } = await execFileAsync(hermesBin, args, {
    cwd: rootDir,
    timeout: 30000
  });
  return [stdout, stderr].filter(Boolean).join('\n');
}

function findExistingJob(output, name) {
  const lines = output.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i].includes(`Name:`) || !lines[i].includes(name)) continue;
    for (let j = i - 1; j >= 0; j -= 1) {
      const match = lines[j].match(/\b([a-f0-9]{12})\b/);
      if (match) return match[1];
    }
  }
  return null;
}

function findCreatedJobId(output) {
  return output.match(/\b([a-f0-9]{12})\b/)?.[1] || null;
}

async function ensureHermesWrapper() {
  await fs.mkdir(hermesScriptsDir, { recursive: true });
  const wrapper = `#!/usr/bin/env python3
import subprocess
import sys

ROOT = ${JSON.stringify(rootDir)}

result = subprocess.run(
    ["npm", "run", "sync", "--silent"],
    cwd=ROOT,
    text=True,
    capture_output=True,
    timeout=180,
)

if result.stdout:
    print(result.stdout)
if result.stderr:
    print(result.stderr, file=sys.stderr)
sys.exit(result.returncode)
`;
  await fs.writeFile(hermesScriptPath, wrapper, 'utf8');
  await fs.chmod(hermesScriptPath, 0o755);
}
