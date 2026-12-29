import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function defaultRoot() {
  if (process.platform === 'win32') {
    const dir = 'D:\\kaidun-team';
    if (fs.existsSync('D:\\') || fs.existsSync(dir)) return dir;
  }
  return path.join(os.homedir(), '.kaidun-team');
}

export function loadConfig(env = process.env, options = {}) {
  const root = options.root || env.KAIDUN_TEAM_ROOT || defaultRoot();
  const dataDir = options.dataDir || env.KAIDUN_TEAM_DATA_DIR || path.join(root, 'data');
  return {
    root,
    host: options.host || env.KAIDUN_TEAM_HOST || '0.0.0.0',
    port: Number(options.port || env.KAIDUN_TEAM_PORT || 8787),
    dataDir,
    dbFile: path.join(dataDir, 'team.db'),
    uploadsDir: path.join(dataDir, 'uploads'),
    backupDir: options.backupDir || env.KAIDUN_TEAM_BACKUP_DIR || path.join(root, 'backups'),
    logDir: options.logDir || env.KAIDUN_TEAM_LOG_DIR || path.join(root, 'logs'),
    backupTime: options.backupTime || env.KAIDUN_TEAM_BACKUP_TIME || '02:30',
    backupRetentionDays: Number(options.backupRetentionDays || env.KAIDUN_TEAM_BACKUP_KEEP_DAYS || 360),
    bootstrapToken: options.bootstrapToken ?? env.ADMIN_BOOTSTRAP_TOKEN ?? '',
    teamName: options.teamName || env.KAIDUN_TEAM_NAME || 'Kaidun Team',
    sessionDays: Number(options.sessionDays || env.KAIDUN_TEAM_SESSION_DAYS || 30),
    maxAttachmentBytes: Number(options.maxAttachmentBytes || 4 * 1024 * 1024),
    maxRequestBodyBytes: Number(options.maxRequestBodyBytes || 30 * 1024 * 1024),
    maxMessagesPerConversationHistory: 200,
  };
}

export function ensureDirs(config) {
  for (const dir of [config.dataDir, config.uploadsDir, config.backupDir, config.logDir]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}
