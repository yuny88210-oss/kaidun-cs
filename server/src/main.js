import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadConfig, ensureDirs } from './config.js';
import { createLogger } from './logger.js';
import { openDatabase, TeamStore } from './store.js';
import { createApp } from './app.js';
import { scheduleBackups } from './backup.js';

function ensureBootstrapToken(config) {
  if (config.bootstrapToken) return { token: config.bootstrapToken, source: 'env' };
  const dataRoot = config.root;
  fs.mkdirSync(dataRoot, { recursive: true });
  const file = path.join(dataRoot, 'bootstrap-token.txt');
  if (!fs.existsSync(file)) {
    const token = crypto.randomBytes(9).toString('base64url');
    fs.writeFileSync(file, token, { mode: 0o600 });
  }
  config.bootstrapToken = fs.readFileSync(file, 'utf8').trim();
  return { token: config.bootstrapToken, source: file };
}

export function startServer(env = process.env) {
  const config = loadConfig(env);
  ensureDirs(config);
  // File logging only: a synchronous console write can block the event loop
  // when the Windows console is paused in selection mode.
  const logger = createLogger(config.logDir, { quiet: true });
  const bootstrap = ensureBootstrapToken(config);
  const db = openDatabase(config.dbFile);
  const store = new TeamStore(db, config);
  store.ensureTeam(config.teamName);
  const app = createApp({ store, config, logger });
  const backups = scheduleBackups({ config, db, logger });

  const announce = message => {
    logger.info(message);
    try { console.log(`[${new Date().toISOString()}] [INFO] ${message}`); } catch { /* ignore */ }
  };
  announce(`[team] log file: ${path.join(config.logDir, `server-${new Date().toISOString().slice(0, 10)}.log`)}`);
  if (store.countMembers() === 0) {
    announce(`[team] not initialized yet. Open the plugin settings to create the first admin.`);
    announce(`[team] bootstrap token (${bootstrap.source}): ${bootstrap.token}`);
  } else {
    announce(`[team] ready with ${store.countMembers()} member(s); data at ${config.dbFile}`);
  }

  app.server.listen(config.port, config.host, () => {
    announce(`[team] Kaidun team server listening on http://${config.host}:${config.port} (health: /api/v1/healthz)`);
  });

  const shutdown = (signal) => {
    logger.info(`[team] shutting down (${signal})`);
    try { backups.stop(); } catch { /* ignore */ }
    try { app.hub.closeAll(); } catch { /* ignore */ }
    app.server.close(() => {
      try { db.close(); } catch { /* ignore */ }
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  return { config, logger, db, store, app, backups };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  startServer();
}
