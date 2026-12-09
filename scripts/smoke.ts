import { loadSettings } from '../src/server/config.ts';
import { getEgressIp } from '../src/server/detect/ip.ts';
import { buildReport } from '../src/server/detect/report.ts';

const proxy = process.argv[2] ?? 'http://127.0.0.1:7897';
const settings = loadSettings();

const egress = await getEgressIp(proxy);
console.log('egress', egress.ip);

const report = await buildReport({
  node: 'smoke',
  ip: egress.ip,
  proxy,
  settings,
  clientTimezone: 'Asia/Shanghai',
  fast: process.argv.includes('--fast'),
});

console.log(
  JSON.stringify(
    {
      ip: report.ip,
      profile: report.profile,
      risk: report.risk,
      blacklists: report.blacklists,
      dns: report.dns,
      unlocks: report.unlocks,
      score: report.score,
      grade: report.grade,
      items: report.items,
      failures: report.sources.filter((s) => !s.ok).map((s) => `${s.source}: ${s.error}`),
      durationMs: report.durationMs,
    },
    null,
    2,
  ),
);
