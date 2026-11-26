import React, { useState } from 'react';
import { Download, Play, Plus } from 'lucide-react';
import type { AnalysisResultDocument, ReportDocument, ScriptDocument } from '../../types/project';
import { callEngine } from '../../services/engineClient';
import { saveExportedBinary } from '../../services/desktopStorage';
import { useAppStore } from '../../store/useAppStore';

export const AnalysisResultView: React.FC<{ doc: AnalysisResultDocument }> = ({ doc }) => {
  const payload = doc.payload;
  const params = Array.isArray(payload.parameters) ? (payload.parameters as Record<string, unknown>[]) : null;
  const metrics = (payload.metrics as Record<string, unknown>) || null;
  const peaks = Array.isArray(payload.peaks) ? (payload.peaks as Record<string, unknown>[]) : null;
  const warnings = Array.isArray(payload.warnings) ? (payload.warnings as string[]) : [];

  return (
    <div style={{ padding: 18, overflow: 'auto', height: '100%' }}>
      <h2 style={{ margin: '0 0 6px 0', fontSize: 16 }}>{doc.name}</h2>
      <div style={{ color: 'var(--text-secondary)', marginBottom: 14 }}>
        <span className="badge" style={{ marginRight: 8 }}>{doc.kind.toUpperCase()}</span>
        {doc.summary}
      </div>

      {warnings.length > 0 && (
        <div className="alert alert-warn">
          {warnings.join(' | ')}
        </div>
      )}

      {typeof payload.equation === 'string' && (
        <div className="alert alert-info mono">Model Equation: {payload.equation}</div>
      )}

      {params && (
        <>
          <h4 className="prop-group-title">Parameter Estimates & Uncertainties</h4>
          <table className="sci-table mono" style={{ marginBottom: 16 }}>
            <thead>
              <tr>
                <th>Parameter</th>
                <th>Estimate</th>
                <th>Std Error (1σ)</th>
                <th>95% CI Lower</th>
                <th>95% CI Upper</th>
                <th>Fixed</th>
              </tr>
            </thead>
            <tbody>
              {params.map((row, i) => (
                <tr key={i}>
                  <td>{String(row.name)}</td>
                  <td>{typeof row.value === 'number' ? row.value.toPrecision(6) : String(row.value)}</td>
                  <td>{typeof row.stdError === 'number' ? row.stdError.toPrecision(5) : '—'}</td>
                  <td>{typeof row.ci95Lower === 'number' ? row.ci95Lower.toPrecision(6) : '—'}</td>
                  <td>{typeof row.ci95Upper === 'number' ? row.ci95Upper.toPrecision(6) : '—'}</td>
                  <td>{row.fixed ? 'Yes' : 'No'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {metrics && (
        <>
          <h4 className="prop-group-title">Goodness of Fit & Diagnostics</h4>
          <table className="sci-table mono" style={{ marginBottom: 16 }}>
            <tbody>
              {Object.entries(metrics).map(([k, v]) => (
                <tr key={k}>
                  <th>{k}</th>
                  <td>{typeof v === 'number' ? v.toPrecision(6) : String(v ?? '—')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {peaks && (
        <>
          <h4 className="prop-group-title">Detected Peaks ({peaks.length})</h4>
          <table className="sci-table mono" style={{ marginBottom: 16 }}>
            <thead>
              <tr>
                <th>#</th>
                <th>Center X</th>
                <th>Height</th>
                <th>FWHM</th>
                <th>Integrated Area</th>
              </tr>
            </thead>
            <tbody>
              {peaks.map((pk, idx) => (
                <tr key={idx}>
                  <td>{idx + 1}</td>
                  <td>{typeof pk.center === 'number' ? pk.center.toPrecision(6) : String(pk.center)}</td>
                  <td>{typeof pk.height === 'number' ? pk.height.toPrecision(6) : String(pk.height)}</td>
                  <td>{typeof pk.fwhm === 'number' ? pk.fwhm.toPrecision(5) : String(pk.fwhm)}</td>
                  <td>{typeof pk.area === 'number' ? pk.area.toPrecision(6) : String(pk.area)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h4 className="prop-group-title">Structured Payload Output</h4>
      <pre
        className="mono"
        style={{
          background: 'var(--bg-panel)',
          border: '1px solid var(--border-subtle)',
          padding: 12,
          borderRadius: 6,
          fontSize: 11.5,
          overflowX: 'auto',
          maxHeight: 340,
        }}
      >
        {JSON.stringify(payload, null, 2)}
      </pre>
    </div>
  );
};

export const ReportView: React.FC<{ report: ReportDocument }> = ({ report }) => {
  const { project, updateProject, logConsole } = useAppStore();
  const [exporting, setExporting] = useState(false);

  const insertAnalysisSummaries = () => {
    const snippet = project.analyses
      .map((a) => `- **${a.name}** (${a.kind}): ${a.summary}`)
      .join('\n');
    if (!snippet) {
      logConsole('warn', 'No analysis results available to insert.');
      return;
    }
    updateProject((p) => ({
      ...p,
      reports: p.reports.map((r) =>
        r.id === report.id
          ? { ...r, markdown: `${r.markdown}\n\n## Verified Analysis Results\n${snippet}\n`, updatedAt: new Date().toISOString() }
          : r,
      ),
    }));
  };

  const exportReport = async (format: 'html' | 'pdf') => {
    setExporting(true);
    try {
      const resolvedGraphs = project.graphs.map((g) => ({
        title: g.title,
        chartType: g.chartType,
        style: g.style,
        xAxis: g.axes.find((a) => a.position === 'bottom') ?? g.axes[0],
        yAxis: g.axes.find((a) => a.position === 'left') ?? g.axes[1] ?? g.axes[0],
        curves: g.curves.map((c) => {
          if (c.inlineX && c.inlineY) return { ...c, x: c.inlineX, y: c.inlineY };
          const wb = project.workbooks.find((w) => w.id === c.workbookId);
          const sh = wb?.sheets.find((s) => s.id === c.sheetId);
          return {
            ...c,
            x: sh?.columns.find((col) => col.id === c.xColId)?.values ?? [],
            y: sh?.columns.find((col) => col.id === c.yColId)?.values ?? [],
          };
        }),
      }));
      const res = await callEngine<{ format: string; byteSize: number; base64: string }>('/api/v1/export/report', {
        format,
        title: report.name,
        markdown: report.markdown,
        graphs: resolvedGraphs,
        analyses: project.analyses,
      });
      await saveExportedBinary(
        `${report.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.${res.format}`,
        res.base64,
        format === 'html' ? 'text/html' : 'application/pdf',
        res.format,
      );
      logConsole('success', `Exported scientific report as ${format.toUpperCase()}.`);
    } catch (err) {
      logConsole('error', 'Report export failed', err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: 14, gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <strong style={{ marginRight: 'auto' }}>{report.name}</strong>
        <button className="btn" onClick={insertAnalysisSummaries}>
          <Plus size={13} /> Insert Analysis Summaries
        </button>
        <button className="btn" disabled={exporting} onClick={() => exportReport('html')}>
          <Download size={13} /> Export HTML
        </button>
        <button className="btn btn-primary" disabled={exporting} onClick={() => exportReport('pdf')}>
          <Download size={13} /> Export PDF
        </button>
      </div>
      <textarea
        className="textarea mono"
        style={{ flex: 1 }}
        value={report.markdown}
        onChange={(e) =>
          updateProject((p) => ({
            ...p,
            reports: p.reports.map((r) =>
              r.id === report.id ? { ...r, markdown: e.target.value, updatedAt: new Date().toISOString() } : r,
            ),
          }))
        }
      />
    </div>
  );
};

export const ScriptEditorView: React.FC<{ script: ScriptDocument }> = ({ script }) => {
  const { project, updateProject, logConsole, appendHistory } = useAppStore();
  const [confirmed, setConfirmed] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runScript = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await callEngine<{
        logs: string[];
        createdColumns: {
          sheetName: string;
          columnName: string;
          role: string;
          units: string;
          values: number[];
        }[];
      }>('/api/v1/script/run', {
        confirmed,
        code: script.code,
        workbooks: project.workbooks,
      });

      updateProject((p) => {
        let nextWbs = p.workbooks;
        if (res.createdColumns.length) {
          nextWbs = p.workbooks.map((wb) => ({
            ...wb,
            sheets: wb.sheets.map((sh) => {
              const additions = res.createdColumns.filter((c) => c.sheetName === sh.name);
              if (!additions.length) return sh;
              return {
                ...sh,
                columns: [
                  ...sh.columns,
                  ...additions.map((a) => ({
                    id: `col-${crypto.randomUUID().slice(0, 8)}`,
                    name: a.columnName,
                    description: `Generated by script '${script.name}'`,
                    units: a.units,
                    role: (a.role as 'Y') || 'Y',
                    dataType: 'float' as const,
                    width: 120,
                    values: a.values,
                  })),
                ],
              };
            }),
          }));
        }
        return {
          ...p,
          workbooks: nextWbs,
          scripts: p.scripts.map((s) =>
            s.id === script.id ? { ...s, lastLogs: res.logs, updatedAt: new Date().toISOString() } : s,
          ),
        };
      });
      appendHistory({
        operation: 'Automation Script',
        inputSummary: script.name,
        parameters: { createdColumns: res.createdColumns.length },
        method: 'Sandboxed Python Project Script API',
        resultSummary: res.logs[0] || `Executed (${res.createdColumns.length} derived columns)`,
      });
      logConsole('success', `Script '${script.name}' executed.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: 12, gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
          Available globals: <code className="mono">np</code>, <code className="mono">math</code>,{' '}
          <code className="mono">stats</code>, <code className="mono">signal</code>,{' '}
          <code className="mono">integrate</code>, <code className="mono">project</code>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            Confirm execution on project datasets
          </label>
          <button className="btn btn-primary" disabled={!confirmed || running} onClick={runScript}>
            <Play size={13} /> {running ? 'Running...' : 'Run Script'}
          </button>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      <textarea
        className="textarea mono"
        style={{ flex: 1, minHeight: 200 }}
        value={script.code}
        onChange={(e) =>
          updateProject((p) => ({
            ...p,
            scripts: p.scripts.map((s) => (s.id === script.id ? { ...s, code: e.target.value } : s)),
          }))
        }
      />

      <div
        className="mono"
        style={{
          height: 120,
          overflowY: 'auto',
          border: '1px solid var(--border-subtle)',
          background: 'var(--bg-panel)',
          padding: 8,
          borderRadius: 4,
          fontSize: 11.5,
        }}
      >
        <div style={{ fontWeight: 700, marginBottom: 4 }}>Script Output:</div>
        {script.lastLogs.length === 0 ? (
          <span style={{ color: 'var(--text-muted)' }}>No output yet.</span>
        ) : (
          script.lastLogs.map((ln, idx) => <div key={idx}>{ln}</div>)
        )}
      </div>
    </div>
  );
};
