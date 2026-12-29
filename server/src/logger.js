import fs from 'node:fs';
import path from 'node:path';

function stamp(date = new Date()) {
  return date.toISOString();
}

export function createLogger(logDir, { quiet = false } = {}) {
  fs.mkdirSync(logDir, { recursive: true });
  const write = (level, args) => {
    const line = `[${stamp()}] [${level}] ${args.map(a => (typeof a === 'string' ? a : (a instanceof Error ? a.stack || a.message : JSON.stringify(a)))).join(' ')}`;
    try {
      const day = new Date().toISOString().slice(0, 10);
      fs.appendFileSync(path.join(logDir, `server-${day}.log`), line + '\n');
    } catch { /* logging must never break the service */ }
    // Console output is opt-in: when the PowerShell window is in QuickEdit
    // selection mode, a synchronous console write can freeze the event loop.
    // The server runs with console output disabled so requests are never blocked.
    if (!quiet) {
      try { console.log(line); } catch { /* console must never break the service */ }
    }
  };
  return {
    info: (...args) => write('INFO', args),
    warn: (...args) => write('WARN', args),
    error: (...args) => write('ERROR', args),
    debug: (...args) => write('DEBUG', args),
  };
}
