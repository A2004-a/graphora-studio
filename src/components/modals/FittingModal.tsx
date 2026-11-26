import React, { useEffect, useMemo, useState } from 'react';
import { Play, X } from 'lucide-react';
import { createGraphTemplate } from '../../core/project/projectManager';
import { callEngine } from '../../services/engineClient';
import { useAppStore } from '../../store/useAppStore';

const FIT_MODELS = [
  { id: 'linear', label: 'Linear (m*x + c)' },
  { id: 'polynomial', label: 'Polynomial (degree N)' },
  { id: 'exponential_decay', label: 'Exponential Decay' },
  { id: 'exponential_growth', label: 'Exponential Growth' },
  { id: 'exponential', label: 'Exponential (y0 + A*exp(bx))' },
  { id: 'power', label: 'Power Law (y0 + a*x^b)' },
  { id: 'logarithmic', label: 'Logarithmic (a*ln(x) + b)' },
  { id: 'gaussian', label: 'Gaussian Peak' },
  { id: 'multi_gaussian', label: 'Multiple Gaussians' },
  { id: 'lorentzian', label: 'Lorentzian Peak' },
  { id: 'multi_lorentzian', label: 'Multiple Lorentzians' },
  { id: 'voigt', label: 'Voigt Profile' },
  { id: 'sigmoid', label: 'Boltzmann Sigmoid' },
  { id: 'logistic', label: '4PL Logistic (x > 0)' },
  { id: 'hill', label: 'Hill Equation' },
  { id: 'michaelis_menten', label: 'Michaelis-Menten' },
  { id: 'sinusoidal', label: 'Sinusoidal' },
  { id: 'damped_oscillation', label: 'Damped Oscillation' },
  { id: 'custom', label: 'Custom Equation (SymPy)' },
];

interface FitResponse {
  model: string;
  equation: string;
  converged: boolean;
  message: string;
  nfev: number;
  pointsUsed: number;
  pointsDropped: number;
  parameters: {
    name: string;
    value: number | null;
    stdError: number | null;
    ci95Lower: number | null;
    ci95Upper: number | null;
    initial: number | null;
    fixed: boolean;
  }[];
  metrics: {
    sse: number;
    rmse: number;
    mae: number;
    rSquared: number;
    adjRSquared: number | null;
    dof: number;
    reducedChiSquared: number | null;
    aic: number;
    bic: number;
  };
  derivedMetrics: Record<string, number | null>;
  xData: number[];
  yPredicted: number[];
  residuals: number[];
  curve: {
    x: number[];
    y: number[];
    ci95Lower?: (number | null)[] | null;
    ci95Upper?: (number | null)[] | null;
    pi95Lower?: (number | null)[] | null;
    pi95Upper?: (number | null)[] | null;
  };
  warnings: string[];
}

