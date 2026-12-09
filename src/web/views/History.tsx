import { useEffect, useState } from 'react';
import { api } from '../api.ts';
import type { NodeReport } from '../types.ts';

interface RunRow {
  id: string;
  kind: string;
  started_at: number;
  finished_at: number | null;
  total: number;
  reports: number;
  avg_score: number | null;
}

export function History() {
  const [runs, setRuns] = useState<RunRow[]>([]);
  const [reports, setReports] = useState<NodeReport[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pruning, setPruning] = useState(false);

  const load = () => {
    api
      .history()
      .then((data) => {
        setRuns(data.runs as RunRow[]);
        setReports(data.reports);
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  };

  useEffect(load, []);

  const prune = async () => {
    setPruning(true);
    try {
      await fetch('/api/history/prune', { method: 'POST' });
      load();
    } finally {
      setPruning(false);
    }
  };

  if (error) return <div className="panel error">{error}</div>;

  return (
    <>
      <div className="panel">
        <div className="panel-head">
          <h2>检测历史</h2>
          <div className="row">
            <span>{runs.length} 次</span>
            <button className="btn small" onClick={prune} disabled={pruning}>
              清理全部失败的记录
            </button>
          </div>
        </div>
        {runs.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>时间</th>
                  <th>类型</th>
                  <th>节点数</th>
                  <th>平均分</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => (
                  <tr key={run.id}>
                    <td className="mono">{new Date(run.started_at).toLocaleString()}</td>
                    <td>{run.kind}</td>
                    <td>
                      {run.reports}/{run.total}
                    </td>
                    <td className="score-cell">{run.avg_score ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">还没有记录</div>
        )}
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>最近结果</h2>
          <span>{reports.length} 条</span>
        </div>
        {reports.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>时间</th>
                  <th>节点</th>
                  <th>IP</th>
                  <th>分数</th>
                </tr>
              </thead>
              <tbody>
                {reports.slice(0, 100).map((report, i) => (
                  <tr key={`${report.node}-${report.measuredAt}-${i}`}>
                    <td className="mono">{new Date(report.measuredAt).toLocaleString()}</td>
                    <td>{report.node}</td>
                    <td className="mono">{report.ip}</td>
                    <td className="score-cell">
                      {report.score} <span className="dim">{report.grade}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">还没有结果</div>
        )}
      </div>
    </>
  );
}
