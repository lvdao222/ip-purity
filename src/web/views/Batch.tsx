import { useEffect, useMemo, useRef, useState } from 'react';
import { startBatch } from '../api.ts';
import { Report } from '../components/Report.tsx';
import type { BatchProgress, ClashStatus, NodeReport } from '../types.ts';
import { ATTRIBUTE_LABEL, SOURCE_LABEL } from '../labels.ts';

type SortKey = 'score' | 'node' | 'country' | 'asn' | 'fraud';

export function Batch({ status }: { status: ClashStatus }) {
  const [groups, setGroups] = useState<string[]>([]);
  const [fast, setFast] = useState(false);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<BatchProgress | null>(null);
  const [reports, setReports] = useState<NodeReport[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>('score');
  const [asc, setAsc] = useState(false);
  const [selected, setSelected] = useState<NodeReport | null>(null);
  const source = useRef<{ close: () => void } | null>(null);

  useEffect(() => () => source.current?.close(), []);

  useEffect(() => {
    fetch('/api/history/latest')
      .then((res) => res.json())
      .then((data: { reports?: NodeReport[] }) => {
        if (data.reports?.length && reports.length === 0) setReports(data.reports);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = () => {
    if (running) return;
    setRunning(true);
    setReports([]);
    setSelected(null);
    setError(null);
    setProgress(null);

    source.current = startBatch(
      { groups, fast },
      {
        onStart: (data) =>
          setProgress({ total: data.total, done: 0, running: [], failed: 0, startedAt: Date.now() }),
        onProgress: setProgress,
        onReport: (report) => setReports((prev) => [...prev, report]),
        onDone: () => {
          setRunning(false);
          source.current = null;
        },
        onError: (message) => {
          setError(message);
          setRunning(false);
        },
      },
    );
  };

  const stop = () => {
    source.current?.close();
    source.current = null;
    setRunning(false);
  };

  const sorted = useMemo(() => {
    const copy = [...reports];
    copy.sort((a, b) => {
      let diff = 0;
      if (sortKey === 'score') diff = a.score - b.score;
      else if (sortKey === 'node') diff = a.node.localeCompare(b.node);
      else if (sortKey === 'country')
        diff = (a.profile?.countryCode ?? '').localeCompare(b.profile?.countryCode ?? '');
      else if (sortKey === 'asn') diff = (a.profile?.asn ?? 0) - (b.profile?.asn ?? 0);
      else diff = (a.risk.fraudScore ?? 0) - (b.risk.fraudScore ?? 0);
      return asc ? diff : -diff;
    });
    return copy;
  }, [reports, sortKey, asc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setAsc(!asc);
    else {
      setSortKey(key);
      setAsc(key === 'node' || key === 'country');
    }
  };

  const pct = progress && progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <>
      <div className="panel">
        <div className="panel-head">
          <h2>批量检测</h2>
          <span>{status.connected ? `已连接 ${status.version}` : 'Clash 未连接'}</span>
        </div>

        <div className="row" style={{ marginBottom: 12 }}>
          <button className="btn primary" disabled={!status.connected || running} onClick={start}>
            {running ? <span className="spinner" /> : null} 检测全部节点
          </button>
          <button className="btn" disabled={!running} onClick={stop}>
            停止
          </button>
          <label className="switch">
            <input
              type="checkbox"
              checked={fast}
              disabled={running}
              onChange={(e) => setFast(e.target.checked)}
            />
            快速模式
          </label>
        </div>

        <div className="chips" style={{ marginBottom: 12 }}>
          {(status.groups ?? []).map((group) => {
            const active = groups.includes(group.name);
            return (
              <button
                key={group.name}
                className={`chip ${active ? 'good' : ''}`}
                style={{ cursor: 'pointer', background: active ? 'rgba(53,208,127,0.12)' : undefined }}
                disabled={running}
                onClick={() =>
                  setGroups((prev) =>
                    prev.includes(group.name)
                      ? prev.filter((g) => g !== group.name)
                      : [...prev, group.name],
                  )
                }
              >
                {group.name} <span className="dim">{group.count}</span>
              </button>
            );
          })}
        </div>

        <div className="dim" style={{ fontSize: 12 }}>
          不选分组时检测全部真实节点；选择分组只测这些分组下的节点。每个节点使用独立 sidecar，不干扰当前代理。
        </div>

        {progress && (
          <>
            <div className="progress">
              <i style={{ width: `${pct}%` }} />
            </div>
            <div className="row" style={{ justifyContent: 'space-between', fontSize: 12 }}>
              <span className="muted">
                {progress.done}/{progress.total} · 失败 {progress.failed}
                {progress.running.length ? ` · 进行中 ${progress.running.join(', ')}` : ''}
              </span>
              <span className="dim">{pct}%</span>
            </div>
          </>
        )}

        {error && <div className="error" style={{ marginTop: 12 }}>{error}</div>}
      </div>

      {reports.length > 0 && (
        <div className="panel">
          <div className="panel-head">
            <h2>节点排行</h2>
            <span>{reports.length} 个节点 · 延迟由 Clash Verge 实测</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th onClick={() => toggleSort('score')}>分数</th>
                  <th onClick={() => toggleSort('node')}>节点</th>
                  <th>IP</th>
                  <th onClick={() => toggleSort('country')}>地区</th>
                  <th onClick={() => toggleSort('asn')}>ASN</th>
                  <th>属性 / 来源</th>
                  <th title="复用 Clash Verge 10 分钟内的测试结果，过期或缺失时由 mihomo 实时补测">Clash 延迟</th>
                  <th onClick={() => toggleSort('fraud')} title="IPPure 官方 fraudScore；被 Cloudflare 拦截时回退 Scamalytics">
                    IPPure 系数
                  </th>
                  <th>DNS</th>
                  <th>解锁</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((report) => {
                  const okUnlocks = report.unlocks.filter((u) => u.status === 'ok').length;
                  return (
                    <tr
                      key={report.node}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setSelected(report)}
                    >
                      <td className="score-cell">
                        <span style={{ color: gradeColor(report.grade) }}>{report.score}</span>
                        <span className="dim"> {report.grade}</span>
                      </td>
                      <td>{report.node}</td>
                      <td className="mono">{report.ip || '—'}</td>
                      <td>{report.profile?.countryCode ?? '—'}</td>
                      <td className="mono">{report.profile?.asn ? `AS${report.profile.asn}` : '—'}</td>
                      <td>
                        {report.origin
                          ? `${ATTRIBUTE_LABEL[report.origin.attribute]} / ${SOURCE_LABEL[report.origin.source]}`
                          : '—'}
                      </td>
                      <td className="mono">
                        {typeof report.clashDelay === 'number' && report.clashDelay > 0
                          ? `${report.clashDelay}ms`
                          : report.clashDelay === null
                            ? '超时'
                            : '—'}
                      </td>
                      <td title={report.ippure ? 'IPPure 官方 API' : 'IPPure 不可用时回退'}>
                        {report.ippure?.fraudScore ?? report.risk.fraudScore ?? '—'}
                      </td>
                      <td>
                        {report.dns.severity === 'ok'
                          ? '一致'
                          : report.dns.severity === 'leak'
                            ? '泄露'
                            : report.dns.severity === 'warn'
                              ? '跨区'
                              : '—'}
                      </td>
                      <td>
                        {report.unlocks.length ? `${okUnlocks}/${report.unlocks.length}` : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {selected && (
        <Report
          report={selected}
          onSelect={async () => {
            try {
              const res = await fetch('/api/clash/select', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ group: '节点选择', node: selected.node }),
              });
              const data = (await res.json()) as { error?: string };
              if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
              alert('已即时切换，重启 Clash Verge 后会回退。如需长期生效请点「持久化」。');
            } catch (err) {
              alert(err instanceof Error ? err.message : String(err));
            }
          }}
          onPersist={async () => {
            const ok = confirm(
              `将把「节点选择」的当前值写入 profiles.yaml，重启 Verge 后仍保持。\n\n写入前会自动备份。继续？`,
            );
            if (!ok) return;
            try {
              const res = await fetch('/api/clash/persist', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                  group: '节点选择',
                  node: selected.node,
                  confirm: true,
                }),
              });
              const data = (await res.json()) as { error?: string; backup?: string };
              if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
              alert(`已写入 profiles.yaml\n备份：${data.backup}`);
            } catch (err) {
              alert(err instanceof Error ? err.message : String(err));
            }
          }}
        />
      )}
    </>
  );
}

function gradeColor(grade: NodeReport['grade']): string {
  return grade === 'A'
    ? '#35d07f'
    : grade === 'B'
      ? '#7ec96a'
      : grade === 'C'
        ? '#f5b544'
        : grade === 'D'
          ? '#f08a4b'
          : '#ff5d6c';
}
