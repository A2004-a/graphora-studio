import React, { useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';

type BottomTab = 'console' | 'history' | 'results' | 'diagnostics';

export const BottomPanels: React.FC = () => {
  const { project, consoleEntries, preferences, setPreferences, engineOnline, openDocument } = useAppStore();
  const [tab, setTab] = useState<BottomTab>('console');

  if (!preferences.showBottomPanel) {
    return (
      <div className="bottom-tabs" style={{ borderTop: '1px solid var(--border-subtle)' }}>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Workspace Panels Collapsed</span>
        <button
          className="icon-btn"
          onClick={() => setPreferences((p) => ({ ...p, showBottomPanel: true }))}
          title="Expand bottom panel"
        >
          <ChevronUp size={14} />
        </button>
      </div>
    );
  }

  return (
    <section className="bottom-dock" style={{ height: preferences.bottomPanelHeight }}>
      <div className="bottom-tabs">
        <div style={{ display: 'flex', gap: 4 }}>
          {(
            [
              ['console', `Console (${consoleEntries.length})`],
              ['history', `Analysis History (${project.history.length})`],
              ['results', `Results (${project.analyses.length})`],
              ['diagnostics', 'Diagnostics'],
            ] as [BottomTab, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              className="btn"
              style={{
                height: 22,
                fontSize: 11,
                borderColor: tab === id ? 'var(--accent)' : 'transparent',
                background: tab === id ? 'var(--accent-soft)' : 'transparent',
                color: tab === id ? 'var(--accent)' : 'var(--text-secondary)',
              }}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          className="icon-btn"
          onClick={() => setPreferences((p) => ({ ...p, showBottomPanel: false }))}
          title="Collapse bottom panel"
        >
          <ChevronDown size={14} />
        </button>
      </div>

      <div className="bottom-content">
        {tab === 'console' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {[...consoleEntries].reverse().map((entry) => (
              <div
                key={entry.id}
                className="mono"
                style={{
                  fontSize: 11.5,
                  color:
                    entry.level === 'error'
                      ? 'var(--danger)'
                      : entry.level === 'warn'
                        ? 'var(--warning)'
                        : entry.level === 'success'
                          ? 'var(--success)'
                          : 'var(--text-primary)',
                }}
              >
                <span style={{ color: 'var(--text-muted)' }}>[{entry.timestamp}]</span> {entry.message}
                {entry.details ? ` — ${entry.details}` : ''}
              </div>
            ))}
          </div>
        )}

        {tab === 'history' && (
          <table className="sci-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Operation</th>
                <th>Method</th>
                <th>Inputs</th>
                <th>Result Summary</th>
              </tr>
            </thead>
            <tbody>
              {project.history.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ color: 'var(--text-muted)' }}>
                    No analysis operations recorded yet. Operations (fits, peaks, FFT, transforms, statistics) log automatically for reproducibility.
                  </td>
                </tr>
              ) : (
                project.history.map((h) => (
                  <tr key={h.id}>
                    <td className="mono">{new Date(h.timestamp).toLocaleTimeString()}</td>
                    <td>{h.operation}</td>
                    <td className="mono">{h.method}</td>
                    <td>{h.inputSummary}</td>
                    <td>{h.resultSummary}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}

        {tab === 'results' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {project.analyses.length === 0 ? (
              <div style={{ color: 'var(--text-muted)' }}>
                No saved analysis reports yet. Run Curve Fitting, Peak Analysis, FFT, Statistics, or Knife-Edge Beam Lab.
              </div>
            ) : (
              project.analyses.map((a) => (
                <div
                  key={a.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 10px',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 4,
                    background: 'var(--bg-surface)',
                  }}
                >
                  <div>
                    <strong>{a.name}</strong> <span className="badge">{a.kind}</span>
                    <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>{a.summary}</div>
                  </div>
                  <button className="btn" onClick={() => openDocument(a.id, 'analysis', a.name)}>
                    Open Report
                  </button>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'diagnostics' && (
          <div className="mono" style={{ fontSize: 11.5, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
            <div>Scientific Kernel: {engineOnline ? 'ONLINE (Python 3.14 SciPy/NumPy/SymPy)' : 'OFFLINE'}</div>
            <div>Project Format: v{project.formatVersion}</div>
            <div>Workbooks: {project.workbooks.length} | Graphs: {project.graphs.length}</div>
            <div>Matrices: {project.matrices.length} | Images: {project.images.length} | Figures: {project.figures.length}</div>
            <div>Autosave: {project.settings.autosaveEnabled ? `Every ${project.settings.autosaveIntervalSec}s` : 'Disabled'}</div>
          </div>
        )}
      </div>
    </section>
  );
};
