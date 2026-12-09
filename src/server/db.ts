import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, ensureDirs } from './config.ts';
import type { NodeReport } from './types.ts';

let db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (db) return db;
  ensureDirs();
  db = new DatabaseSync(path.join(DATA_DIR, 'purity.db'));
  db.exec(`
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      started_at INTEGER NOT NULL,
      finished_at INTEGER,
      total INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL,
      node TEXT NOT NULL,
      ip TEXT NOT NULL,
      country TEXT,
      asn INTEGER,
      score INTEGER NOT NULL,
      grade TEXT NOT NULL,
      leaked INTEGER NOT NULL DEFAULT 0,
      payload TEXT NOT NULL,
      measured_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_reports_node ON reports(node, measured_at DESC);
    CREATE INDEX IF NOT EXISTS idx_reports_run ON reports(run_id);
  `);
  return db;
}

export function createRun(id: string, kind: string, total: number): void {
  getDb()
    .prepare('INSERT INTO runs (id, kind, started_at, total) VALUES (?, ?, ?, ?)')
    .run(id, kind, Date.now(), total);
}

export function finishRun(id: string): void {
  getDb().prepare('UPDATE runs SET finished_at = ? WHERE id = ?').run(Date.now(), id);
}

export function saveReport(runId: string, report: NodeReport): void {
  getDb()
    .prepare(
      `INSERT INTO reports (run_id, node, ip, country, asn, score, grade, leaked, payload, measured_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      runId,
      report.node,
      report.ip,
      report.profile?.countryCode ?? null,
      report.profile?.asn ?? null,
      report.score,
      report.grade,
      report.dns.severity === 'leak' ? 1 : 0,
      JSON.stringify(report),
      report.measuredAt,
    );
}

export interface RunRow {
  id: string;
  kind: string;
  started_at: number;
  finished_at: number | null;
  total: number;
  reports: number;
  avg_score: number | null;
}

export function listRuns(limit = 30): RunRow[] {
  return getDb()
    .prepare(
      `SELECT r.id, r.kind, r.started_at, r.finished_at, r.total,
              COUNT(p.id) AS reports, ROUND(AVG(CASE WHEN p.grade <> 'F' THEN p.score END)) AS avg_score
       FROM runs r LEFT JOIN reports p ON p.run_id = r.id
       GROUP BY r.id ORDER BY r.started_at DESC LIMIT ?`,
    )
    .all(limit) as unknown as RunRow[];
}

export function listReports(runId?: string, limit = 200): NodeReport[] {
  const rows = runId
    ? (getDb()
        .prepare('SELECT payload FROM reports WHERE run_id = ? ORDER BY score DESC LIMIT ?')
        .all(runId, limit) as { payload: string }[])
    : (getDb()
        .prepare('SELECT payload FROM reports ORDER BY measured_at DESC LIMIT ?')
        .all(limit) as { payload: string }[]);
  return rows.map((r) => JSON.parse(r.payload) as NodeReport);
}

export function latestRunReports(limit = 200): NodeReport[] {
  const row = getDb()
    .prepare('SELECT id FROM runs ORDER BY started_at DESC LIMIT 1')
    .get() as { id: string } | undefined;
  if (!row) return [];
  return listReports(row.id, limit);
}

export function pruneFailedRuns(): number {
  const rows = getDb()
    .prepare(
      `SELECT r.id FROM runs r
       WHERE NOT EXISTS (
         SELECT 1 FROM reports p WHERE p.run_id = r.id AND p.grade <> 'F'
       )`,
    )
    .all() as { id: string }[];
  const del = getDb().prepare('DELETE FROM reports WHERE run_id = ?');
  const delRun = getDb().prepare('DELETE FROM runs WHERE id = ?');
  for (const row of rows) {
    del.run(row.id);
    delRun.run(row.id);
  }
  return rows.length;
}

export function nodeHistory(node: string, limit = 30): { score: number; measuredAt: number; ip: string }[] {
  return getDb()
    .prepare(
      'SELECT score, measured_at AS measuredAt, ip FROM reports WHERE node = ? ORDER BY measured_at DESC LIMIT ?',
    )
    .all(node, limit) as unknown as { score: number; measuredAt: number; ip: string }[];
}

export function dbSize(): number {
  try {
    return fs.statSync(path.join(DATA_DIR, 'purity.db')).size;
  } catch {
    return 0;
  }
}
