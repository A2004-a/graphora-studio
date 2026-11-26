import React, { useEffect, useState } from 'react';
import { Play, X } from 'lucide-react';
import { createGraphTemplate } from '../../core/project/projectManager';
import { callEngine } from '../../services/engineClient';
import { useAppStore } from '../../store/useAppStore';

function useSheetColumns() {
  const { project, activeWorkbook } = useAppStore();
  const wb = activeWorkbook ?? project.workbooks[0];
  const [wbId, setWbId] = useState(wb?.id ?? '');
  const curWb = project.workbooks.find((w) => w.id === wbId) ?? wb;
  const [sheetId, setSheetId] = useState(curWb?.activeSheetId ?? curWb?.sheets[0]?.id ?? '');
  const curSheet = curWb?.sheets.find((s) => s.id === sheetId) ?? curWb?.sheets[0];
  const [xColId, setXColId] = useState(curSheet?.columns.find((c) => c.role === 'X' || c.role === 'Time')?.id ?? curSheet?.columns[0]?.id ?? '');
  const [yColId, setYColId] = useState(curSheet?.columns.find((c) => c.role === 'Y')?.id ?? curSheet?.columns[1]?.id ?? '');

  useEffect(() => {
    if (curWb && !curWb.sheets.some((s) => s.id === sheetId)) {
      setSheetId(curWb.activeSheetId ?? curWb.sheets[0]?.id ?? '');
    }
  }, [curWb, sheetId]);

  useEffect(() => {
    if (!curSheet) return;
    if (!curSheet.columns.some((c) => c.id === xColId)) {
      setXColId(curSheet.columns.find((c) => c.role === 'X' || c.role === 'Time')?.id ?? curSheet.columns[0]?.id ?? '');
    }
    if (!curSheet.columns.some((c) => c.id === yColId)) {
      setYColId(curSheet.columns.find((c) => c.role === 'Y')?.id ?? curSheet.columns[1]?.id ?? curSheet.columns[0]?.id ?? '');
    }
  }, [curSheet, xColId, yColId]);

  return {
    project,
    wb: curWb,
    sheet: curSheet,
    wbId,
    setWbId,
    sheetId,
    setSheetId,
    xColId,
    setXColId,
    yColId,
    setYColId,
    xCol: curSheet?.columns.find((c) => c.id === xColId),
    yCol: curSheet?.columns.find((c) => c.id === yColId),
  };
}

