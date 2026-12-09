import { useState } from 'react';
import { api } from '../api.ts';
import { Report } from '../components/Report.tsx';
import type { NodeReport } from '../types.ts';

interface Props {
  connected: boolean;
  report: NodeReport | null;
  onReport: (report: NodeReport | null) => void;
}

export function Overview({ connected, report, onReport }: Props) {
  const [ip, setIp] = useState('');
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fast, setFast] = useState(false);

  const run = async (mode: 'clash' | 'direct') => {
    setLoading(mode);
    setError(null);
    try {
      onReport(await api.detectCurrent(mode, fast));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(null);
    }
  };

  const lookup = async () => {
    if (!ip.trim()) return;
    setLoading('ip');
    setError(null);
    try {
      onReport(await api.detectIp(ip.trim()));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(null);
    }
  };

  return (
    <>
      <div className="panel">
        <div className="panel-head">
          <h2>单次检测</h2>
          <span>{connected ? '通过 Clash 出口' : 'Clash 未连接'}</span>
        </div>
        <div className="row" style={{ marginBottom: 12 }}>
          <button
            className="btn primary"
            disabled={loading !== null || !connected}
            onClick={() => run('clash')}
          >
            {loading === 'clash' ? <span className="spinner" /> : null} 检测当前代理出口
          </button>
          <button className="btn" disabled={loading !== null} onClick={() => run('direct')}>
            {loading === 'direct' ? <span className="spinner" /> : null} 检测直连出口
          </button>
          <label className="switch">
            <input type="checkbox" checked={fast} onChange={(e) => setFast(e.target.checked)} />
            快速模式
          </label>
        </div>
        <div className="row">
          <input
            className="input"
            style={{ flex: 1, minWidth: 220 }}
            placeholder="或输入任意 IP 查询，例如 1.1.1.1"
            value={ip}
            onChange={(e) => setIp(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && lookup()}
          />
          <button className="btn" disabled={loading !== null || !ip.trim()} onClick={lookup}>
            {loading === 'ip' ? <span className="spinner" /> : null} 查询 IP
          </button>
        </div>
        {error && <div className="error" style={{ marginTop: 12 }}>{error}</div>}
      </div>

      {report ? (
        <Report report={report} />
      ) : (
        <div className="panel">
          <div className="empty">
            点击上方按钮开始检测
            <div className="dim" style={{ marginTop: 6, fontSize: 12 }}>
              IP 画像、风险标记、黑名单、DNS 一致性、流媒体与 AI 解锁
            </div>
          </div>
        </div>
      )}
    </>
  );
}
