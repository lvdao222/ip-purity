import fs from 'node:fs';
import path from 'node:path';
import { vergeDir } from '../config.ts';

export interface Discovered {
  controller: string;
  secret: string;
  mixedPort: number;
  source: string;
}

function readKey(text: string, key: string): string | null {
  const re = new RegExp(`^${key}:\\s*(.+)$`, 'm');
  const m = re.exec(text);
  if (!m) return null;
  return m[1].trim().replace(/^['"]|['"]$/g, '');
}

export function discoverClash(): Discovered | null {
  const configPath = path.join(vergeDir(), 'config.yaml');
  if (!fs.existsSync(configPath)) return null;

  try {
    const text = fs.readFileSync(configPath, 'utf8');
    const controller = readKey(text, 'external-controller');
    if (!controller) return null;
    const secret = readKey(text, 'secret') ?? '';
    const mixedPort = Number(readKey(text, 'mixed-port') ?? 7897);
    return { controller, secret, mixedPort, source: configPath };
  } catch {
    return null;
  }
}

export function runtimeConfigPath(): string | null {
  const candidates = ['clash-verge.yaml', 'config.yaml'].map((f) => path.join(vergeDir(), f));
  for (const file of candidates) {
    if (fs.existsSync(file)) return file;
  }
  return null;
}

export function findMihomo(): string | null {
  const candidates = [
    process.env.MIHOMO_PATH,
    'D:\\Program Files\\Clash Verge\\verge-mihomo.exe',
    'C:\\Program Files\\Clash Verge\\verge-mihomo.exe',
    path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Clash Verge', 'verge-mihomo.exe'),
    path.join(vergeDir(), 'verge-mihomo.exe'),
  ].filter((v): v is string => Boolean(v));

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}