export const PeakAnalysisModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const ctx = useSheetColumns();
  const { activeGraph, addAnalysisResult, appendHistory, updateProject, logConsole } = useAppStore();
  const [baselineMethod, setBaselineMethod] = useState('linear');
  const [peakFitModel, setPeakFitModel] = useState('gaussian');
  const [minDistancePoints, setMinDistancePoints] = useState(3);
  const [result, setResult] = useState<{
    peakCount: number;
    totalIntegratedArea: number;
    peaks: { center: number; height: number; rawHeight?: number; fwhm: number; area: number }[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    if (!ctx.xCol || !ctx.yCol) return;
    setError(null);
    try {
      const res = await callEngine<typeof result>('/api/v1/peaks', {
        x: ctx.xCol.values,
        y: ctx.yCol.values,
        baselineMethod,
        peakFitModel,
        minDistancePoints,
      });
      setResult(res);
      logConsole('success', `Detected ${res?.peakCount ?? 0} peaks.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const saveAndAnnotate = () => {
    if (!result || !ctx.yCol || !ctx.sheet) return;
    const report = addAnalysisResult({
      name: `Peaks: ${ctx.yCol.name}`,
      kind: 'peaks',
      summary: `${result.peakCount} peaks detected | Total Area = ${result.totalIntegratedArea.toPrecision(5)}`,
      payload: result as unknown as Record<string, unknown>,
    });
    const targetGraph =
      ctx.project.graphs.find((g) => g.curves.some((c) => c.workbookId === ctx.wb?.id && c.sheetId === ctx.sheet?.id && c.yColId === ctx.yCol?.id)) ??
      activeGraph ??
      ctx.project.graphs[0];
    if (targetGraph) {
      updateProject((p) => ({
        ...p,
        graphs: p.graphs.map((g) =>
          g.id === targetGraph.id
            ? {
                ...g,
                annotations: [
                  ...g.annotations,
                  ...result.peaks.map((pk, idx) => ({
                    id: `pk-ann-${Date.now()}-${idx}`,
                    type: 'text' as const,
                    x: pk.center,
                    y: pk.rawHeight ?? pk.height,
                    text: `P${idx + 1}: ${pk.center.toPrecision(4)}`,
                    color: '#dc2626',
                    fontSize: 11,
                  })),
                ],
              }
            : g,
        ),
      }));
    }
    appendHistory({
      operation: 'Peak Analysis',
      inputSummary: `${ctx.sheet.name}: ${ctx.yCol.name}`,
      parameters: { baselineMethod, peakFitModel, minDistancePoints },
      method: 'SciPy find_peaks + peak_widths + trapezoid',
      resultSummary: `${result.peakCount} peaks`,
      outputTargetId: report.id,
    });
    onClose();
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window">
        <div className="modal-header">
          <h3 className="modal-title">Peak Detection & Integration</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginBottom: 12 }}>
            <div>
              <label className="prop-label">X Column</label>
              <select className="select" value={ctx.xColId} onChange={(e) => ctx.setXColId(e.target.value)}>
                {ctx.sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="prop-label">Y Signal</label>
              <select className="select" value={ctx.yColId} onChange={(e) => ctx.setYColId(e.target.value)}>
                {ctx.sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="prop-label">Baseline</label>
              <select className="select" value={baselineMethod} onChange={(e) => setBaselineMethod(e.target.value)}>
                <option value="linear">Linear Endpoints</option>
                <option value="als">Asymmetric Least Squares (ALS)</option>
                <option value="minimum">Minimum</option>
                <option value="polynomial">Polynomial</option>
                <option value="none">None</option>
              </select>
            </div>
            <div>
              <label className="prop-label">Peak Fit Model</label>
              <select className="select" value={peakFitModel} onChange={(e) => setPeakFitModel(e.target.value)}>
                <option value="gaussian">Gaussian</option>
                <option value="lorentzian">Lorentzian</option>
                <option value="none">No Curve Fit</option>
              </select>
            </div>
            <div>
              <label className="prop-label">Min Distance (pts)</label>
              <input className="input mono" type="number" min={1} value={minDistancePoints} onChange={(e) => setMinDistancePoints(Number(e.target.value) || 1)} />
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end' }}>
              <button className="btn btn-primary" style={{ width: '100%' }} onClick={run}><Play size={13} /> Detect Peaks</button>
            </div>
          </div>
          {error && <div className="alert alert-error">{error}</div>}
          {result && (
            <table className="sci-table mono">
              <thead>
                <tr><th>#</th><th>Center</th><th>Height</th><th>FWHM</th><th>Area</th></tr>
              </thead>
              <tbody>
                {result.peaks.map((p, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td>{p.center.toPrecision(6)}</td>
                    <td>{p.height.toPrecision(5)}</td>
                    <td>{p.fwhm.toPrecision(5)}</td>
                    <td>{p.area.toPrecision(5)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Close</button>
          <button className="btn btn-primary" disabled={!result} onClick={saveAndAnnotate}>Annotate & Save Report</button>
        </div>
      </div>
    </div>
  );
};

export const FFTModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const ctx = useSheetColumns();
  const { addWorkbook, addGraph, addAnalysisResult, appendHistory, logConsole } = useAppStore();
  const [windowFn, setWindowFn] = useState('hann');
  const [detrend, setDetrend] = useState('mean');
  const [resampleUniform, setResampleUniform] = useState(false);
  const [result, setResult] = useState<{
    dominantFrequency: number;
    dominantAmplitude: number;
    samplingFrequency: number;
    frequencyResolution: number;
    frequencies: number[];
    amplitude: number[];
    power: number[];
    warnings: string[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    if (!ctx.xCol || !ctx.yCol) return;
    setError(null);
    try {
      const res = await callEngine<typeof result>('/api/v1/fft', {
        x: ctx.xCol.values,
        y: ctx.yCol.values,
        window: windowFn,
        detrend,
        resampleUniform,
      });
      setResult(res);
      logConsole('success', `FFT completed: dominant frequency ${res?.dominantFrequency?.toPrecision(5)} Hz.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const createSpectrumArtifacts = () => {
    if (!result || !ctx.yCol) return;
    const now = new Date().toISOString();
    const wbId = `wb-${crypto.randomUUID().slice(0, 8)}`;
    const wsId = `ws-${crypto.randomUUID().slice(0, 8)}`;
    addWorkbook({
      id: wbId,
      name: `FFT: ${ctx.yCol.name}`,
      activeSheetId: wsId,
      createdAt: now,
      updatedAt: now,
      sheets: [
        {
          id: wsId,
          name: 'Spectrum',
          rowCount: result.frequencies.length,
          defaultRowHeight: 26,
          columns: [
            { id: 'c-f', name: 'Frequency', description: 'Frequency bin', units: 'Hz', role: 'Frequency', dataType: 'float', width: 120, values: result.frequencies },
            { id: 'c-a', name: 'Amplitude', description: 'Single-sided amplitude', units: ctx.yCol.units, role: 'Y', dataType: 'float', width: 120, values: result.amplitude },
            { id: 'c-p', name: 'Power', description: 'Spectral power', units: '', role: 'Y', dataType: 'float', width: 120, values: result.power },
          ],
        },
      ],
    });
    const g = createGraphTemplate(`FFT: ${ctx.yCol.name}`, `Amplitude Spectrum (${windowFn} window)`, 'line', 'Frequency', 'Hz', 'Amplitude', ctx.yCol.units);
    g.curves.push({
      id: `c-${crypto.randomUUID().slice(0, 6)}`,
      name: 'Amplitude Spectrum',
      layerId: g.layers[0].id,
      chartType: 'line',
      workbookId: wbId,
      sheetId: wsId,
      xColId: 'c-f',
      yColId: 'c-a',
      color: '#7c3aed',
      lineWidth: 1.8,
      lineOpacity: 1,
      linePattern: 'solid',
      symbol: 'none',
      symbolSize: 3,
      symbolFill: '#7c3aed',
      symbolBorder: '#fff',
      symbolOpacity: 1,
      visible: true,
      order: 0,
      errorBar: { mode: 'none', capSize: 4, lineWidth: 1 },
    });
    addGraph(g);
    addAnalysisResult({
      name: `FFT Summary: ${ctx.yCol.name}`,
      kind: 'fft',
      summary: `Dominant f=${result.dominantFrequency.toPrecision(5)} Hz (Amp=${result.dominantAmplitude.toPrecision(4)}) | fs=${result.samplingFrequency.toPrecision(5)} Hz`,
      payload: result as unknown as Record<string, unknown>,
    });
    appendHistory({
      operation: 'FFT Spectrum',
      inputSummary: `${ctx.yCol.name}`,
      parameters: { window: windowFn, detrend, resampleUniform },
      method: 'SciPy rfft with coherent window gain',
      resultSummary: `f0=${result.dominantFrequency.toPrecision(5)} Hz`,
    });
    onClose();
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window">
        <div className="modal-header">
          <h3 className="modal-title">FFT & Spectral Analysis</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 12 }}>
            <div>
              <label className="prop-label">Time / X</label>
              <select className="select" value={ctx.xColId} onChange={(e) => ctx.setXColId(e.target.value)}>
                {ctx.sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="prop-label">Signal Y</label>
              <select className="select" value={ctx.yColId} onChange={(e) => ctx.setYColId(e.target.value)}>
                {ctx.sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="prop-label">Window Function</label>
              <select className="select" value={windowFn} onChange={(e) => setWindowFn(e.target.value)}>
                <option value="hann">Hann</option>
                <option value="hamming">Hamming</option>
                <option value="blackman">Blackman</option>
                <option value="kaiser">Kaiser (β=8.6)</option>
                <option value="rectangular">Rectangular (None)</option>
              </select>
            </div>
            <div>
              <label className="prop-label">Detrend</label>
              <select className="select" value={detrend} onChange={(e) => setDetrend(e.target.value)}>
                <option value="mean">Subtract Mean (DC)</option>
                <option value="linear">Linear Detrend</option>
                <option value="none">None</option>
              </select>
            </div>
          </div>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
            <input type="checkbox" checked={resampleUniform} onChange={(e) => setResampleUniform(e.target.checked)} />
            Resample linearly to uniform grid if spacing varies
          </label>
          <div>
            <button className="btn btn-primary" onClick={run}><Play size={13} /> Compute Spectrum</button>
          </div>
          {error && <div className="alert alert-error" style={{ marginTop: 10 }}>{error}</div>}
          {result && (
            <div className="alert alert-info mono" style={{ marginTop: 10 }}>
              Sampling fs = {result.samplingFrequency?.toPrecision(5) ?? '—'} Hz | Δf = {result.frequencyResolution?.toPrecision(4) ?? '—'} Hz | Dominant Peak = {result.dominantFrequency?.toPrecision(6) ?? '—'} Hz (Amp = {result.dominantAmplitude?.toPrecision(5) ?? '—'})
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Close</button>
          <button className="btn btn-primary" disabled={!result} onClick={createSpectrumArtifacts}>Create Spectrum Worksheet & Plot</button>
        </div>
      </div>
    </div>
  );
};

export const MathTransformModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const ctx = useSheetColumns();
  const { updateProject, appendHistory, logConsole } = useAppStore();
  const [operation, setOperation] = useState('smooth');
  const [mode, setMode] = useState('minmax');
  const [method, setMethod] = useState('savgol');
  const [interpMethod, setInterpMethod] = useState('cubic');
  const [numPoints, setNumPoints] = useState(100);
  const [filterType, setFilterType] = useState<'lowpass' | 'highpass' | 'bandpass' | 'bandstop'>('lowpass');
  const [cutoffHz, setCutoffHz] = useState(50);
  const [lowCutoffHz, setLowCutoffHz] = useState(20);
  const [highCutoffHz, setHighCutoffHz] = useState(80);
  const [windowLength, setWindowLength] = useState(7);
  const [order, setOrder] = useState(1);
  const [summaryMsg, setSummaryMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const execute = async () => {
    if (!ctx.xCol || !ctx.yCol || !ctx.wb || !ctx.sheet) return;
    setError(null);
    try {
      const res = await callEngine<{
        x: number[];
        y: number[];
        summary: Record<string, number>;
        warnings: string[];
      }>('/api/v1/math', {
        operation,
        mode,
        method: operation === 'interpolate' ? interpMethod : method,
        numPoints,
        filterType,
        cutoffHz,
        lowCutoffHz,
        highCutoffHz,
        windowLength,
        order,
        x: ctx.xCol.values,
        y: ctx.yCol.values,
      });
      const derivedName = `${ctx.yCol.name}_${operation}`;
      updateProject((p) => ({
        ...p,
        workbooks: p.workbooks.map((w) =>
          w.id !== ctx.wb!.id
            ? w
            : {
                ...w,
                sheets: w.sheets.map((s) =>
                  s.id !== ctx.sheet!.id
                    ? s
                    : (() => {
                        const nextRowCount = Math.max(s.rowCount, res.y.length);
                        const padArr = (arr: (string | number | boolean | null)[]) =>
                          arr.length < nextRowCount ? [...arr, ...Array(nextRowCount - arr.length).fill(null)] : arr;
                        const paddedCols = s.columns.map((c) => ({ ...c, values: padArr(c.values) }));
                        const addedCols = [
                          ...(operation === 'interpolate' && res.x.length !== s.rowCount
                            ? [
                                {
                                  id: `col-${crypto.randomUUID().slice(0, 8)}`,
                                  name: `${ctx.xCol!.name}_resampled`,
                                  description: 'Uniform/resampled X axis',
                                  units: ctx.xCol!.units,
                                  role: 'X' as const,
                                  dataType: 'float' as const,
                                  width: 130,
                                  values: padArr(res.x),
                                },
                              ]
                            : []),
                          {
                            id: `col-${crypto.randomUUID().slice(0, 8)}`,
                            name: derivedName,
                            description: `Derived via ${operation} from ${ctx.yCol!.name}`,
                            units: ctx.yCol!.units,
                            role: 'Y' as const,
                            dataType: 'float' as const,
                            width: 135,
                            values: padArr(res.y),
                          },
                        ];
                        return {
                          ...s,
                          rowCount: nextRowCount,
                          columns: [...paddedCols, ...addedCols],
                        };
                      })(),
                ),
              },
        ),
      }));
      const extra = Object.entries(res.summary).map(([k, v]) => `${k}=${Number(v).toPrecision(6)}`).join(', ');
      setSummaryMsg(`Added derived column '${derivedName}'. ${extra}`);
      appendHistory({
        operation: `Math: ${operation}`,
        inputSummary: `${ctx.yCol.name} vs ${ctx.xCol.name}`,
        parameters: { operation, mode, method: operation === 'interpolate' ? interpMethod : method, windowLength, order },
        method: 'NumPy / SciPy Numerical Engine',
        resultSummary: extra || `Created column ${derivedName}`,
      });
      logConsole('success', `Computed '${derivedName}' non-destructively.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window">
        <div className="modal-header">
          <h3 className="modal-title">Mathematical Analysis & Data Transformation</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
            <div>
              <label className="prop-label">X Column</label>
              <select className="select" value={ctx.xColId} onChange={(e) => ctx.setXColId(e.target.value)}>
                {ctx.sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="prop-label">Target Y Column (Preserved)</label>
              <select className="select" value={ctx.yColId} onChange={(e) => ctx.setYColId(e.target.value)}>
                {ctx.sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="prop-label">Operation</label>
              <select className="select" value={operation} onChange={(e) => setOperation(e.target.value)}>
                <option value="smooth">Smooth Signal</option>
                <option value="derivative">Numerical Derivative (dY/dX)</option>
                <option value="integrate">Numerical Integration (Cumulative & Definite)</option>
                <option value="normalize">Normalize</option>
                <option value="filter">Butterworth Frequency Filter</option>
                <option value="interpolate">Interpolate / Resample</option>
              </select>
            </div>
            {operation === 'normalize' && (
              <div>
                <label className="prop-label">Normalize Mode</label>
                <select className="select" value={mode} onChange={(e) => setMode(e.target.value)}>
                  <option value="minmax">Min-Max [0, 1]</option>
                  <option value="zscore">Z-Score (Standardize)</option>
                  <option value="max">Max Absolute</option>
                  <option value="area">Unit Area</option>
                </select>
              </div>
            )}
            {operation === 'smooth' && (
              <div>
                <label className="prop-label">Smoothing Method</label>
                <select className="select" value={method} onChange={(e) => setMethod(e.target.value)}>
                  <option value="savgol">Savitzky-Golay</option>
                  <option value="moving_average">Moving Average</option>
                  <option value="gaussian">Gaussian Kernel</option>
                </select>
              </div>
            )}
            {operation === 'derivative' && (
              <div>
                <label className="prop-label">Derivative Order</label>
                <select className="select" value={order} onChange={(e) => setOrder(Number(e.target.value))}>
                  <option value={1}>1st Derivative (dy/dx)</option>
                  <option value={2}>2nd Derivative (d²y/dx²)</option>
                </select>
              </div>
            )}
            {operation === 'interpolate' && (
              <>
                <div>
                  <label className="prop-label">Interpolation Method</label>
                  <select className="select" value={interpMethod} onChange={(e) => setInterpMethod(e.target.value)}>
                    <option value="cubic">Cubic Spline</option>
                    <option value="pchip">PCHIP Monotone</option>
                    <option value="linear">Linear</option>
                  </select>
                </div>
                <div>
                  <label className="prop-label">Resampled Points</label>
                  <input className="input mono" type="number" min={10} value={numPoints} onChange={(e) => setNumPoints(Math.max(10, Number(e.target.value) || 100))} />
                </div>
              </>
            )}
            {operation === 'filter' && (
              <>
                <div>
                  <label className="prop-label">Filter Type</label>
                  <select className="select" value={filterType} onChange={(e) => setFilterType(e.target.value as typeof filterType)}>
                    <option value="lowpass">Low-Pass</option>
                    <option value="highpass">High-Pass</option>
                    <option value="bandpass">Band-Pass</option>
                    <option value="bandstop">Band-Stop / Notch</option>
                  </select>
                </div>
                {filterType === 'lowpass' || filterType === 'highpass' ? (
                  <div>
                    <label className="prop-label">Cutoff Frequency (Hz)</label>
                    <input className="input mono" type="number" step="any" min={0.001} value={cutoffHz} onChange={(e) => setCutoffHz(Number(e.target.value) || 10)} />
                  </div>
                ) : (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <div>
                      <label className="prop-label">Low (Hz)</label>
                      <input className="input mono" type="number" step="any" value={lowCutoffHz} onChange={(e) => setLowCutoffHz(Number(e.target.value) || 5)} />
                    </div>
                    <div>
                      <label className="prop-label">High (Hz)</label>
                      <input className="input mono" type="number" step="any" value={highCutoffHz} onChange={(e) => setHighCutoffHz(Number(e.target.value) || 50)} />
                    </div>
                  </div>
                )}
              </>
            )}
            {(operation === 'smooth' || operation === 'derivative') && (
              <div>
                <label className="prop-label">Window Length</label>
                <input className="input mono" type="number" min={3} value={windowLength} onChange={(e) => setWindowLength(Number(e.target.value) || 7)} />
              </div>
            )}
          </div>
          {error && <div className="alert alert-error">{error}</div>}
          {summaryMsg && <div className="alert alert-info">{summaryMsg}</div>}
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Close</button>
          <button className="btn btn-primary" onClick={execute}>Compute & Append Derived Column</button>
        </div>
      </div>
    </div>
  );
};

export const StatisticsModal: React.FC<{ initialTest: string; onClose: () => void }> = ({ initialTest, onClose }) => {
  const ctx = useSheetColumns();
  const { addAnalysisResult, appendHistory, logConsole } = useAppStore();
  const [testType, setTestType] = useState(initialTest || 'descriptive');
  const [selectedCols, setSelectedCols] = useState<string[]>(() =>
    ctx.sheet ? ctx.sheet.columns.slice(0, 2).map((c) => c.id) : [],
  );
  const [mu0, setMu0] = useState(0);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggleCol = (id: string) => {
    setSelectedCols((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const run = async () => {
    if (!ctx.sheet) return;
    setError(null);
    const cols = ctx.sheet.columns.filter((c) => selectedCols.includes(c.id));
    if (!cols.length) {
      setError('Select at least one column.');
      return;
    }
    try {
      const res = await callEngine<Record<string, unknown>>('/api/v1/stats', {
        testType,
        groups: cols.map((c) => c.values),
        groupNames: cols.map((c) => c.name),
        mu0,
      });
      setResult(res);
      const doc = addAnalysisResult({
        name: `Stats: ${testType}`,
        kind: 'stats',
        summary: `Executed ${testType} on ${cols.map((c) => c.name).join(', ')}`,
        payload: res,
      });
      appendHistory({
        operation: `Statistics (${testType})`,
        inputSummary: cols.map((c) => c.name).join(', '),
        parameters: { testType, mu0 },
        method: 'SciPy Stats Engine',
        resultSummary: res.pValue !== undefined && res.pValue !== null ? `p=${Number(res.pValue).toExponential(3)}` : 'Descriptive summaries',
        outputTargetId: doc.id,
      });
      logConsole('success', `Statistical analysis '${testType}' completed.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window wide">
        <div className="modal-header">
          <h3 className="modal-title">Statistical Analysis Engine</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
            <div>
              <label className="prop-label">Statistical Method</label>
              <select className="select" value={testType} onChange={(e) => setTestType(e.target.value)}>
                <option value="descriptive">Descriptive Statistics</option>
                <option value="ttest_1samp">One-Sample t-Test</option>
                <option value="ttest_ind">Independent Two-Sample t-Test (Welch)</option>
                <option value="ttest_rel">Paired t-Test</option>
                <option value="anova">One-Way ANOVA</option>
                <option value="kruskal">Kruskal-Wallis H-Test (Nonparametric)</option>
                <option value="correlation">Pearson / Spearman Correlation & OLS</option>
                <option value="kendall">Kendall's Tau Correlation</option>
                <option value="permutation">Permutation Test (Monte Carlo)</option>
                <option value="dist_fit">Distribution Fit (Norm / Expon / Weibull / LogNorm)</option>
                <option value="normality">Normality (Shapiro-Wilk) & Q-Q Distribution</option>
                <option value="chi2">Chi-Square Test</option>
                <option value="mann_whitney">Mann-Whitney U (Nonparametric)</option>
                <option value="wilcoxon">Wilcoxon Signed-Rank (Nonparametric)</option>
              </select>
            </div>
            {testType === 'ttest_1samp' && (
              <div>
                <label className="prop-label">Null Hypothesis Mean (μ0)</label>
                <input className="input mono" type="number" step="any" value={mu0} onChange={(e) => setMu0(Number(e.target.value) || 0)} />
              </div>
            )}
          </div>

          <div style={{ marginBottom: 12 }}>
            <div className="prop-label" style={{ marginBottom: 4 }}>Select Columns:</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {ctx.sheet?.columns.map((c) => (
                <label key={c.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 8px', border: '1px solid var(--border-subtle)', borderRadius: 4 }}>
                  <input type="checkbox" checked={selectedCols.includes(c.id)} onChange={() => toggleCol(c.id)} />
                  <span>{c.name}</span>
                </label>
              ))}
            </div>
          </div>

          {error && <div className="alert alert-error">{error}</div>}
          {result && (
            <pre className="mono" style={{ maxHeight: 260, overflow: 'auto', padding: 10, background: 'var(--bg-panel)', border: '1px solid var(--border-subtle)', fontSize: 11.5 }}>
              {JSON.stringify(result, null, 2)}
            </pre>
          )}
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Close</button>
          <button className="btn btn-primary" onClick={run}><Play size={13} /> Run Analysis & Save</button>
        </div>
      </div>
    </div>
  );
};

export const KnifeEdgeLabModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const ctx = useSheetColumns();
  const { addAnalysisResult, addGraph, addMatrix, appendHistory, logConsole } = useAppStore();
  const [smoothWindow, setSmoothWindow] = useState(0);
  const [yScanPosId, setYScanPosId] = useState<string>('');
  const [yScanPowId, setYScanPowId] = useState<string>('');
  const [result, setResult] = useState<{
    axisLabel: string;
    positionUnit: string;
    powerUnit: string;
    scanDirection: string;
    erfModel: Record<string, number>;
    derivativeGaussianModel: Record<string, number>;
    x: number[];
    power: number[];
    absDerivative: number[];
    curve: { x: number[]; erfPower: number[]; gaussianDerivative: number[] };
    dualAxis?: {
      yAxisAnalysis: Record<string, number>;
      ellipticity: number;
      meanBeamRadius_1e2: number;
      xRange: [number, number];
      yRange: [number, number];
      reconstructed2DMatrix: number[][];
    };
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    if (!ctx.xCol || !ctx.yCol) return;
    setError(null);
    const posYCol = ctx.sheet?.columns.find((c) => c.id === yScanPosId);
    const powYCol = ctx.sheet?.columns.find((c) => c.id === yScanPowId);
    try {
      const res = await callEngine<typeof result>('/api/v1/lab/knife-edge', {
        positions: ctx.xCol.values,
        powers: ctx.yCol.values,
        positionY: posYCol?.values,
        powerY: powYCol?.values,
        positionUnit: ctx.xCol.units || 'mm',
        powerUnit: ctx.yCol.units || 'mW',
        smoothWindow,
      });
      setResult(res);
      logConsole(
        'success',
        `Knife-edge beam radius w(1/e²) = ${res?.erfModel.beamRadius_1e2.toPrecision(5)} ${res?.positionUnit}, FWHM = ${res?.erfModel.fwhm.toPrecision(5)} ${res?.positionUnit}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const saveLabOutputs = () => {
    if (!result || !ctx.wb || !ctx.sheet || !ctx.xCol || !ctx.yCol) return;
    const w = result.erfModel.beamRadius_1e2;
    const fwhm = result.erfModel.fwhm;
    const report = addAnalysisResult({
      name: `Knife-Edge Beam (${ctx.yCol.name})`,
      kind: 'knife_edge',
      summary: `w(1/e²)=${w.toPrecision(5)} ${result.positionUnit}, 2w=${(2 * w).toPrecision(5)} ${result.positionUnit}, FWHM=${fwhm.toPrecision(5)} ${result.positionUnit}, R²=${result.erfModel.rSquared.toFixed(6)}`,
      payload: result as unknown as Record<string, unknown>,
    });

    const g = createGraphTemplate(
      'Knife-Edge Gaussian Profile',
      `Laser Beam Knife-Edge & |dP/dx| Fit (w = ${w.toPrecision(4)} ${result.positionUnit})`,
      'scatter',
      ctx.xCol.name,
      result.positionUnit,
      'Normalized / Power',
      result.powerUnit,
    );
    g.curves.push(
      {
        id: `c-ke-raw-${Date.now()}`,
        name: 'Measured Power',
        layerId: g.layers[0].id,
        chartType: 'scatter',
        workbookId: ctx.wb.id,
        sheetId: ctx.sheet.id,
        xColId: ctx.xCol.id,
        yColId: ctx.yCol.id,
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
      },
      {
        id: `c-ke-erf-${Date.now()}`,
        name: 'Exact erf Fit',
        layerId: g.layers[0].id,
        chartType: 'line',
        workbookId: ctx.wb.id,
        sheetId: ctx.sheet.id,
        xColId: ctx.xCol.id,
        yColId: ctx.yCol.id,
        color: '#dc2626',
        lineWidth: 2.2,
        lineOpacity: 1,
        linePattern: 'solid',
        symbol: 'none',
        symbolSize: 0,
        symbolFill: '#dc2626',
        symbolBorder: '#fff',
        symbolOpacity: 1,
        visible: true,
        order: 1,
        errorBar: { mode: 'none', capSize: 4, lineWidth: 1 },
        inlineX: result.curve.x,
        inlineY: result.curve.erfPower,
      },
      {
        id: `c-ke-gauss-${Date.now()}`,
        name: '|dP/dx| Gaussian Fit',
        layerId: g.layers[0].id,
        chartType: 'line',
        workbookId: ctx.wb.id,
        sheetId: ctx.sheet.id,
        xColId: ctx.xCol.id,
        yColId: ctx.yCol.id,
        color: '#059669',
        lineWidth: 2,
        lineOpacity: 1,
        linePattern: 'dashed',
        symbol: 'none',
        symbolSize: 0,
        symbolFill: '#059669',
        symbolBorder: '#fff',
        symbolOpacity: 1,
        visible: true,
        order: 2,
        errorBar: { mode: 'none', capSize: 4, lineWidth: 1 },
        inlineX: result.curve.x,
        inlineY: result.curve.gaussianDerivative,
      },
    );
    addGraph(g);
    if (result.dualAxis?.reconstructed2DMatrix) {
      const nowM = new Date().toISOString();
      addMatrix({
        id: `mat-${crypto.randomUUID().slice(0, 8)}`,
        name: `Reconstructed 2D Beam Fluence`,
        rows: result.dualAxis.reconstructed2DMatrix.length,
        cols: result.dualAxis.reconstructed2DMatrix[0]?.length ?? 24,
        xMin: result.dualAxis.xRange[0],
        xMax: result.dualAxis.xRange[1],
        yMin: result.dualAxis.yRange[0],
        yMax: result.dualAxis.yRange[1],
        xUnits: result.positionUnit,
        yUnits: result.positionUnit,
        zUnits: 'norm',
        colormap: 'inferno',
        viewMode: 'heatmap',
        data: result.dualAxis.reconstructed2DMatrix,
        createdAt: nowM,
        updatedAt: nowM,
      });
    }
    appendHistory({
      operation: 'Knife-Edge Laser Beam Profiling',
      inputSummary: `${ctx.sheet.name}`,
      parameters: { smoothWindow },
      method: 'Exact erf + |dP/dx| Gaussian Fit',
      resultSummary: `w=${w.toPrecision(5)} ${result.positionUnit}, FWHM=${fwhm.toPrecision(5)} ${result.positionUnit}`,
      outputTargetId: report.id,
    });
    onClose();
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window wide">
        <div className="modal-header">
          <h3 className="modal-title">Physics Lab: Knife-Edge Gaussian Laser Beam Profiling</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 12 }}>
            <div>
              <label className="prop-label">Position Column (x)</label>
              <select className="select" value={ctx.xColId} onChange={(e) => ctx.setXColId(e.target.value)}>
                {ctx.sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="prop-label">Power Column P(x)</label>
              <select className="select" value={ctx.yColId} onChange={(e) => ctx.setYColId(e.target.value)}>
                {ctx.sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="prop-label">Pre-Smooth Window (0 = raw)</label>
              <input className="input mono" type="number" min={0} step={2} value={smoothWindow} onChange={(e) => setSmoothWindow(Number(e.target.value) || 0)} />
            </div>
            <div>
              <label className="prop-label">Optional Y-Axis Position Column</label>
              <select className="select" value={yScanPosId} onChange={(e) => setYScanPosId(e.target.value)}>
                <option value="">None (1D X Scan)</option>
                {ctx.sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="prop-label">Optional Y-Axis Power P(y)</label>
              <select className="select" value={yScanPowId} onChange={(e) => setYScanPowId(e.target.value)}>
                <option value="">None</option>
                {ctx.sheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div style={{ display: 'flex', alignItems: 'flex-end' }}>
              <button className="btn btn-primary" style={{ width: '100%' }} onClick={run}><Play size={13} /> Analyze Beam</button>
            </div>
          </div>

          {result?.dualAxis && (
            <div className="alert alert-info mono" style={{ marginBottom: 10 }}>
              Dual-Axis Beam Ellipticity: <strong>{result.dualAxis.ellipticity.toFixed(4)}</strong> | wy (1/e²) = <strong>{result.dualAxis.yAxisAnalysis.beamRadius_1e2.toPrecision(5)} {result.positionUnit}</strong> | Mean Radius = {result.dualAxis.meanBeamRadius_1e2.toPrecision(5)} {result.positionUnit} (2D Fluence Matrix ready on save)
            </div>
          )}

          {error && <div className="alert alert-error">{error}</div>}
          {result && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
              <div>
                <h4 className="prop-group-title">Integrated erf Model (Primary)</h4>
                <table className="sci-table mono">
                  <tbody>
                    <tr><th>Beam Radius w (1/e²)</th><td>{result.erfModel.beamRadius_1e2.toPrecision(6)} ± {result.erfModel.beamRadiusStdErr.toPrecision(3)} {result.positionUnit}</td></tr>
                    <tr><th>Beam Diameter (2w)</th><td>{result.erfModel.beamDiameter_1e2.toPrecision(6)} {result.positionUnit}</td></tr>
                    <tr><th>FWHM</th><td>{result.erfModel.fwhm.toPrecision(6)} {result.positionUnit}</td></tr>
                    <tr><th>Beam Center x₀</th><td>{result.erfModel.centerPosition.toPrecision(6)} {result.positionUnit}</td></tr>
                    <tr><th>Total Power</th><td>{result.erfModel.totalPower.toPrecision(5)} {result.powerUnit}</td></tr>
                    <tr><th>R² / RMSE</th><td>{result.erfModel.rSquared.toFixed(6)} / {result.erfModel.rmse.toPrecision(4)}</td></tr>
                  </tbody>
                </table>
              </div>
              <div>
                <h4 className="prop-group-title">|dP/dx| Gaussian Derivative Cross-Check</h4>
                <table className="sci-table mono">
                  <tbody>
                    <tr><th>Beam Radius w (1/e²)</th><td>{result.derivativeGaussianModel.beamRadius_1e2.toPrecision(6)} ± {result.derivativeGaussianModel.beamRadiusStdErr.toPrecision(3)} {result.positionUnit}</td></tr>
                    <tr><th>FWHM</th><td>{result.derivativeGaussianModel.fwhm.toPrecision(6)} {result.positionUnit}</td></tr>
                    <tr><th>Peak Center x₀</th><td>{result.derivativeGaussianModel.centerPosition.toPrecision(6)} {result.positionUnit}</td></tr>
                    <tr><th>R² / RMSE</th><td>{result.derivativeGaussianModel.rSquared.toFixed(6)} / {result.derivativeGaussianModel.rmse.toPrecision(4)}</td></tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Close</button>
          <button className="btn btn-primary" disabled={!result} onClick={saveLabOutputs}>Plot Beam & Save Report</button>
        </div>
      </div>
    </div>
  );
};

export const UncertaintyModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const [expression, setExpression] = useState('I * R');
  const [varsJson, setVarsJson] = useState('{\n  "I": {"value": 2.0, "uncertainty": 0.05},\n  "R": {"value": 100.0, "uncertainty": 1.5}\n}');
  const [result, setResult] = useState<{
    expression: string;
    value: number;
    uncertainty: number;
    relativeUncertaintyPct: number | null;
    contributions: { variable: string; partialDerivative: number; varianceContribution: number }[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setError(null);
    try {
      const variables = JSON.parse(varsJson);
      const res = await callEngine<typeof result>('/api/v1/lab/uncertainty', { expression, variables });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window">
        <div className="modal-header">
          <h3 className="modal-title">Symbolic Uncertainty Propagation Calculator</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div className="prop-row">
            <label className="prop-label">Formula Expression</label>
            <input className="input mono" value={expression} onChange={(e) => setExpression(e.target.value)} />
          </div>
          <div className="prop-row">
            <label className="prop-label">Variables (value & 1σ uncertainty JSON)</label>
            <textarea className="textarea mono" rows={5} value={varsJson} onChange={(e) => setVarsJson(e.target.value)} />
          </div>
          <button className="btn btn-primary" onClick={run}>Propagate Uncertainty</button>
          {error && <div className="alert alert-error" style={{ marginTop: 10 }}>{error}</div>}
          {result && (
            <div className="alert alert-info mono" style={{ marginTop: 10 }}>
              Result: {result.value.toPrecision(6)} ± {result.uncertainty.toPrecision(5)}
              {result.relativeUncertaintyPct !== null ? ` (${result.relativeUncertaintyPct.toFixed(3)}%)` : ''}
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