export const FittingModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { project, activeWorkbook, activeGraph, updateProject, addAnalysisResult, addGraph, appendHistory, logConsole } = useAppStore();
  const [wbId, setWbId] = useState(activeWorkbook?.id ?? project.workbooks[0]?.id ?? '');
  const wb = project.workbooks.find((w) => w.id === wbId) ?? project.workbooks[0];
  const [sheetId, setSheetId] = useState(wb?.activeSheetId ?? wb?.sheets[0]?.id ?? '');
  const sheet = wb?.sheets.find((s) => s.id === sheetId) ?? wb?.sheets[0];

  const defaultX = sheet?.columns.find((c) => c.role === 'X' || c.role === 'Time')?.id ?? sheet?.columns[0]?.id ?? '';
  const defaultY = sheet?.columns.find((c) => c.role === 'Y')?.id ?? sheet?.columns[1]?.id ?? '';
  const defaultErr = sheet?.columns.find((c) => c.role === 'Y Error' || c.role === 'Weight')?.id ?? '';

  const [xColId, setXColId] = useState(defaultX);
  const [yColId, setYColId] = useState(defaultY);
  const [sigmaColId, setSigmaColId] = useState(defaultErr);

  useEffect(() => {
    if (wb && !wb.sheets.some((s) => s.id === sheetId)) {
      setSheetId(wb.activeSheetId ?? wb.sheets[0]?.id ?? '');
    }
  }, [wb, sheetId]);

  useEffect(() => {
    if (!sheet) return;
    if (!sheet.columns.some((c) => c.id === xColId)) {
      setXColId(sheet.columns.find((c) => c.role === 'X' || c.role === 'Time')?.id ?? sheet.columns[0]?.id ?? '');
    }
    if (!sheet.columns.some((c) => c.id === yColId)) {
      setYColId(sheet.columns.find((c) => c.role === 'Y')?.id ?? sheet.columns[1]?.id ?? sheet.columns[0]?.id ?? '');
    }
    if (sigmaColId && !sheet.columns.some((c) => c.id === sigmaColId)) {
      setSigmaColId(sheet.columns.find((c) => c.role === 'Y Error' || c.role === 'Weight')?.id ?? '');
    }
  }, [sheet, xColId, yColId, sigmaColId]);
  const [model, setModel] = useState('gaussian');
  const [degree, setDegree] = useState(2);
  const [numPeaks, setNumPeaks] = useState(2);
  const [customEquation, setCustomEquation] = useState('a * exp(-b * x) + c');
  const [initialJson, setInitialJson] = useState('');
  const [boundsJson, setBoundsJson] = useState('');
  const [result, setResult] = useState<FitResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const xCol = sheet?.columns.find((c) => c.id === xColId);
  const yCol = sheet?.columns.find((c) => c.id === yColId);
  const sigmaCol = sigmaColId ? sheet?.columns.find((c) => c.id === sigmaColId) : undefined;

  const runFit = async () => {
    if (!xCol || !yCol) return;
    setBusy(true);
    setError(null);
    try {
      const initialParameters = initialJson.trim() ? JSON.parse(initialJson) : undefined;
      const bounds = boundsJson.trim() ? JSON.parse(boundsJson) : undefined;
      const res = await callEngine<FitResponse>('/api/v1/fit', {
        model,
        degree,
        numPeaks,
        customEquation: model === 'custom' ? customEquation : undefined,
        x: xCol.values,
        y: yCol.values,
        sigma: sigmaCol ? sigmaCol.values : undefined,
        initialParameters,
        bounds,
      });
      setResult(res);
      logConsole('success', `Curve fit (${model}) converged: R²=${res.metrics.rSquared?.toFixed(5)}, RMSE=${res.metrics.rmse?.toPrecision(4)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const applyToProject = () => {
    if (!result || !wb || !sheet || !xCol || !yCol) return;
    const summary = `${result.model} (${result.equation}) | R²=${result.metrics.rSquared.toFixed(5)}, RMSE=${result.metrics.rmse.toPrecision(4)}`;
    const reportDoc = addAnalysisResult({
      name: `Fit: ${yCol.name} (${result.model})`,
      kind: 'fit',
      summary,
      payload: result as unknown as Record<string, unknown>,
    });

    // Overlay onto active or matching linked graph or create one
    const existingGraph =
      (activeGraph && activeGraph.curves.some((c) => c.workbookId === wb.id && c.sheetId === sheet.id) ? activeGraph : undefined) ??
      project.graphs.find((g) =>
        g.curves.some((c) => c.workbookId === wb.id && c.sheetId === sheet.id && c.yColId === yCol.id),
      );
    const fitCurveObj = {
      id: `curve-fit-${crypto.randomUUID().slice(0, 6)}`,
      name: `Fit (${result.model})`,
      layerId: existingGraph?.layers[0].id ?? '',
      chartType: 'line' as const,
      workbookId: wb.id,
      sheetId: sheet.id,
      xColId: xCol.id,
      yColId: yCol.id,
      color: '#dc2626',
      lineWidth: 2.2,
      lineOpacity: 1,
      linePattern: 'dashed' as const,
      symbol: 'none' as const,
      symbolSize: 0,
      symbolFill: '#dc2626',
      symbolBorder: '#fff',
      symbolOpacity: 1,
      visible: true,
      order: 10,
      errorBar: { mode: 'none' as const, capSize: 4, lineWidth: 1 },
      inlineX: result.curve.x,
      inlineY: result.curve.y,
    };

    if (existingGraph) {
      updateProject((p) => ({
        ...p,
        graphs: p.graphs.map((g) =>
          g.id === existingGraph.id ? { ...g, curves: [...g.curves, fitCurveObj] } : g,
        ),
      }));
    } else {
      const g = createGraphTemplate(
        `Fit: ${yCol.name}`,
        `${yCol.name} vs ${xCol.name} (${result.model} Fit)`,
        'scatter',
        xCol.name,
        xCol.units,
        yCol.name,
        yCol.units,
      );
      g.curves.push({
        id: `curve-raw-${crypto.randomUUID().slice(0, 6)}`,
        name: yCol.name,
        layerId: g.layers[0].id,
        chartType: 'scatter',
        workbookId: wb.id,
        sheetId: sheet.id,
        xColId: xCol.id,
        yColId: yCol.id,
        color: '#1d4ed8',
        lineWidth: 1.5,
        lineOpacity: 1,
        linePattern: 'none',
        symbol: 'circle',
        symbolSize: 4.5,
        symbolFill: '#1d4ed8',
        symbolBorder: '#fff',
        symbolOpacity: 1,
        visible: true,
        order: 0,
        errorBar: { mode: 'none', capSize: 4, lineWidth: 1 },
      });
      fitCurveObj.layerId = g.layers[0].id;
      g.curves.push(fitCurveObj);
      if (result.curve.ci95Lower && result.curve.ci95Upper) {
        g.curves.push(
          {
            id: `curve-ci-lo-${crypto.randomUUID().slice(0, 6)}`,
            name: '95% CI Lower',
            layerId: g.layers[0].id,
            chartType: 'line',
            workbookId: wb.id,
            sheetId: sheet.id,
            xColId: xCol.id,
            yColId: yCol.id,
            color: '#94a3b8',
            lineWidth: 1.1,
            lineOpacity: 0.8,
            linePattern: 'dashed',
            symbol: 'none',
            symbolSize: 2,
            symbolFill: '#94a3b8',
            symbolBorder: '#fff',
            symbolOpacity: 1,
            visible: true,
            order: 11,
            errorBar: { mode: 'none', capSize: 4, lineWidth: 1 },
            inlineX: result.curve.x,
            inlineY: result.curve.ci95Lower,
          },
          {
            id: `curve-ci-hi-${crypto.randomUUID().slice(0, 6)}`,
            name: '95% CI Upper',
            layerId: g.layers[0].id,
            chartType: 'line',
            workbookId: wb.id,
            sheetId: sheet.id,
            xColId: xCol.id,
            yColId: yCol.id,
            color: '#94a3b8',
            lineWidth: 1.1,
            lineOpacity: 0.8,
            linePattern: 'dashed',
            symbol: 'none',
            symbolSize: 2,
            symbolFill: '#94a3b8',
            symbolBorder: '#fff',
            symbolOpacity: 1,
            visible: true,
            order: 12,
            errorBar: { mode: 'none', capSize: 4, lineWidth: 1 },
            inlineX: result.curve.x,
            inlineY: result.curve.ci95Upper,
          },
        );
      }
      addGraph(g);
    }

    appendHistory({
      operation: 'Curve Fitting',
      inputSummary: `${sheet.name}: ${yCol.name} vs ${xCol.name}`,
      parameters: { model: result.model, equation: result.equation },
      method: 'SciPy curve_fit (LM / TRF)',
      resultSummary: summary,
      outputTargetId: reportDoc.id,
    });
    onClose();
  };

  // Compact SVG preview geometry for fit + residuals (strictly aligned to result arrays)
  const svgPreview = useMemo(() => {
    if (!result) return null;
    const pts = result.xData.map((x, i) => ({ x, y: result.yPredicted[i] + result.residuals[i] }));
    const allX = [...result.xData, ...result.curve.x];
    const allY = [...pts.map((p) => p.y), ...result.curve.y];
    const xmin = Math.min(...allX);
    const xmax = Math.max(...allX) || xmin + 1;
    const ymin = Math.min(...allY);
    const ymax = Math.max(...allY) || ymin + 1;
    const mapX = (v: number) => 36 + ((v - xmin) / Math.max(xmax - xmin, 1e-12)) * 390;
    const mapY = (v: number) => 175 - ((v - ymin) / Math.max(ymax - ymin, 1e-12)) * 155;
    const path = result.curve.x
      .map((xv, i) => `${i === 0 ? 'M' : 'L'}${mapX(xv).toFixed(1)},${mapY(result.curve.y[i]).toFixed(1)}`)
      .join(' ');
    const rMax = Math.max(...result.residuals.map(Math.abs), 1e-9);
    const mapResY = (r: number) => 225 - (r / rMax) * 28;
    return { pts, path, mapX, mapY, mapResY };
  }, [result, xCol, yCol]);

  return (
    <div className="modal-backdrop">
      <div className="modal-window wide">
        <div className="modal-header">
          <h3 className="modal-title">Scientific Curve Fitting Engine (SciPy / SymPy)</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>

        <div className="modal-body" style={{ display: 'grid', gridTemplateColumns: '320px 1fr', gap: 16 }}>
          <div>
            <div className="prop-row">
              <label className="prop-label">Workbook</label>
              <select className="select" value={wb?.id ?? ''} onChange={(e) => setWbId(e.target.value)}>
                {project.workbooks.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
            <div className="prop-row">
              <label className="prop-label">Worksheet</label>
              <select className="select" value={sheet?.id ?? ''} onChange={(e) => setSheetId(e.target.value)}>
                {wb?.sheets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div className="prop-row">
                <label className="prop-label">X Column</label>
                <select className="select" value={xColId} onChange={(e) => setXColId(e.target.value)}>
                  {sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <div className="prop-row">
                <label className="prop-label">Y Column</label>
                <select className="select" value={yColId} onChange={(e) => setYColId(e.target.value)}>
                  {sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
            </div>
            <div className="prop-row">
              <label className="prop-label">Uncertainty / Sigma Column (optional)</label>
              <select className="select" value={sigmaColId} onChange={(e) => setSigmaColId(e.target.value)}>
                <option value="">Unweighted (equal weights)</option>
                {sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div className="prop-row">
              <label className="prop-label">Mathematical Model</label>
              <select aria-label="Mathematical Model" className="select" value={model} onChange={(e) => setModel(e.target.value)}>
                {FIT_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </div>
            {model === 'polynomial' && (
              <div className="prop-row">
                <label className="prop-label">Degree</label>
                <input className="input mono" type="number" min={1} max={12} value={degree} onChange={(e) => setDegree(Number(e.target.value) || 2)} />
              </div>
            )}
            {(model === 'multi_gaussian' || model === 'multi_lorentzian') && (
              <div className="prop-row">
                <label className="prop-label">Number of Peaks</label>
                <input aria-label="Number of Peaks" className="input mono" type="number" min={1} max={8} value={numPeaks} onChange={(e) => setNumPeaks(Number(e.target.value) || 2)} />
              </div>
            )}
            {model === 'custom' && (
              <div className="prop-row">
                <label className="prop-label">Equation y(x, params...)</label>
                <input className="input mono" value={customEquation} onChange={(e) => setCustomEquation(e.target.value)} />
              </div>
            )}
            <div className="prop-row">
              <label className="prop-label">Initial Guesses JSON (optional)</label>
              <input className="input mono" placeholder='{"A": 4.0, "xc": 5.0}' value={initialJson} onChange={(e) => setInitialJson(e.target.value)} />
            </div>
            <div className="prop-row">
              <label className="prop-label">Parameter Bounds JSON (optional)</label>
              <input className="input mono" placeholder='{"sigma": [0.01, 10]}' value={boundsJson} onChange={(e) => setBoundsJson(e.target.value)} />
            </div>
            <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy} onClick={runFit}>
              <Play size={14} /> {busy ? 'Fitting...' : 'Execute Fit'}
            </button>
          </div>

          <div style={{ minWidth: 0 }}>
            {error && <div className="alert alert-error">{error}</div>}
            {!result ? (
              <div className="alert alert-info">
                Configure dataset and model on the left, then click <strong>Execute Fit</strong> to compute nonlinear least-squares parameters, 1σ uncertainties, residuals, and goodness-of-fit diagnostics.
              </div>
            ) : (
              <div>
                <div className="alert alert-info mono" style={{ fontSize: 11.5 }}>
                  {result.equation} | Converged: {String(result.converged)} ({result.nfev} evals) | R²={result.metrics.rSquared?.toFixed(6)} | RMSE={result.metrics.rmse?.toPrecision(5)}
                </div>

                {svgPreview && (
                  <svg viewBox="0 0 450 265" style={{ width: '100%', maxHeight: 230, border: '1px solid var(--border-subtle)', background: '#ffffff', marginBottom: 10 }}>
                    <rect x={36} y={12} width={390} height={163} fill="none" stroke="#cbd5e1" />
                    {svgPreview.pts.map((pt, i) => (
                      <circle key={i} cx={svgPreview.mapX(pt.x)} cy={svgPreview.mapY(pt.y)} r={2.8} fill="#1d4ed8" />
                    ))}
                    <path d={svgPreview.path} fill="none" stroke="#dc2626" strokeWidth={2} />
                    <line x1={36} y1={225} x2={426} y2={225} stroke="#94a3b8" strokeDasharray="3 3" />
                    {result.residuals.map((r, i) => (
                      <circle key={`r-${i}`} cx={svgPreview.mapX(result.xData[i])} cy={svgPreview.mapResY(r)} r={2} fill="#059669" />
                    ))}
                    <text x={40} y={193} fontSize={9} fill="#475569">Residuals</text>
                  </svg>
                )}

                <table className="sci-table mono">
                  <thead>
                    <tr>
                      <th>Param</th>
                      <th>Value</th>
                      <th>Std Error</th>
                      <th>95% CI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.parameters.map((p) => (
                      <tr key={p.name}>
                        <td>{p.name}</td>
                        <td>{p.value?.toPrecision(6)}</td>
                        <td>{p.stdError?.toPrecision(4) ?? '—'}</td>
                        <td>{p.ci95Lower !== null && p.ci95Upper !== null ? `[${p.ci95Lower.toPrecision(4)}, ${p.ci95Upper.toPrecision(4)}]` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Close</button>
          <button className="btn btn-primary" disabled={!result} onClick={applyToProject}>
            Overlay on Graph & Save Report
          </button>
        </div>
      </div>
    </div>
  );
};
