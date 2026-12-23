// Starts a throwaway copy of LIFE OS for the browser and account tests.
import { exec, spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';

const WRANGLER = 'node node_modules/wrangler/bin/wrangler.js'; // quicker to start than npx

export function sandbox(port) {
  const dir = mkdtempSync(join(tmpdir(), 'lifeos-'));
  const url = `http://localhost:${port}`;
  let child;
  const ready = promisify(exec)(`${WRANGLER} d1 migrations apply life-os --local --persist-to "${dir}"`);
  const stop = async () => {
    if (!child) return;
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', child.pid, '/T', '/F']); else process.kill(-child.pid);
    child = null;
    await new Promise((r) => setTimeout(r, 1000));
  };
  return {
    url, stop,
    async start(vars = {}) {
      await ready;
      if (await fetch(url).then(() => true, () => false)) throw new Error(`Port ${port} is taken, perhaps by an earlier test that was cut short.`);
      const flags = Object.entries(vars).map(([k, v]) => `--var ${k}:${v}`).join(' ');
      child = spawn(`${WRANGLER} dev test/app.js --local --test-scheduled --port ${port} --inspector-port ${port + 1000} --persist-to "${dir}" ${flags}`, { shell: true, stdio: 'ignore', detached: process.platform !== 'win32' });
      for (let i = 0; i < 80; i++) {
        try { if ((await fetch(url + '/api/config')).ok) return; } catch {}
        await new Promise((r) => setTimeout(r, 400));
      }
      throw new Error('LIFE OS did not start');
    },
    /** Looks in the database itself. */
    query(sql) {
      const folder = join(dir, 'v3/d1/miniflare-D1DatabaseObject'), db = new DatabaseSync(join(folder, readdirSync(folder).find((f) => /^[0-9a-f]+\.sqlite$/.test(f))), { readOnly: true });
      try { return db.prepare(sql).all(); } finally { db.close(); }
    },
    async close() { await stop(); try { rmSync(dir, { recursive: true, force: true }); } catch {} },
  };
}
