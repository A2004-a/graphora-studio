import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Play, Plus, Trash2 } from 'lucide-react';
import type { WorkflowDocument, WorkflowStepSpec } from '../../types/project';
import { createDerivedColumn, imputeMissingValues, removeDuplicateRows } from '../../core/data/dataEngine';
import { createGraphTemplate, STYLE_PRESETS } from '../../core/project/projectManager';
import { callEngine } from '../../services/engineClient';
import { useAppStore } from '../../store/useAppStore';

interface Props {
  workflow: WorkflowDocument;
}

const STEP_KINDS: { kind: WorkflowStepSpec['kind']; label: string; defaultTitle: string; defaultParams: Record<string, string | number | boolean> }[] = [
  { kind: 'clean', label: 'Clean & Impute', defaultTitle: 'Impute Missing & Deduplicate', defaultParams: { method: 'linear', removeDuplicates: true } },
  { kind: 'transform', label: 'Smooth / Derivative / Normalize', defaultTitle: 'Signal Smooth (SavGol)', defaultParams: { operation: 'smooth', method: 'savgol', windowLength: 7 } },
  { kind: 'fit', label: 'Curve Fit Model', defaultTitle: 'Nonlinear Curve Fit', defaultParams: { modelId: 'gaussian' } },
  { kind: 'peaks', label: 'Peak Detection', defaultTitle: 'Find & Measure Peaks', defaultParams: { baselineMethod: 'linear' } },
  { kind: 'stats', label: 'Descriptive & Normality', defaultTitle: 'Statistical Diagnostics', defaultParams: { testType: 'normality' } },
  { kind: 'plot', label: 'Generate Output Graph', defaultTitle: 'Create Output Plot', defaultParams: { chartType: 'line_symbol' } },
];

