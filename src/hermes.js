import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readHermesConfig, saveHermesConfig } from './storage.js';

const execFileAsync = promisify(execFile);
const HERMES_BIN = process.env.HERMES_BIN || '/Users/homemac/.local/bin/hermes';

export async function getHermesState() {
  const config = await readHermesConfig();
  let cronList = '';
  try {
    const { stdout } = await execFileAsync(HERMES_BIN, ['cron', 'list'], { timeout: 15000 });
    cronList = stdout;
  } catch (error) {
    cronList = error.message;
  }
  return {
    ...config,
    hermesBin: HERMES_BIN,
    cronList
  };
}

export async function triggerHermesRun() {
  const config = await readHermesConfig();
  if (!config.jobId) {
    return {
      ok: false,
      skipped: true,
      message: 'Hermes job is not registered yet. Run npm run hermes:register first.'
    };
  }
  const { stdout, stderr } = await execFileAsync(HERMES_BIN, ['cron', 'run', config.jobId], { timeout: 20000 });
  return { ok: true, jobId: config.jobId, stdout, stderr };
}

export async function saveHermesJob(jobId, jobName = '通信资讯同步') {
  const config = await readHermesConfig();
  await saveHermesConfig({
    ...config,
    jobId,
    jobName,
    updatedAt: new Date().toISOString()
  });
}
