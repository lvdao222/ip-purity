import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..', '..');
export const DATA_DIR = path.join(ROOT, 'data');
export const RUNTIME_DIR = path.join(ROOT, '.runtime');
export const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
export const PORT = Number(process.env.PORT ?? 7788);

export function vergeDir(): string {
  return (
    process.env.CLASH_VERGE_DIR ??
    path.join(os.homedir(), 'AppData', 'Roaming', 'io.github.clash-verge-rev.clash-verge-rev')
  );
}

export interface Settings {
  controller: string | null;
  secret: string | null;
  mihomoPath: string | null;
  proxy: string;
  localCountry: string;
  keys: {
    proxycheck: string;
    ipinfo: string;
    ipqs: string;
    abuseipdb: string;
  };
  batch: {
    workers: number;
    concurrency: number;
    timeoutMs: number;
  };
}

const DEFAULTS: Settings = {
  controller: null,
  secret: null,
  mihomoPath: null,
  proxy: 'http://127.0.0.1:7897',
  localCountry: 'CN',
  keys: { proxycheck: '', ipinfo: '', ipqs: '', abuseipdb: '' },
  batch: { workers: 4, concurrency: 6, timeoutMs: 15000 },
};

export function ensureDirs(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(RUNTIME_DIR, { recursive: true });
}

export function loadSettings(): Settings {
  ensureDirs();
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) as Partial<Settings>;
    return {
      ...DEFAULTS,
      ...raw,
      keys: { ...DEFAULTS.keys, ...(raw.keys ?? {}) },
      batch: { ...DEFAULTS.batch, ...(raw.batch ?? {}) },
    };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function saveSettings(next: Settings): Settings {
  ensureDirs();
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next, null, 2), 'utf8');
  return next;
}
