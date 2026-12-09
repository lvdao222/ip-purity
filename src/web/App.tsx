import { useEffect, useState } from 'react';
import { api } from './api.ts';
import type { ClashStatus, NodeReport } from './types.ts';
import { Overview } from './views/Overview.tsx';
import { Batch } from './views/Batch.tsx';
import { Fingerprint } from './views/Fingerprint.tsx';
import { History } from './views/History.tsx';
import { Settings } from './views/Settings.tsx';

type Tab = 'overview' | 'batch' | 'fingerprint' | 'history' | 'settings';

const TABS: { key: Tab; label: string }[] = [
  { key: 'overview', label: '单次检测' },
  { key: 'batch', label: '批量检测' },
  { key: 'fingerprint', label: '指纹' },
  { key: 'history', label: '历史' },
  { key: 'settings', label: '设置' },
];

export default function App() {
  const [tab, setTab] = useState<Tab>('overview');
  const [status, setStatus] = useState<ClashStatus>({ connected: false });
  const [report, setReport] = useState<NodeReport | null>(null);

  useEffect(() => {
    api.status().then(setStatus).catch(() => setStatus({ connected: false }));
  }, []);

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">IP</div>
          <div>
            <h1>IP 纯净度检测</h1>
            <p>本地运行 · 不干扰当前代理</p>
          </div>
        </div>
        <div className="status-pill" title={status.reason ?? status.base}>
          <span className={`dot ${status.connected ? 'ok' : 'err'}`} />
          {status.connected ? `Clash ${status.version}` : 'Clash 未连接'}
        </div>
      </header>

      <nav className="tabs">
        {TABS.map((item) => (
          <button
            key={item.key}
            className={`tab ${tab === item.key ? 'active' : ''}`}
            onClick={() => setTab(item.key)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {tab === 'overview' && (
        <Overview connected={status.connected} report={report} onReport={setReport} />
      )}
      {tab === 'batch' && <Batch status={status} />}
      {tab === 'fingerprint' && <Fingerprint report={report} onReport={setReport} />}
      {tab === 'history' && <History />}
      {tab === 'settings' && <Settings />}
    </div>
  );
}
