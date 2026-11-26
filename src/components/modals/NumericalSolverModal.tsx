import React, { useState } from 'react';
import { Play, X } from 'lucide-react';
import type { WorkbookDocument } from '../../types/project';
import { createGraphTemplate, STYLE_PRESETS } from '../../core/project/projectManager';
import { callEngine } from '../../services/engineClient';
import { useAppStore } from '../../store/useAppStore';

interface Props {
  initialMode?: 'root' | 'minimize' | 'ode' | 'sweep';
  onClose: () => void;
}

export const NumericalSolverModal: React.FC<Props> = ({ initialMode = 'ode', onClose }) => {
  const { addWorkbook, addGraph, appendHistory, logConsole } = useAppStore();
  const [mode, setMode] = useState<'root' | 'minimize' | 'ode' | 'sweep'>(initialMode);

  // Root / Minimize
  const [expr, setExpr] = useState(initialMode === 'root' ? 'cos(x) - x' : '(x - 2)**2 + sin(x)');
  const [bracketA, setBracketA] = useState(-5);
  const [bracketB, setBracketB] = useState(5);
  const [initGuess, setInitGuess] = useState('0.5');

  // ODE System (supports coupled dy/dt)
  const [tSpanStr, setTSpanStr] = useState('0, 15');
  const [odePoints, setOdePoints] = useState(200);
  const [eqText, setEqText] = useState('y: v\nv: -k*y - c*v');
  const [y0Text, setY0Text] = useState('y=1.0, v=0.0');
  const [paramsText, setParamsText] = useState('k=2.0, c=0.3');

  // Parameter Sweep
  const [sweepKind, setSweepKind] = useState<'expression' | 'ode'>('expression');
  const [sweepExpr, setSweepExpr] = useState('A * exp(-b*x) * cos(w*x)');
  const [sweepParam, setSweepParam] = useState('b');
  const [sweepValuesStr, setSweepValuesStr] = useState('0.1, 0.3, 0.7, 1.2');
  const [sweepFixedStr, setSweepFixedStr] = useState('A=1.0, w=6.283');
  const [sweepXRange, setSweepXRange] = useState('0, 8, 220');

  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const parseKv = (txt: string): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const part of txt.split(',')) {
      const [k, v] = part.split('=').map((s) => s.trim());
      if (k && v && Number.isFinite(Number(v))) out[k] = Number(v);
    }
    return out;
  };

  const runSolver = async () => {
    setRunning(true);
    setError(null);
    try {
      if (mode === 'root') {
        const out = await callEngine<Record<string, unknown>>('/api/v1/numerical', {
          mode: 'root',
          expression: expr,
          variable: 'x',
          a: bracketA,
          b: bracketB,
          x0: Number(initGuess) || 0,
        });
        setResult(out);
      } else if (mode === 'minimize') {
        const out = await callEngine<Record<string, unknown>>('/api/v1/numerical', {
          mode: 'minimize',
          expression: expr,
          variables: ['x'],
          initialGuess: [Number(initGuess) || 0],
        });
        setResult(out);
      } else if (mode === 'ode') {
        const [t0, t1] = tSpanStr.split(',').map((s) => Number(s.trim()));
        const equations = eqText
          .split('\n')
          .map((ln) => ln.trim())
          .filter(Boolean)
          .map((ln) => {
            const [v, rhs] = ln.split(':').map((s) => s.trim());
            return { var: v, expr: rhs };
          });
        const out = await callEngine<Record<string, unknown>>('/api/v1/numerical', {
          mode: 'ode',
          tVar: 't',
          tSpan: [Number.isFinite(t0) ? t0 : 0, Number.isFinite(t1) ? t1 : 10],
          nPoints: odePoints,
          equations,
          y0: parseKv(y0Text),
          params: parseKv(paramsText),
          solver: 'RK45',
        });
        setResult(out);
      } else {
        const sweepValues = sweepValuesStr
          .split(',')
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isFinite(n));
        const [xmin, xmax, npts] = sweepXRange.split(',').map((s) => Number(s.trim()));
        const equations = eqText
          .split('\n')
          .map((ln) => ln.trim())
          .filter(Boolean)
          .map((ln) => {
            const [v, rhs] = ln.split(':').map((s) => s.trim());
            return { var: v, expr: rhs };
          });
        const out = await callEngine<Record<string, unknown>>('/api/v1/numerical', {
          mode: 'sweep',
          sweepKind,
          expression: sweepExpr,
          xVar: 'x',
          xRange: [Number.isFinite(xmin) ? xmin : 0, Number.isFinite(xmax) ? xmax : 10, Number.isFinite(npts) ? npts : 200],
          sweepParam,
          sweepValues,
          fixedParams: parseKv(sweepFixedStr),
          equations,
          y0: parseKv(y0Text),
          tSpan: [Number.isFinite(xmin) ? xmin : 0, Number.isFinite(xmax) ? xmax : 10],
        });
        setResult(out);
      }
      logConsole('success', `Numerical ${mode} computation completed.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const materializeSimulation = () => {
    if (!result) return;
    const now = new Date().toISOString();
    const wbId = `wb-${crypto.randomUUID().slice(0, 8)}`;
    const wsId = `ws-${crypto.randomUUID().slice(0, 8)}`;
    const xColId = `col-${crypto.randomUUID().slice(0, 8)}`;

    let xLabel = 'x';
    let xVals: number[] = [];
    const ySpecs: { name: string; values: (number | null)[] }[] = [];

    if (mode === 'ode' && Array.isArray(result.t)) {
      xLabel = 't';
      xVals = result.t as number[];
      const series = (result.series as Record<string, number[]>) || {};
      for (const [k, vals] of Object.entries(series)) {
        ySpecs.push({ name: k, values: vals });
      }
    } else if (mode === 'sweep' && Array.isArray(result.x)) {
      xLabel = String(result.xLabel || 'x');
      xVals = result.x as number[];
      const curves = (result.curves as { label: string; y: (number | null)[] }[]) || [];
      for (const c of curves) {
        ySpecs.push({ name: c.label, values: c.y });
      }
    } else if (Array.isArray(result.curveX) && Array.isArray(result.curveY)) {
      xLabel = 'x';
      xVals = result.curveX as number[];
      ySpecs.push({ name: 'f(x)', values: result.curveY as (number | null)[] });
    } else {
      return;
    }

    const columns = [
      { id: xColId, name: xLabel, description: 'Simulation domain', units: '', role: 'X' as const, dataType: 'float' as const, width: 120, values: xVals },
      ...ySpecs.map((ys) => ({
        id: `col-${crypto.randomUUID().slice(0, 8)}`,
        name: ys.name,
        description: `Simulated ${mode}`,
        units: '',
        role: 'Y' as const,
        dataType: 'float' as const,
        width: 130,
        values: ys.values,
      })),
    ];

    const wb: WorkbookDocument = {
      id: wbId,
      name: `Simulation (${mode.toUpperCase()})`,
      activeSheetId: wsId,
      createdAt: now,
      updatedAt: now,
      sheets: [{ id: wsId, name: 'Simulated Data', rowCount: xVals.length, defaultRowHeight: 26, columns }],
    };
    addWorkbook(wb);

    const g = createGraphTemplate(`Simulation (${mode})`, `${mode.toUpperCase()} Trajectory`, 'line', xLabel, '', ySpecs[0]?.name || 'Y', '');
    const palette = STYLE_PRESETS.publication.palette;
    ySpecs.forEach((_, idx) => {
      const col = columns[idx + 1];
      const color = palette[idx % palette.length];
      g.curves.push({
        id: `curve-${crypto.randomUUID().slice(0, 8)}`,
        name: col.name,
        layerId: g.layers[0].id,
        chartType: 'line',
        workbookId: wbId,
        sheetId: wsId,
        xColId,
        yColId: col.id,
        color,
        lineWidth: 2,
        lineOpacity: 1,
        linePattern: 'solid',
        symbol: 'none',
        symbolSize: 4,
        symbolFill: color,
        symbolBorder: '#fff',
        symbolOpacity: 1,
        visible: true,
        order: idx,
        errorBar: { mode: 'none', capSize: 4, lineWidth: 1.2 },
      });
    });
    addGraph(g);
    appendHistory({
      operation: `Simulation (${mode})`,
      inputSummary: mode === 'sweep' ? `${sweepParam} = [${sweepValuesStr}]` : expr || eqText,
      parameters: { mode },
      method: 'SciPy Numerical Solver / Simulator',
      resultSummary: `Generated ${xVals.length} points across ${ySpecs.length} series`,
      outputTargetId: g.id,
    });
    onClose();
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window wide">
        <div className="modal-header">
          <h3 className="modal-title">Numerical Solver & Parameter Sweep Simulation Lab</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
            {(
              [
                ['ode', 'ODE IVP Solver (solve_ivp)'],
                ['sweep', 'Parameter Sweep Lab'],
                ['root', 'Root Finder (Brentq)'],
                ['minimize', 'Optimization (Minimize)'],
              ] as const
            ).map(([m, label]) => (
              <button key={m} className={`btn ${mode === m ? 'btn-primary' : ''}`} onClick={() => { setMode(m); setResult(null); setError(null); }}>
                {label}
              </button>
            ))}
          </div>

          {(mode === 'root' || mode === 'minimize') && (
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 10, marginBottom: 12 }}>
              <div>
                <label className="prop-label">Expression f(x)</label>
                <input className="input mono" value={expr} onChange={(e) => setExpr(e.target.value)} />
              </div>
              {mode === 'root' ? (
                <>
                  <div>
                    <label className="prop-label">Bracket [a, b] Min</label>
                    <input className="input mono" type="number" value={bracketA} onChange={(e) => setBracketA(Number(e.target.value))} />
                  </div>
                  <div>
                    <label className="prop-label">Bracket Max</label>
                    <input className="input mono" type="number" value={bracketB} onChange={(e) => setBracketB(Number(e.target.value))} />
                  </div>
                </>
              ) : (
                <div>
                  <label className="prop-label">Initial Guess x0</label>
                  <input className="input mono" value={initGuess} onChange={(e) => setInitGuess(e.target.value)} />
                </div>
              )}
            </div>
          )}

          {mode === 'ode' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
              <div>
                <label className="prop-label">Coupled 1st-Order System (one per line: var: rhs_expr)</label>
                <textarea className="textarea mono" rows={3} value={eqText} onChange={(e) => setEqText(e.target.value)} />
              </div>
              <div style={{ display: 'grid', gap: 8 }}>
                <div>
                  <label className="prop-label">Initial Conditions (var=val, ...)</label>
                  <input className="input mono" value={y0Text} onChange={(e) => setY0Text(e.target.value)} />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                  <div>
                    <label className="prop-label">Params</label>
                    <input className="input mono" value={paramsText} onChange={(e) => setParamsText(e.target.value)} />
                  </div>
                  <div>
                    <label className="prop-label">t Span</label>
                    <input className="input mono" value={tSpanStr} onChange={(e) => setTSpanStr(e.target.value)} />
                  </div>
                  <div>
                    <label className="prop-label">Points</label>
                    <input className="input mono" type="number" value={odePoints} onChange={(e) => setOdePoints(Number(e.target.value) || 200)} />
                  </div>
                </div>
              </div>
            </div>
          )}

          {mode === 'sweep' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
              <div>
                <label className="prop-label">Sweep Mode</label>
                <select className="select" value={sweepKind} onChange={(e) => setSweepKind(e.target.value as 'expression' | 'ode')}>
                  <option value="expression">Parametric Expression y(x; param)</option>
                  <option value="ode">Parametric ODE Trajectory (1st State Var)</option>
                </select>
              </div>
              <div>
                <label className="prop-label">{sweepKind === 'expression' ? 'Formula f(x)' : 'ODE Lines (using shared Params below)'}</label>
                <input
                  className="input mono"
                  value={sweepKind === 'expression' ? sweepExpr : eqText.replace(/\n/g, '; ')}
                  onChange={(e) => (sweepKind === 'expression' ? setSweepExpr(e.target.value) : setEqText(e.target.value.replace(/;\s*/g, '\n')))}
                />
              </div>
              <div>
                <label className="prop-label">Swept Parameter Name & Values</label>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input className="input mono" style={{ width: 65 }} value={sweepParam} onChange={(e) => setSweepParam(e.target.value)} />
                  <input className="input mono" value={sweepValuesStr} onChange={(e) => setSweepValuesStr(e.target.value)} />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                <div>
                  <label className="prop-label">Fixed Params</label>
                  <input className="input mono" value={sweepFixedStr} onChange={(e) => setSweepFixedStr(e.target.value)} />
                </div>
                <div>
                  <label className="prop-label">X/t Range (min, max, N)</label>
                  <input className="input mono" value={sweepXRange} onChange={(e) => setSweepXRange(e.target.value)} />
                </div>
              </div>
            </div>
          )}

          {error && <div className="alert alert-error">{error}</div>}

          {result && (
            <div style={{ background: 'var(--bg-muted)', border: '1px solid var(--border-subtle)', borderRadius: 6, padding: 10, fontSize: 12 }} className="mono">
              {mode === 'root' && (
                <div>
                  Root: <strong>{String(result.root)}</strong> | Method: {String(result.method)} | Residual: {String(result.residual)}
                  {Array.isArray(result.allRoots) && result.allRoots.length > 1 && (
                    <div>All bracketed roots: {result.allRoots.join(', ')}</div>
                  )}
                </div>
              )}
              {mode === 'minimize' && (
                <div>
                  Minimum f(x) = <strong>{String(result.fMin)}</strong> at {JSON.stringify(result.xOpt)} (iterations: {String(result.iterations)})
                </div>
              )}
              {mode === 'ode' && (
                <div>
                  Integrated <strong>{Array.isArray(result.t) ? result.t.length : 0}</strong> time steps via {String(result.solver)} for states [{((result.stateVars as string[]) || []).join(', ')}] (nfev={String(result.nfev)})
                </div>
              )}
              {mode === 'sweep' && (
                <div>
                  Generated <strong>{Array.isArray(result.curves) ? result.curves.length : 0}</strong> parameter sweep curves across {Array.isArray(result.x) ? result.x.length : 0} points.
                </div>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Close</button>
          {result && (
            <button className="btn" onClick={materializeSimulation}>Save to Workbook & Plot</button>
          )}
          <button className="btn btn-primary" disabled={running} onClick={runSolver}>
            <Play size={13} /> {running ? 'Computing...' : 'Run Solver'}
          </button>
        </div>
      </div>
    </div>
  );
};
