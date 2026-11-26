import React, { useEffect, useState } from 'react';
import { Play, Sparkles, Trash2, X } from 'lucide-react';
import type { GraphType } from '../../types/project';
import { createGraphTemplate, STYLE_PRESETS } from '../../core/project/projectManager';
import { callEngine } from '../../services/engineClient';
import { useAppStore } from '../../store/useAppStore';

export const DataExplorerModal: React.FC<{
  onClose: () => void;
  onCreateSuggestedPlot: (chartType: GraphType) => void;
}> = ({ onClose, onCreateSuggestedPlot }) => {
  const { project, activeWorkbook, updateProject, logConsole } = useAppStore();
  const [wbId, setWbId] = useState(activeWorkbook?.id ?? project.workbooks[0]?.id ?? '');
  const wb = project.workbooks.find((w) => w.id === wbId) ?? project.workbooks[0];
  const [sheetId, setSheetId] = useState(wb?.activeSheetId ?? wb?.sheets[0]?.id ?? '');
  const sheet = wb?.sheets.find((s) => s.id === sheetId) ?? wb?.sheets[0];

  const [tab, setTab] = useState<'explore' | 'compare'>('explore');
  const [audit, setAudit] = useState<{
    columnAudits: {
      name: string;
      role: string;
      totalRows: number;
      numericCount: number;
      missingCount: number;
      iqrOutliers: number;
      z3Outliers: number;
      mean: number | null;
      stdDev: number | null;
      skewness: number | null;
    }[];
    correlationNames: string[];
    correlationMatrix: (number | null)[][];
    suggestions: { chartType: GraphType; reason: string }[];
  } | null>(null);

  const [cmpColA, setCmpColA] = useState(sheet?.columns[0]?.id ?? '');
  const [cmpColB, setCmpColB] = useState(sheet?.columns[1]?.id ?? sheet?.columns[0]?.id ?? '');
  const [cmpResult, setCmpResult] = useState<{
    n: number;
    rmse: number | null;
    mae: number | null;
    meanBias: number | null;
    maxAbsDifference: number | null;
    pearsonR: number | null;
    difference: (number | null)[];
    ratio: (number | null)[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (wb && !wb.sheets.some((s) => s.id === sheetId)) {
      setSheetId(wb.activeSheetId ?? wb.sheets[0]?.id ?? '');
    }
  }, [wb, sheetId]);

  useEffect(() => {
    if (!sheet) return;
    if (!sheet.columns.some((c) => c.id === cmpColA)) setCmpColA(sheet.columns[0]?.id ?? '');
    if (!sheet.columns.some((c) => c.id === cmpColB)) setCmpColB(sheet.columns[1]?.id ?? sheet.columns[0]?.id ?? '');
  }, [sheet, cmpColA, cmpColB]);

  const runExplore = async () => {
    if (!sheet) return;
    setError(null);
    try {
      const res = await callEngine<typeof audit>('/api/v1/explore', { columns: sheet.columns });
      setAudit(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    runExplore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet?.id]);

  const runCompare = async () => {
    if (!sheet) return;
    const ca = sheet.columns.find((c) => c.id === cmpColA);
    const cb = sheet.columns.find((c) => c.id === cmpColB);
    if (!ca || !cb) return;
    setError(null);
    try {
      const res = await callEngine<typeof cmpResult>('/api/v1/compare', { y1: ca.values, y2: cb.values });
      setCmpResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const appendDiffColumn = () => {
    if (!cmpResult || !wb || !sheet) return;
    const ca = sheet.columns.find((c) => c.id === cmpColA);
    const cb = sheet.columns.find((c) => c.id === cmpColB);
    const name = `${ca?.name ?? 'A'}_minus_${cb?.name ?? 'B'}`;
    updateProject((p) => ({
      ...p,
      workbooks: p.workbooks.map((w) =>
        w.id !== wb.id
          ? w
          : {
              ...w,
              sheets: w.sheets.map((s) =>
                s.id !== sheet.id
                  ? s
                  : {
                      ...s,
                      columns: [
                        ...s.columns,
                        {
                          id: `col-${crypto.randomUUID().slice(0, 8)}`,
                          name,
                          description: 'Dataset comparison difference',
                          units: ca?.units ?? '',
                          role: 'Y',
                          dataType: 'float',
                          width: 140,
                          values: cmpResult.difference,
                        },
                      ],
                    },
              ),
            },
      ),
    }));
    logConsole('success', `Appended comparison difference column '${name}'.`);
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window wide">
        <div className="modal-header">
          <h3 className="modal-title">Data Exploration, Outliers, Correlation & Comparison</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'flex', gap: 8, marginBottom: 12, alignItems: 'center', flexWrap: 'wrap' }}>
            <select className="select" style={{ width: 190 }} value={wbId} onChange={(e) => setWbId(e.target.value)}>
              {project.workbooks.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
            <select className="select" style={{ width: 170 }} value={sheetId} onChange={(e) => setSheetId(e.target.value)}>
              {wb?.sheets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <button className={`btn ${tab === 'explore' ? 'btn-primary' : ''}`} onClick={() => setTab('explore')}>
              Exploration & Outliers
            </button>
            <button className={`btn ${tab === 'compare' ? 'btn-primary' : ''}`} onClick={() => setTab('compare')}>
              Dataset Comparison
            </button>
          </div>

          {error && <div className="alert alert-error">{error}</div>}

          {tab === 'explore' && audit && (
            <div>
              <h4 className="prop-group-title">Column Quality & Outlier Diagnostics</h4>
              <table className="sci-table mono" style={{ marginBottom: 14 }}>
                <thead>
                  <tr>
                    <th>Column</th>
                    <th>Role</th>
                    <th>Valid</th>
                    <th>Missing</th>
                    <th>IQR Outliers</th>
                    <th>|Z| &gt; 3</th>
                    <th>Mean ± SD</th>
                    <th>Skewness</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.columnAudits.map((c, idx) => (
                    <tr key={idx}>
                      <td>{c.name}</td>
                      <td>{c.role}</td>
                      <td>{c.numericCount}</td>
                      <td>{c.missingCount}</td>
                      <td>{c.iqrOutliers}</td>
                      <td>{c.z3Outliers}</td>
                      <td>{c.mean !== null ? `${c.mean.toPrecision(4)} ± ${c.stdDev?.toPrecision(3) ?? '0'}` : '—'}</td>
                      <td>{c.skewness !== null ? c.skewness.toPrecision(4) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {audit.correlationNames.length >= 2 && (
                <>
                  <h4 className="prop-group-title">Pearson Correlation Matrix</h4>
                  <table className="sci-table mono" style={{ marginBottom: 14 }}>
                    <thead>
                      <tr>
                        <th>Column</th>
                        {audit.correlationNames.map((n) => <th key={n}>{n}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {audit.correlationNames.map((n, r) => (
                        <tr key={n}>
                          <th>{n}</th>
                          {audit.correlationMatrix[r].map((v, c) => (
                            <td
                              key={c}
                              style={{
                                background:
                                  v === null
                                    ? 'transparent'
                                    : `rgba(29, 78, 216, ${Math.min(0.45, Math.abs(v) * 0.4)})`,
                              }}
                            >
                              {v !== null ? v.toFixed(3) : '—'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </>
              )}

              {audit.suggestions.length > 0 && (
                <>
                  <h4 className="prop-group-title">Data-Driven Graph Suggestions</h4>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {audit.suggestions.map((sg, idx) => (
                      <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', border: '1px solid var(--border-subtle)', borderRadius: 4 }}>
                        <span><strong>{sg.chartType.toUpperCase()}</strong>: {sg.reason}</span>
                        <button
                          className="btn btn-primary"
                          onClick={() => {
                            onClose();
                            onCreateSuggestedPlot(sg.chartType);
                          }}
                        >
                          Plot Now
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'compare' && sheet && (
            <div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', marginBottom: 12 }}>
                <div>
                  <label className="prop-label">Column A</label>
                  <select className="select" value={cmpColA} onChange={(e) => setCmpColA(e.target.value)}>
                    {sheet.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="prop-label">Column B</label>
                  <select className="select" value={cmpColB} onChange={(e) => setCmpColB(e.target.value)}>
                    {sheet.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
                <button className="btn btn-primary" onClick={runCompare}><Play size={13} /> Compare</button>
                {cmpResult && (
                  <button className="btn" onClick={appendDiffColumn}>Append (A - B) Column</button>
                )}
              </div>
              {cmpResult && (
                <table className="sci-table mono">
                  <tbody>
                    <tr><th>Aligned Pairs (N)</th><td>{cmpResult.n}</td></tr>
                    <tr><th>RMSE</th><td>{cmpResult.rmse?.toPrecision(6)}</td></tr>
                    <tr><th>MAE</th><td>{cmpResult.mae?.toPrecision(6)}</td></tr>
                    <tr><th>Mean Bias (A - B)</th><td>{cmpResult.meanBias?.toPrecision(6)}</td></tr>
                    <tr><th>Max |A - B|</th><td>{cmpResult.maxAbsDifference?.toPrecision(6)}</td></tr>
                    <tr><th>Pearson r</th><td>{cmpResult.pearsonR?.toFixed(6) ?? '—'}</td></tr>
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
};

export const CalculatorAndUnitsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { project, activeWorkbook, updateProject, logConsole } = useAppStore();
  const [tab, setTab] = useState<'calc' | 'units'>('calc');
  const [expr, setExpr] = useState('x^3 * exp(2*x)');
  const [op, setOp] = useState('diff');
  const [variable, setVariable] = useState('x');
  const [lowerLimit, setLowerLimit] = useState('');
  const [upperLimit, setUpperLimit] = useState('');
  const [limitPoint, setLimitPoint] = useState('0');
  const [subsJson, setSubsJson] = useState('');
  const [calcRes, setCalcRes] = useState<{ result: string; latex: string; numericValue: number | null } | null>(null);
  const [calcHistory, setCalcHistory] = useState<string[]>([]);

  const [dimensions, setDimensions] = useState<Record<string, string[]>>({});
  const [fromUnit, setFromUnit] = useState('mm');
  const [toUnit, setToUnit] = useState('um');
  const [scalarVal, setScalarVal] = useState('1.5');
  const [scalarOut, setScalarOut] = useState<string>('');
  const [wbId, setWbId] = useState(activeWorkbook?.id ?? project.workbooks[0]?.id ?? '');
  const wb = project.workbooks.find((w) => w.id === wbId) ?? project.workbooks[0];
  const sheet = wb?.sheets.find((s) => s.id === wb.activeSheetId) ?? wb?.sheets[0];
  const [colId, setColId] = useState(sheet?.columns[0]?.id ?? '');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    callEngine<{ dimensions: Record<string, string[]> }>('/api/v1/units/list')
      .then((d) => setDimensions(d.dimensions))
      .catch(() => {});
  }, []);

  const allUnits = Object.values(dimensions).flat();

  const runSymbolic = async () => {
    setError(null);
    try {
      const substitutions = subsJson.trim() ? JSON.parse(subsJson) : undefined;
      const res = await callEngine<{ result: string; latex: string; numericValue: number | null }>('/api/v1/symbolic', {
        operation: op,
        expression: expr,
        variable,
        lowerLimit,
        upperLimit,
        point: limitPoint,
        substitutions,
      });
      setCalcRes(res);
      setCalcHistory((prev) => [`[${op}] ${expr} => ${res.result}`, ...prev.slice(0, 9)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const runScalarConvert = async () => {
    setError(null);
    try {
      const res = await callEngine<{ value: number }>('/api/v1/units/convert', {
        fromUnit,
        toUnit,
        value: Number(scalarVal),
      });
      setScalarOut(`${res.value} ${toUnit}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const convertColumn = async () => {
    if (!wb || !sheet) return;
    const col = sheet.columns.find((c) => c.id === colId);
    if (!col) return;
    setError(null);
    try {
      const res = await callEngine<{ values: (number | null)[] }>('/api/v1/units/convert', {
        fromUnit,
        toUnit,
        values: col.values,
      });
      const newName = `${col.name} (${toUnit})`;
      updateProject((p) => ({
        ...p,
        workbooks: p.workbooks.map((w) =>
          w.id !== wb.id
            ? w
            : {
                ...w,
                sheets: w.sheets.map((s) =>
                  s.id !== sheet.id
                    ? s
                    : {
                        ...s,
                        columns: [
                          ...s.columns,
                          {
                            id: `col-${crypto.randomUUID().slice(0, 8)}`,
                            name: newName,
                            description: `Unit converted from ${fromUnit} to ${toUnit}`,
                            units: toUnit,
                            role: col.role,
                            dataType: 'float',
                            width: 135,
                            values: res.values,
                          },
                        ],
                      },
                ),
              },
        ),
      }));
      logConsole('success', `Converted column '${col.name}' from ${fromUnit} to ${toUnit}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window wide">
        <div className="modal-header">
          <h3 className="modal-title">Scientific Calculator, Symbolic Math & Unit Manager</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <button className={`btn ${tab === 'calc' ? 'btn-primary' : ''}`} onClick={() => setTab('calc')}>
              Symbolic & Scientific Calculator
            </button>
            <button className={`btn ${tab === 'units' ? 'btn-primary' : ''}`} onClick={() => setTab('units')}>
              SI & Lab Unit Converter
            </button>
          </div>
          {error && <div className="alert alert-error">{error}</div>}

          {tab === 'calc' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 260px', gap: 14 }}>
              <div>
                <div style={{ display: 'grid', gridTemplateColumns: '140px 1fr 80px', gap: 8, marginBottom: 10 }}>
                  <div>
                    <label className="prop-label">Operation</label>
                    <select className="select" value={op} onChange={(e) => setOp(e.target.value)}>
                      <option value="evaluate">Evaluate</option>
                      <option value="simplify">Simplify</option>
                      <option value="expand">Expand</option>
                      <option value="factor">Factor</option>
                      <option value="diff">Differentiate</option>
                      <option value="integrate">Integrate</option>
                      <option value="solve">Solve (= 0)</option>
                      <option value="limit">Limit (x -&gt; pt)</option>
                      <option value="series">Taylor Series</option>
                      <option value="substitute">Substitute</option>
                    </select>
                  </div>
                  <div>
                    <label className="prop-label">Expression (constants: pi, E, c_light, h_planck, k_boltzmann, e_charge)</label>
                    <input className="input mono" value={expr} onChange={(e) => setExpr(e.target.value)} />
                  </div>
                  <div>
                    <label className="prop-label">Var</label>
                    <input className="input mono" value={variable} onChange={(e) => setVariable(e.target.value)} />
                  </div>
                </div>
                {op === 'integrate' && (
                  <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                    <input className="input mono" placeholder="Lower (optional)" value={lowerLimit} onChange={(e) => setLowerLimit(e.target.value)} />
                    <input className="input mono" placeholder="Upper (optional)" value={upperLimit} onChange={(e) => setUpperLimit(e.target.value)} />
                  </div>
                )}
                {(op === 'limit' || op === 'series') && (
                  <div className="prop-row">
                    <label className="prop-label">{op === 'limit' ? 'Approaching Point (0, oo, -oo)' : 'Expansion Point x0'}</label>
                    <input className="input mono" value={limitPoint} onChange={(e) => setLimitPoint(e.target.value)} />
                  </div>
                )}
                {(op === 'evaluate' || op === 'substitute') && (
                  <div className="prop-row">
                    <label className="prop-label">Substitutions JSON (optional, e.g. {"{\"x\": 2.5}"})</label>
                    <input className="input mono" value={subsJson} onChange={(e) => setSubsJson(e.target.value)} />
                  </div>
                )}
                <button className="btn btn-primary" onClick={runSymbolic}><Play size={13} /> Compute</button>
                {calcRes && (
                  <div className="alert alert-info mono" style={{ marginTop: 12 }}>
                    <div><strong>Result:</strong> {calcRes.result}</div>
                    {calcRes.numericValue !== null && <div><strong>Numeric:</strong> {calcRes.numericValue}</div>}
                    <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>LaTeX: {calcRes.latex}</div>
                  </div>
                )}
              </div>
              <div style={{ borderLeft: '1px solid var(--border-subtle)', paddingLeft: 12 }}>
                <h4 className="prop-group-title">History</h4>
                <div className="mono" style={{ fontSize: 11, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {calcHistory.length === 0 ? 'No evaluations yet.' : calcHistory.map((h, i) => <div key={i}>{h}</div>)}
                </div>
              </div>
            </div>
          )}

          {tab === 'units' && (
            <div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginBottom: 12 }}>
                <div>
                  <label className="prop-label">From Unit</label>
                  <select className="select mono" value={fromUnit} onChange={(e) => setFromUnit(e.target.value)}>
                    {(allUnits.length ? allUnits : ['m', 'mm', 'um', 'nm', 'C', 'K', 's', 'ms', 'Hz', 'kHz', 'V', 'mV', 'W', 'mW']).map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="prop-label">To Unit</label>
                  <select className="select mono" value={toUnit} onChange={(e) => setToUnit(e.target.value)}>
                    {(allUnits.length ? allUnits : ['um', 'mm', 'm', 'nm', 'K', 'C', 'ms', 's', 'kHz', 'Hz', 'mV', 'V', 'mW', 'W']).map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="prop-label">Scalar Value</label>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <input className="input mono" value={scalarVal} onChange={(e) => setScalarVal(e.target.value)} />
                    <button className="btn btn-primary" onClick={runScalarConvert}>Convert</button>
                  </div>
                </div>
              </div>
              {scalarOut && <div className="alert alert-info mono">Converted: {scalarVal} {fromUnit} = <strong>{scalarOut}</strong></div>}

              {sheet && (
                <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12, marginTop: 12 }}>
                  <h4 className="prop-group-title">Convert Worksheet Column (Non-Destructive Derived Column)</h4>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <select className="select" style={{ width: 180 }} value={wbId} onChange={(e) => setWbId(e.target.value)}>
                      {project.workbooks.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                    </select>
                    <select className="select" style={{ width: 180 }} value={colId} onChange={(e) => setColId(e.target.value)}>
                      {sheet.columns.map((c) => <option key={c.id} value={c.id}>{c.name} [{c.units || '?'}]</option>)}
                    </select>
                    <button className="btn btn-primary" onClick={convertColumn}>Create Converted Column</button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
};

export const AdvancedAnalyticsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { project, activeWorkbook, addAnalysisResult, appendHistory, logConsole } = useAppStore();
  const wb = activeWorkbook ?? project.workbooks[0];
  const sheet = wb?.sheets.find((s) => s.id === wb.activeSheetId) ?? wb?.sheets[0];

  const [tab, setTab] = useState<'regression' | 'montecarlo'>('regression');
  const [regMethod, setRegMethod] = useState<'multiple_ols' | 'robust_huber' | 'ridge' | 'lasso'>('multiple_ols');
  const [regAlpha, setRegAlpha] = useState(1.0);
  const [yColId, setYColId] = useState(sheet?.columns.find((c) => c.role === 'Y')?.id ?? sheet?.columns[1]?.id ?? '');
  const [predictorIds, setPredictorIds] = useState<string[]>(() => (sheet?.columns[0] ? [sheet.columns[0].id] : []));
  const [regResult, setRegResult] = useState<Record<string, unknown> | null>(null);

  const [mcMode, setMcMode] = useState<'monte_carlo' | 'bootstrap'>('monte_carlo');
  const [mcExpr, setMcExpr] = useState('I * R');
  const [mcVars, setMcVars] = useState('{\n  "I": {"value": 2.0, "uncertainty": 0.08, "distribution": "normal"},\n  "R": {"value": 100.0, "uncertainty": 2.0, "distribution": "uniform"}\n}');
  const [mcColsId, setMcColsId] = useState(sheet?.columns[1]?.id ?? sheet?.columns[0]?.id ?? '');
  const [mcResult, setMcResult] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runReg = async () => {
    if (!sheet) return;
    setError(null);
    const yCol = sheet.columns.find((c) => c.id === yColId);
    const preds = sheet.columns.filter((c) => predictorIds.includes(c.id));
    if (!yCol || !preds.length) {
      setError('Select target Y and at least one predictor column.');
      return;
    }
    try {
      const res = await callEngine<Record<string, unknown>>('/api/v1/regression/advanced', {
        method: regMethod,
        predictors: preds.map((c) => c.values),
        predictorNames: preds.map((c) => c.name),
        y: yCol.values,
        alpha: regAlpha,
      });
      setRegResult(res);
      const doc = addAnalysisResult({
        name: `Regression: ${yCol.name} (${regMethod})`,
        kind: 'regression',
        summary: `R²=${Number(res.rSquared).toFixed(5)}, RMSE=${Number(res.rmse).toPrecision(4)}`,
        payload: res,
      });
      appendHistory({
        operation: 'Advanced Regression',
        inputSummary: `${yCol.name} ~ ${preds.map((c) => c.name).join(' + ')}`,
        parameters: { method: regMethod },
        method: regMethod === 'robust_huber' ? 'Huber Robust Regression' : 'Multiple OLS + VIF + Durbin-Watson',
        resultSummary: `R²=${Number(res.rSquared).toFixed(5)}`,
        outputTargetId: doc.id,
      });
      logConsole('success', `Executed ${regMethod} regression.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const runSim = async () => {
    setError(null);
    try {
      const payload =
        mcMode === 'monte_carlo'
          ? { mode: 'monte_carlo', expression: mcExpr, variables: JSON.parse(mcVars), nIterations: 10000 }
          : { mode: 'bootstrap', values: sheet?.columns.find((c) => c.id === mcColsId)?.values ?? [], nIterations: 2000 };
      const res = await callEngine<Record<string, unknown>>('/api/v1/stats/simulate', payload);
      setMcResult(res);
      addAnalysisResult({
        name: mcMode === 'monte_carlo' ? `Monte Carlo: ${mcExpr}` : 'Bootstrap 95% CI',
        kind: 'simulation',
        summary:
          mcMode === 'monte_carlo'
            ? `Mean=${Number(res.mean).toPrecision(5)}, SD=${Number(res.stdDev).toPrecision(4)}`
            : `Observed=${Number(res.observed).toPrecision(5)}, 95% CI=[${Number(res.ci95Lower).toPrecision(5)}, ${Number(res.ci95Upper).toPrecision(5)}]`,
        payload: res,
      });
      logConsole('success', `Completed ${mcMode} simulation.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window wide">
        <div className="modal-header">
          <h3 className="modal-title">Multiple Regression, Robust Fits & Monte Carlo / Bootstrap</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <button className={`btn ${tab === 'regression' ? 'btn-primary' : ''}`} onClick={() => setTab('regression')}>
              Multiple / Robust Regression
            </button>
            <button className={`btn ${tab === 'montecarlo' ? 'btn-primary' : ''}`} onClick={() => setTab('montecarlo')}>
              Monte Carlo & Bootstrap
            </button>
          </div>
          {error && <div className="alert alert-error">{error}</div>}

          {tab === 'regression' && sheet && (
            <div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
                <div>
                  <label className="prop-label">Method</label>
                  <select className="select" value={regMethod} onChange={(e) => setRegMethod(e.target.value as typeof regMethod)}>
                    <option value="multiple_ols">Multiple OLS (VIF &amp; Durbin-Watson)</option>
                    <option value="robust_huber">Robust Huber Regression</option>
                    <option value="ridge">Ridge L2 Regression</option>
                    <option value="lasso">Lasso L1 Regression</option>
                  </select>
                  {(regMethod === 'ridge' || regMethod === 'lasso') && (
                    <div style={{ marginTop: 6 }}>
                      <label className="prop-label">Regularization α</label>
                      <input
                        className="input mono"
                        type="number"
                        step="0.1"
                        min={0.0001}
                        value={regAlpha}
                        onChange={(e) => setRegAlpha(Math.max(0.0001, Number(e.target.value) || 1.0))}
                      />
                    </div>
                  )}
                </div>
                <div>
                  <label className="prop-label">Target Y Column</label>
                  <select className="select" value={yColId} onChange={(e) => setYColId(e.target.value)}>
                    {sheet.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              </div>
              <div style={{ marginBottom: 10 }}>
                <div className="prop-label">Predictors:</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                  {sheet.columns.map((c) => (
                    <label key={c.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <input
                        type="checkbox"
                        checked={predictorIds.includes(c.id)}
                        onChange={() =>
                          setPredictorIds((prev) =>
                            prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id],
                          )
                        }
                      />
                      <span>{c.name}</span>
                    </label>
                  ))}
                </div>
              </div>
              <button className="btn btn-primary" onClick={runReg}><Play size={13} /> Run Regression</button>
              {regResult && (
                <pre className="mono" style={{ marginTop: 10, maxHeight: 240, overflow: 'auto', padding: 10, background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', fontSize: 11.5 }}>
                  {JSON.stringify({ rSquared: regResult.rSquared, adjRSquared: regResult.adjRSquared, rmse: regResult.rmse, durbinWatson: regResult.durbinWatson, coefficients: regResult.coefficients }, null, 2)}
                </pre>
              )}
            </div>
          )}

          {tab === 'montecarlo' && (
            <div>
              <div className="prop-row">
                <label className="prop-label">Simulation Mode</label>
                <select className="select" value={mcMode} onChange={(e) => setMcMode(e.target.value as typeof mcMode)}>
                  <option value="monte_carlo">Monte Carlo Uncertainty Propagation (10,000 draws)</option>
                  <option value="bootstrap">Non-Parametric Bootstrap 95% CI (2,000 resamples)</option>
                </select>
              </div>
              {mcMode === 'monte_carlo' ? (
                <>
                  <div className="prop-row">
                    <label className="prop-label">Physical Model Expression</label>
                    <input className="input mono" value={mcExpr} onChange={(e) => setMcExpr(e.target.value)} />
                  </div>
                  <div className="prop-row">
                    <label className="prop-label">Variable Distributions JSON</label>
                    <textarea className="textarea mono" rows={4} value={mcVars} onChange={(e) => setMcVars(e.target.value)} />
                  </div>
                </>
              ) : (
                <div className="prop-row">
                  <label className="prop-label">Column</label>
                  <select className="select" value={mcColsId} onChange={(e) => setMcColsId(e.target.value)}>
                    {sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              )}
              <button className="btn btn-primary" onClick={runSim}><Play size={13} /> Run Simulation</button>
              {mcResult && (
                <pre className="mono" style={{ marginTop: 10, maxHeight: 240, overflow: 'auto', padding: 10, background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', fontSize: 11.5 }}>
                  {JSON.stringify(mcResult, null, 2)}
                </pre>
              )}
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
};

export const SignalAnalysisModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { project, activeWorkbook, addMatrix, addGraph, addAnalysisResult, updateProject, logConsole } = useAppStore();
  const wb = activeWorkbook ?? project.workbooks[0];
  const sheet = wb?.sheets.find((s) => s.id === wb.activeSheetId) ?? wb?.sheets[0];
  const [xColId, setXColId] = useState(sheet?.columns[0]?.id ?? '');
  const [yColId, setYColId] = useState(sheet?.columns[1]?.id ?? sheet?.columns[0]?.id ?? '');
  const [y2ColId, setY2ColId] = useState(sheet?.columns[1]?.id ?? sheet?.columns[0]?.id ?? '');
  const [op, setOp] = useState<'metrics' | 'spectrogram' | 'autocorrelation' | 'cross_correlation' | 'moving_median' | 'bandstop'>('metrics');
  const [lowCut, setLowCut] = useState(45);
  const [highCut, setHighCut] = useState(65);
  const [res, setRes] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    if (!sheet || !wb) return;
    const xc = sheet.columns.find((c) => c.id === xColId);
    const yc = sheet.columns.find((c) => c.id === yColId);
    const y2c = sheet.columns.find((c) => c.id === y2ColId);
    if (!xc || !yc) return;
    setError(null);
    try {
      const out = await callEngine<Record<string, unknown>>('/api/v1/signal/advanced', {
        operation: op,
        x: xc.values,
        y: yc.values,
        y2: op === 'cross_correlation' ? y2c?.values : undefined,
        lowCutoffHz: lowCut,
        highCutoffHz: highCut,
      });
      setRes(out);

      if (op === 'spectrogram' && Array.isArray(out.powerDbMatrix)) {
        const freqs = out.frequencies as number[];
        const times = out.times as number[];
        const matData = out.powerDbMatrix as number[][];
        const matId = `mat-${crypto.randomUUID().slice(0, 8)}`;
        const now = new Date().toISOString();
        addMatrix({
          id: matId,
          name: `Spectrogram: ${yc.name}`,
          rows: matData.length,
          cols: matData[0]?.length ?? 1,
          xMin: times[0] ?? 0,
          xMax: times[times.length - 1] ?? 1,
          yMin: freqs[0] ?? 0,
          yMax: freqs[freqs.length - 1] ?? 1,
          xUnits: xc.units || 's',
          yUnits: 'Hz',
          zUnits: 'dB',
          colormap: 'viridis',
          viewMode: 'heatmap',
          data: matData,
          createdAt: now,
          updatedAt: now,
        });
        const g = createGraphTemplate(`Spectrogram: ${yc.name}`, `STFT Spectrogram — ${yc.name}`, 'heatmap', 'Time', xc.units || 's', 'Frequency', 'Hz');
        g.matrixId = matId;
        addGraph(g);
      } else if ((op === 'moving_median' || op === 'bandstop') && Array.isArray(out.y)) {
        const yVals = out.y as number[];
        updateProject((p) => ({
          ...p,
          workbooks: p.workbooks.map((w) =>
            w.id !== wb.id
              ? w
              : {
                  ...w,
                  sheets: w.sheets.map((s) =>
                    s.id !== sheet.id
                      ? s
                      : {
                          ...s,
                          columns: [
                            ...s.columns,
                            {
                              id: `col-${crypto.randomUUID().slice(0, 8)}`,
                              name: `${yc.name}_${op}`,
                              description: `Signal ${op}`,
                              units: yc.units,
                              role: 'Y',
                              dataType: 'float',
                              width: 135,
                              values: yVals,
                            },
                          ],
                        },
                  ),
                },
          ),
        }));
      } else {
        addAnalysisResult({
          name: `Signal ${op}: ${yc.name}`,
          kind: 'signal',
          summary: `Completed ${op} on ${yc.name}`,
          payload: out,
        });
      }
      logConsole('success', `Signal analysis '${op}' completed.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window">
        <div className="modal-header">
          <h3 className="modal-title">Advanced Signal Processing & Spectrogram</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
            <div>
              <label className="prop-label">Signal Operation</label>
              <select className="select" value={op} onChange={(e) => setOp(e.target.value as typeof op)}>
                <option value="metrics">Time-Domain Metrics (RMS, Crest, ZCR)</option>
                <option value="spectrogram">STFT Spectrogram (Matrix + Heatmap)</option>
                <option value="autocorrelation">Autocorrelation</option>
                <option value="cross_correlation">Cross-Correlation</option>
                <option value="moving_median">Moving Median Filter</option>
                <option value="bandstop">Band-Stop / Notch Filter</option>
              </select>
            </div>
            <div>
              <label className="prop-label">Time / X Column</label>
              <select className="select" value={xColId} onChange={(e) => setXColId(e.target.value)}>
                {sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="prop-label">Signal Y Column</label>
              <select className="select" value={yColId} onChange={(e) => setYColId(e.target.value)}>
                {sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            {op === 'cross_correlation' && (
              <div>
                <label className="prop-label">Second Signal Y2</label>
                <select className="select" value={y2ColId} onChange={(e) => setY2ColId(e.target.value)}>
                  {sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            )}
            {op === 'bandstop' && (
              <div style={{ display: 'flex', gap: 6 }}>
                <input className="input mono" type="number" value={lowCut} onChange={(e) => setLowCut(Number(e.target.value))} placeholder="Low Hz" />
                <input className="input mono" type="number" value={highCut} onChange={(e) => setHighCut(Number(e.target.value))} placeholder="High Hz" />
              </div>
            )}
          </div>
          <button className="btn btn-primary" onClick={run}><Play size={13} /> Execute Signal Analysis</button>
          {error && <div className="alert alert-error" style={{ marginTop: 10 }}>{error}</div>}
          {res && (
            <pre className="mono" style={{ marginTop: 10, maxHeight: 200, overflow: 'auto', padding: 8, background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', fontSize: 11 }}>
              {JSON.stringify(res, null, 2).slice(0, 1500)}
            </pre>
          )}
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
};

export const BatchAnalysisModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { project, activeWorkbook, addAnalysisResult, appendHistory, logConsole } = useAppStore();
  const wb = activeWorkbook ?? project.workbooks[0];
  const sheet = wb?.sheets.find((s) => s.id === wb.activeSheetId) ?? wb?.sheets[0];
  const [xColId, setXColId] = useState(sheet?.columns.find((c) => c.role === 'X')?.id ?? sheet?.columns[0]?.id ?? '');
  const [selectedYIds, setSelectedYIds] = useState<string[]>(() =>
    sheet?.columns.filter((c) => c.role === 'Y').map((c) => c.id) ?? [],
  );
  const [task, setTask] = useState<'fit_linear' | 'fit_gaussian' | 'peaks' | 'descriptive'>('fit_linear');
  const [rowsOut, setRowsOut] = useState<{ column: string; status: string; summary: string }[]>([]);
  const [running, setRunning] = useState(false);

  const runBatch = async () => {
    if (!sheet || !selectedYIds.length) return;
    setRunning(true);
    const xCol = sheet.columns.find((c) => c.id === xColId);
    const results: { column: string; status: string; summary: string }[] = [];

    for (const yid of selectedYIds) {
      const yc = sheet.columns.find((c) => c.id === yid);
      if (!yc) continue;
      try {
        if (task === 'fit_linear' || task === 'fit_gaussian') {
          const r = await callEngine<{ metrics: { rSquared: number; rmse: number } }>('/api/v1/fit', {
            model: task === 'fit_linear' ? 'linear' : 'gaussian',
            x: xCol?.values ?? [],
            y: yc.values,
          });
          results.push({ column: yc.name, status: 'OK', summary: `R²=${r.metrics.rSquared.toFixed(5)}, RMSE=${r.metrics.rmse.toPrecision(4)}` });
        } else if (task === 'peaks') {
          const r = await callEngine<{ peakCount: number; totalIntegratedArea: number }>('/api/v1/peaks', {
            x: xCol?.values ?? [],
            y: yc.values,
          });
          results.push({ column: yc.name, status: 'OK', summary: `${r.peakCount} peaks, Area=${r.totalIntegratedArea.toPrecision(4)}` });
        } else {
          const r = await callEngine<{ summaries: { mean: number; stdDev: number }[] }>('/api/v1/stats', {
            testType: 'descriptive',
            groups: [yc.values],
            groupNames: [yc.name],
          });
          const s = r.summaries[0];
          results.push({ column: yc.name, status: 'OK', summary: `Mean=${s.mean.toPrecision(5)}, SD=${s.stdDev.toPrecision(4)}` });
        }
      } catch (err) {
        results.push({ column: yc.name, status: 'FAILED', summary: err instanceof Error ? err.message : String(err) });
      }
    }
    setRowsOut(results);
    setRunning(false);
    const doc = addAnalysisResult({
      name: `Batch ${task} (${results.length} series)`,
      kind: 'batch',
      summary: `${results.filter((r) => r.status === 'OK').length}/${results.length} datasets succeeded`,
      payload: { task, results },
    });
    appendHistory({
      operation: `Batch Analysis (${task})`,
      inputSummary: `${results.length} columns`,
      parameters: { task },
      method: 'Sequential Batch Engine',
      resultSummary: `${results.filter((r) => r.status === 'OK').length}/${results.length} succeeded`,
      outputTargetId: doc.id,
    });
    logConsole('success', `Batch analysis completed across ${results.length} columns.`);
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window">
        <div className="modal-header">
          <h3 className="modal-title">Batch Multi-Dataset Analysis</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 10 }}>
            <div>
              <label className="prop-label">Batch Operation</label>
              <select className="select" value={task} onChange={(e) => setTask(e.target.value as typeof task)}>
                <option value="fit_linear">Batch Linear Fit</option>
                <option value="fit_gaussian">Batch Gaussian Fit</option>
                <option value="peaks">Batch Peak Detection</option>
                <option value="descriptive">Batch Descriptive Stats</option>
              </select>
            </div>
            <div>
              <label className="prop-label">Shared X Column</label>
              <select className="select" value={xColId} onChange={(e) => setXColId(e.target.value)}>
                {sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          </div>
          <div style={{ marginBottom: 12 }}>
            <div className="prop-label">Target Y Columns:</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
              {sheet?.columns.map((c) => (
                <label key={c.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <input
                    type="checkbox"
                    checked={selectedYIds.includes(c.id)}
                    onChange={() =>
                      setSelectedYIds((prev) => (prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]))
                    }
                  />
                  <span>{c.name}</span>
                </label>
              ))}
            </div>
          </div>
          <button className="btn btn-primary" disabled={running || !selectedYIds.length} onClick={runBatch}>
            <Play size={13} /> {running ? 'Running Batch...' : 'Run Batch'}
          </button>
          {rowsOut.length > 0 && (
            <table className="sci-table mono" style={{ marginTop: 12 }}>
              <thead><tr><th>Column</th><th>Status</th><th>Result / Error</th></tr></thead>
              <tbody>
                {rowsOut.map((r, i) => (
                  <tr key={i}>
                    <td>{r.column}</td>
                    <td><span className={`badge ${r.status === 'OK' ? 'badge-success' : 'badge-danger'}`}>{r.status}</span></td>
                    <td>{r.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="modal-footer"><button className="btn" onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
};

export const TemplatesModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { project, activeGraph, updateProject, logConsole } = useAppStore();
  const [targetGraphId, setTargetGraphId] = useState(activeGraph?.id ?? project.graphs[0]?.id ?? '');

  const applyTemplate = (tplId: string) => {
    const tpl = project.templates.find((t) => t.id === tplId);
    const g = project.graphs.find((x) => x.id === targetGraphId);
    if (!tpl || !g) return;
    const style = tpl.payload.style as typeof g.style | undefined;
    const chartType = tpl.payload.chartType as GraphType | undefined;
    updateProject((p) => ({
      ...p,
      graphs: p.graphs.map((gg) =>
        gg.id !== g.id
          ? gg
          : {
              ...gg,
              chartType: chartType ?? gg.chartType,
              style: style ? { ...gg.style, ...style } : gg.style,
            },
      ),
    }));
    logConsole('success', `Applied template '${tpl.name}' to '${g.name}'.`);
    onClose();
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window">
        <div className="modal-header">
          <h3 className="modal-title">Graph & Style Template Manager</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          {project.graphs.length > 0 && (
            <div className="prop-row">
              <label className="prop-label">Target Graph</label>
              <select className="select" value={targetGraphId} onChange={(e) => setTargetGraphId(e.target.value)}>
                {project.graphs.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </div>
          )}
          <h4 className="prop-group-title" style={{ marginTop: 12 }}>Built-In Publication Presets</h4>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
            {Object.entries(STYLE_PRESETS).map(([k, v]) => (
              <button
                key={k}
                className="btn"
                disabled={!targetGraphId}
                onClick={() => {
                  updateProject((p) => ({
                    ...p,
                    graphs: p.graphs.map((gg) =>
                      gg.id !== targetGraphId
                        ? gg
                        : {
                            ...gg,
                            style: {
                              ...gg.style,
                              backgroundColor: v.backgroundColor,
                              plotBackground: v.plotBackground,
                              fontFamily: v.fontFamily,
                              fontSize: v.fontSize,
                            },
                          },
                    ),
                  }));
                  logConsole('success', `Applied '${v.label}' style preset.`);
                  onClose();
                }}
              >
                <Sparkles size={12} /> {v.label}
              </button>
            ))}
          </div>

          <h4 className="prop-group-title">Saved Project Templates ({project.templates.length})</h4>
          {project.templates.length === 0 ? (
            <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>No custom templates saved yet. Use Tools → Save Template Preset.</div>
          ) : (
            project.templates.map((t) => (
              <div key={t.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 8px', border: '1px solid var(--border-subtle)', borderRadius: 4, marginBottom: 6 }}>
                <div>
                  <strong>{t.name}</strong> <span className="badge">{t.kind}</span>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{t.description}</div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button className="btn btn-primary" disabled={!targetGraphId} onClick={() => applyTemplate(t.id)}>Apply</button>
                  <button
                    className="icon-btn"
                    onClick={() => updateProject((p) => ({ ...p, templates: p.templates.filter((x) => x.id !== t.id) }))}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
        <div className="modal-footer"><button className="btn" onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
};
