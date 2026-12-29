import fs from 'node:fs';
import path from 'node:path';

function dateKey(date = new Date()) {
  const pad = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function sqlString(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

export function pruneBackups(config, logger) {
  const keepDays = Math.max(Number(config.backupRetentionDays) || 360, 1);
  const cutoff = Date.now() - keepDays * 24 * 60 * 60 * 1000;
  let removed = 0;
  let entries = [];
  try { entries = fs.readdirSync(config.backupDir, { withFileTypes: true }); } catch { return 0; }
  for (const entry of entries) {
    if (!entry.isDirectory() || !/^\d{4}-\d{2}-\d{2}$/.test(entry.name)) continue;
    const dir = path.join(config.backupDir, entry.name);
    const stamp = new Date(`${entry.name}T00:00:00`).getTime();
    if (Number.isFinite(stamp) && stamp < cutoff) {
      try { fs.rmSync(dir, { recursive: true, force: true }); removed += 1; } catch (error) { logger?.warn?.(`[backup] prune failed for ${entry.name}: ${error.message}`); }
    }
  }
  return removed;
}

export function runBackup({ config, db, logger, now = new Date() }) {
  const key = dateKey(now);
  const dir = path.join(config.backupDir, key);
  fs.mkdirSync(dir, { recursive: true });
  const dbTarget = path.join(dir, 'team.db');
  try {
    if (fs.existsSync(dbTarget)) fs.rmSync(dbTarget, { force: true });
    db.exec(`VACUUM INTO ${sqlString(dbTarget)}`);
    if (fs.existsSync(config.uploadsDir)) {
      const uploadsTarget = path.join(dir, 'uploads');
      fs.rmSync(uploadsTarget, { recursive: true, force: true });
      fs.cpSync(config.uploadsDir, uploadsTarget, { recursive: true });
    }
    fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ createdAt: now.toISOString(), dbBytes: fs.statSync(dbTarget).size }, null, 2));
    const removed = pruneBackups(config, logger);
    logger?.info?.(`[backup] created ${dir}; pruned ${removed} old backup(s)`);
    return { ok: true, dir, pruned: removed };
  } catch (error) {
    logger?.error?.(`[backup] failed: ${error instanceof Error ? error.message : String(error)}`);
    return { ok: false, dir, error: error instanceof Error ? error.message : String(error) };
  }
}

export function scheduleBackups({ config, db, logger, now = () => new Date() }) {
  const [hours, minutes] = String(config.backupTime || '02:30').split(':').map(Number);
  const target = [Number.isFinite(hours) ? hours : 2, Number.isFinite(minutes) ? minutes : 30];
  let lastRunDate = '';
  const tick = () => {
    try {
      const current = now();
      const key = dateKey(current);
      if (key !== lastRunDate && current.getHours() === target[0] && current.getMinutes() === target[1]) {
        lastRunDate = key;
        runBackup({ config, db, logger, now: current });
      }
    } catch (error) {
      logger?.error?.(`[backup] scheduler tick failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const timer = setInterval(tick, 30 * 1000);
  if (timer.unref) timer.unref();
  try { pruneBackups(config, logger); } catch { /* ignore */ }
  return {
    stop() { clearInterval(timer); },
    runNow() { return runBackup({ config, db, logger, now: now() }); },
  };
}