export const WorkflowView: React.FC<Props> = ({ workflow }) => {
  const { project, updateProject, openDocument, appendHistory, logConsole } = useAppStore();
  const [running, setRunning] = useState(false);

  const wb = project.workbooks.find((w) => w.id === workflow.sourceWorkbookId) ?? project.workbooks[0];
  const sheet = wb?.sheets.find((s) => s.id === workflow.sourceSheetId) ?? wb?.sheets[0];
  const xCol = sheet?.columns.find((c) => c.id === workflow.xColId) ?? sheet?.columns.find((c) => c.role === 'X') ?? sheet?.columns[0];
  const yCol = sheet?.columns.find((c) => c.id === workflow.yColId) ?? sheet?.columns.find((c) => c.role === 'Y') ?? sheet?.columns[1] ?? sheet?.columns[0];

  const patchWorkflow = (fn: (w: WorkflowDocument) => WorkflowDocument) => {
    updateProject((p) => ({
      ...p,
      workflows: (p.workflows ?? []).map((w) => (w.id === workflow.id ? fn(w) : w)),
    }));
  };

  const addStage = (kind: WorkflowStepSpec['kind']) => {
    const spec = STEP_KINDS.find((s) => s.kind === kind) ?? STEP_KINDS[0];
    const step: WorkflowStepSpec = {
      id: `step-${crypto.randomUUID().slice(0, 6)}`,
      kind: spec.kind,
      title: spec.defaultTitle,
      params: { ...spec.defaultParams },
      status: 'idle',
    };
    patchWorkflow((w) => ({ ...w, steps: [...w.steps, step], updatedAt: new Date().toISOString() }));
  };

  const moveStage = (idx: number, delta: -1 | 1) => {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= workflow.steps.length) return;
    patchWorkflow((w) => {
      const steps = [...w.steps];
      const [item] = steps.splice(idx, 1);
      steps.splice(nextIdx, 0, item);
      return { ...w, steps };
    });
  };

  const executePipeline = async () => {
    if (!wb || !sheet || !xCol || !yCol) {
      logConsole('warn', 'Workflow requires an active workbook, X column, and Y column.');
      return;
    }
    setRunning(true);
    let workingSheet = sheet;
    let workingYCol = yCol;
    const stepsSnapshot: WorkflowStepSpec[] = workflow.steps.map((s) => ({ ...s, status: 'idle', lastOutput: undefined }));
    let curIdx = 0;

    try {
      for (let i = 0; i < workflow.steps.length; i += 1) {
        curIdx = i;
        const st = workflow.steps[i];
        if (st.kind === 'clean') {
          const msgParts: string[] = [];
          if (st.params.removeDuplicates) {
            const dRes = removeDuplicateRows(workingSheet);
            workingSheet = dRes.sheet;
            if (dRes.removedCount > 0) msgParts.push(`Removed ${dRes.removedCount} duplicate rows`);
          }
          const impMethod = String(st.params.method || 'linear') as 'mean' | 'median' | 'linear';
          const iRes = imputeMissingValues(workingSheet, [xCol.id, workingYCol.id], impMethod);
          workingSheet = iRes.sheet;
          msgParts.push(`Imputed ${iRes.filledCount} cells (${impMethod})`);
          const nextCol = workingSheet.columns.find((c) => c.id === workingYCol.id);
          if (nextCol) workingYCol = nextCol;
          updateProject((p) => ({
            ...p,
            workbooks: p.workbooks.map((w) =>
              w.id === wb.id ? { ...w, sheets: w.sheets.map((s) => (s.id === workingSheet.id ? workingSheet : s)) } : w,
            ),
          }));
          stepsSnapshot[i] = { ...st, status: 'done', lastOutput: msgParts.join('; ') };
        } else if (st.kind === 'transform') {
          const op = String(st.params.operation || 'smooth');
          const curX = workingSheet.columns.find((c) => c.id === xCol.id) ?? xCol;
          const res = await callEngine<{ y: (number | null)[]; summary: Record<string, unknown> }>('/api/v1/math', {
            operation: op,
            x: curX.values,
            y: workingYCol.values,
            method: String(st.params.method || 'savgol'),
            windowLength: Number(st.params.windowLength || 7),
          });
          const derived = createDerivedColumn(workingYCol, `${workingYCol.name}_${op}`, res.y, 'Y');
          workingSheet = { ...workingSheet, columns: [...workingSheet.columns, derived] };
          workingYCol = derived;
          updateProject((p) => ({
            ...p,
            workbooks: p.workbooks.map((w) =>
              w.id === wb.id ? { ...w, sheets: w.sheets.map((s) => (s.id === workingSheet.id ? workingSheet : s)) } : w,
            ),
          }));
          stepsSnapshot[i] = { ...st, status: 'done', lastOutput: `Created derived column '${derived.name}'` };
        } else if (st.kind === 'fit') {
          const curX = workingSheet.columns.find((c) => c.id === xCol.id) ?? xCol;
          const modelId = String(st.params.modelId || 'gaussian');
          const res = await callEngine<{
            model: string;
            metrics: { rSquared: number | null; rmse: number | null };
          }>('/api/v1/fit', {
            x: curX.values,
            y: workingYCol.values,
            modelId,
          });
          const r2 = res.metrics.rSquared?.toFixed(5) ?? 'N/A';
          const rmse = res.metrics.rmse?.toPrecision(4) ?? 'N/A';
          const analysisDoc = {
            id: `ana-${crypto.randomUUID().slice(0, 8)}`,
            name: `Workflow Fit (${modelId})`,
            kind: 'fit' as const,
            summary: `R²=${r2}, RMSE=${rmse}`,
            payload: res as unknown as Record<string, unknown>,
            createdAt: new Date().toISOString(),
          };
          updateProject((p) => ({ ...p, analyses: [...p.analyses, analysisDoc] }));
          stepsSnapshot[i] = { ...st, status: 'done', lastOutput: `${modelId}: R²=${r2}, RMSE=${rmse}` };
        } else if (st.kind === 'peaks') {
          const curX = workingSheet.columns.find((c) => c.id === xCol.id) ?? xCol;
          const res = await callEngine<{ peakCount: number; totalArea: number }>('/api/v1/peaks', {
            x: curX.values,
            y: workingYCol.values,
            baselineMethod: String(st.params.baselineMethod || 'linear'),
          });
          stepsSnapshot[i] = {
            ...st,
            status: 'done',
            lastOutput: `${res.peakCount} peak(s), area=${Number(res.totalArea).toPrecision(5)}`,
          };
        } else if (st.kind === 'stats') {
          const testType = String(st.params.testType || 'descriptive');
          const res = await callEngine<Record<string, unknown>>('/api/v1/stats', {
            testType,
            groups: [workingYCol.values],
            groupNames: [workingYCol.name],
          });
          const analysisDoc = {
            id: `ana-${crypto.randomUUID().slice(0, 8)}`,
            name: `Workflow Stats (${testType})`,
            kind: 'stats' as const,
            summary: `Executed ${testType} on ${workingYCol.name}`,
            payload: res,
            createdAt: new Date().toISOString(),
          };
          updateProject((p) => ({ ...p, analyses: [...p.analyses, analysisDoc] }));
          stepsSnapshot[i] = { ...st, status: 'done', lastOutput: `${testType} completed` };
        } else if (st.kind === 'plot') {
          const ct = String(st.params.chartType || 'line_symbol') as 'line_symbol';
          const curX = workingSheet.columns.find((c) => c.id === xCol.id) ?? xCol;
          const g = createGraphTemplate(
            `Workflow: ${workingYCol.name}`,
            `${workflow.name} (${workingYCol.name})`,
            ct,
            curX.name,
            curX.units,
            workingYCol.name,
            workingYCol.units,
          );
          g.curves.push({
            id: `curve-${crypto.randomUUID().slice(0, 6)}`,
            name: workingYCol.name,
            layerId: g.layers[0].id,
            chartType: ct,
            workbookId: wb.id,
            sheetId: workingSheet.id,
            xColId: curX.id,
            yColId: workingYCol.id,
            color: STYLE_PRESETS.publication.palette[0],
            lineWidth: 2,
            lineOpacity: 1,
            linePattern: 'solid',
            symbol: 'circle',
            symbolSize: 4,
            symbolFill: STYLE_PRESETS.publication.palette[0],
            symbolBorder: '#fff',
            symbolOpacity: 1,
            visible: true,
            order: 0,
            errorBar: { mode: 'none', capSize: 4, lineWidth: 1.2 },
          });
          updateProject((p) => ({ ...p, graphs: [...p.graphs, g] }));
          stepsSnapshot[i] = {
            ...st,
            status: 'done',
            lastOutput: `Created graph '${g.name}'`,
            params: { ...st.params, lastGraphId: g.id },
          };
        } else {
          stepsSnapshot[i] = { ...st, status: 'done', lastOutput: `Input: ${wb.name}/${sheet.name}` };
        }
      }

      patchWorkflow((w) => ({
        ...w,
        steps: stepsSnapshot,
        lastRunAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }));
      appendHistory({
        operation: 'Visual Workflow Execution',
        inputSummary: `${workflow.name} (${workflow.steps.length} stages)`,
        parameters: { sourceSheet: sheet.name },
        method: 'Graphora Sequential Pipeline Runner',
        resultSummary: `Completed ${stepsSnapshot.length} pipeline stages`,
        outputTargetId: workflow.id,
      });
      logConsole('success', `Workflow '${workflow.name}' executed cleanly.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logConsole('error', `Workflow error: ${msg}`);
      stepsSnapshot[curIdx] = { ...stepsSnapshot[curIdx], status: 'error', lastOutput: msg };
      patchWorkflow((w) => ({
        ...w,
        steps: stepsSnapshot,
      }));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: 16, overflow: 'auto', gap: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h3 style={{ margin: 0 }}>{workflow.name}</h3>
          <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            Reproducible visual analysis pipeline saved inside your `.graphora` project
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-primary" disabled={running || workflow.steps.length === 0} onClick={executePipeline}>
            <Play size={14} /> {running ? 'Running Pipeline...' : 'Execute Pipeline'}
          </button>
        </div>
      </div>

      {/* Source Dataset Node */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, padding: 12, background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', borderRadius: 6 }}>
        <div>
          <label className="prop-label">Source Workbook</label>
          <select
            className="select"
            value={wb?.id ?? ''}
            onChange={(e) => {
              const nextWb = project.workbooks.find((w) => w.id === e.target.value);
              const nextSh = nextWb?.sheets[0];
              patchWorkflow((w) => ({
                ...w,
                sourceWorkbookId: e.target.value,
                sourceSheetId: nextSh?.id ?? '',
                xColId: nextSh?.columns[0]?.id,
                yColId: nextSh?.columns[1]?.id,
              }));
            }}
          >
            {project.workbooks.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </div>
        <div>
          <label className="prop-label">Input X Column</label>
          <select className="select" value={xCol?.id ?? ''} onChange={(e) => patchWorkflow((w) => ({ ...w, xColId: e.target.value }))}>
            {sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="prop-label">Input Y Column</label>
          <select className="select" value={yCol?.id ?? ''} onChange={(e) => patchWorkflow((w) => ({ ...w, yColId: e.target.value }))}>
            {sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>

      {/* Add Stage Bar */}
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>Append Node:</span>
        {STEP_KINDS.map((sk) => (
          <button key={sk.kind} className="btn" onClick={() => addStage(sk.kind)}>
            <Plus size={12} /> {sk.label}
          </button>
        ))}
      </div>

      {/* Pipeline Canvas Stack */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {workflow.steps.map((st, idx) => (
          <div
            key={st.id}
            style={{
              padding: 12,
              background: 'var(--bg-surface)',
              border: `1.5px solid ${st.status === 'done' ? '#16a34a' : st.status === 'error' ? '#dc2626' : 'var(--border-strong)'}`,
              borderRadius: 6,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="badge">{idx + 1}. {st.kind.toUpperCase()}</span>
                <strong>{st.title}</strong>
                {st.status && st.status !== 'idle' && (
                  <span className={`badge ${st.status === 'done' ? 'badge-success' : 'badge-danger'}`}>
                    {st.status.toUpperCase()}
                  </span>
                )}
              </div>
              <div style={{ display: 'flex', gap: 4 }}>
                <button className="icon-btn" onClick={() => moveStage(idx, -1)} disabled={idx === 0} title="Move Up"><ArrowUp size={13} /></button>
                <button className="icon-btn" onClick={() => moveStage(idx, 1)} disabled={idx === workflow.steps.length - 1} title="Move Down"><ArrowDown size={13} /></button>
                <button
                  className="icon-btn"
                  onClick={() => patchWorkflow((w) => ({ ...w, steps: w.steps.filter((s) => s.id !== st.id) }))}
                  title="Delete Stage"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 12 }}>
              {st.kind === 'clean' && (
                <>
                  <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    Imputation:
                    <select
                      className="select"
                      style={{ width: 130 }}
                      value={String(st.params.method || 'linear')}
                      onChange={(e) =>
                        patchWorkflow((w) => ({
                          ...w,
                          steps: w.steps.map((s) => (s.id === st.id ? { ...s, params: { ...s.params, method: e.target.value } } : s)),
                        }))
                      }
                    >
                      <option value="linear">Linear Interp</option>
                      <option value="mean">Column Mean</option>
                      <option value="median">Column Median</option>
                    </select>
                  </label>
                  <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(st.params.removeDuplicates)}
                      onChange={(e) =>
                        patchWorkflow((w) => ({
                          ...w,
                          steps: w.steps.map((s) => (s.id === st.id ? { ...s, params: { ...s.params, removeDuplicates: e.target.checked } } : s)),
                        }))
                      }
                    />
                    Remove Duplicate Rows
                  </label>
                </>
              )}

              {st.kind === 'transform' && (
                <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  Operation:
                  <select
                    className="select"
                    style={{ width: 170 }}
                    value={String(st.params.operation || 'smooth')}
                    onChange={(e) =>
                      patchWorkflow((w) => ({
                        ...w,
                        steps: w.steps.map((s) => (s.id === st.id ? { ...s, params: { ...s.params, operation: e.target.value } } : s)),
                      }))
                    }
                  >
                    <option value="smooth">Smooth (SavGol)</option>
                    <option value="derivative">1st Derivative dy/dx</option>
                    <option value="normalize">Normalize [0, 1]</option>
                  </select>
                </label>
              )}

              {st.kind === 'fit' && (
                <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  Fit Model:
                  <select
                    className="select"
                    style={{ width: 180 }}
                    value={String(st.params.modelId || 'gaussian')}
                    onChange={(e) =>
                      patchWorkflow((w) => ({
                        ...w,
                        steps: w.steps.map((s) => (s.id === st.id ? { ...s, params: { ...s.params, modelId: e.target.value } } : s)),
                      }))
                    }
                  >
                    <option value="linear">Linear</option>
                    <option value="quadratic">Quadratic</option>
                    <option value="exponential_decay">Exponential Decay</option>
                    <option value="gaussian">Gaussian</option>
                    <option value="lorentzian">Lorentzian</option>
                    <option value="erf_knife_edge">Knife-Edge erf</option>
                  </select>
                </label>
              )}

              {st.kind === 'plot' && (
                <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  Chart Type:
                  <select
                    className="select"
                    style={{ width: 170 }}
                    value={String(st.params.chartType || 'line_symbol')}
                    onChange={(e) =>
                      patchWorkflow((w) => ({
                        ...w,
                        steps: w.steps.map((s) => (s.id === st.id ? { ...s, params: { ...s.params, chartType: e.target.value } } : s)),
                      }))
                    }
                  >
                    <option value="line_symbol">Line + Symbol</option>
                    <option value="line">Line</option>
                    <option value="scatter">Scatter</option>
                    <option value="residuals">Residuals</option>
                  </select>
                </label>
              )}
            </div>

            {st.lastOutput && (
              <div className="mono" style={{ marginTop: 8, fontSize: 11.5, color: st.status === 'error' ? 'var(--danger)' : 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: 10 }}>
                <span>Output: {st.lastOutput}</span>
                {typeof st.params.lastGraphId === 'string' && (
                  <button
                    className="btn"
                    style={{ height: 22, padding: '0 8px', fontSize: 11 }}
                    onClick={() => openDocument(String(st.params.lastGraphId), 'graph', String(st.lastOutput))}
                  >
                    Open Graph
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
