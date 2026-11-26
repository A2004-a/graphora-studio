import React, { useMemo, useState } from 'react';
import { ArrowRightLeft, Calculator, Grid3X3, Sparkles } from 'lucide-react';
import type { MatrixDocument } from '../../types/project';
import { createGraphTemplate } from '../../core/project/projectManager';
import { callEngine } from '../../services/engineClient';
import { useAppStore } from '../../store/useAppStore';

interface Props {
  matrix: MatrixDocument;
}

const MatrixCellInput: React.FC<{ value: number; onCommit: (val: number) => void }> = ({ value, onCommit }) => {
  const [draft, setDraft] = useState(Number.isFinite(value) ? String(value) : '');
  const [editing, setEditing] = useState(false);

  return (
    <input
      className="mono"
      type="text"
      value={editing ? draft : Number.isFinite(value) ? String(value) : ''}
      onFocus={() => {
        setDraft(Number.isFinite(value) ? String(value) : '');
        setEditing(true);
      }}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        setEditing(false);
        const num = Number(draft.trim());
        if (draft.trim() !== '' && Number.isFinite(num)) {
          onCommit(num);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          (e.currentTarget as HTMLInputElement).blur();
        } else if (e.key === 'Escape') {
          setEditing(false);
        }
      }}
      style={{
        width: 72,
        height: 24,
        border: 'none',
        background: 'transparent',
        textAlign: 'right',
        padding: '0 6px',
      }}
    />
  );
};

export const MatrixView: React.FC<Props> = ({ matrix }) => {
  const { updateProject, addGraph, addWorkbook, appendHistory, logConsole } = useAppStore();
  const [expr, setExpr] = useState('z * 1.0');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stats = useMemo(() => {
    const flat = matrix.data.flat().filter((v) => Number.isFinite(v));
    if (!flat.length) return null;
    const min = Math.min(...flat);
    const max = Math.max(...flat);
    const mean = flat.reduce((a, b) => a + b, 0) / flat.length;
    return { min, max, mean, count: flat.length };
  }, [matrix.data]);

  const mutateMatrix = (fn: (m: MatrixDocument) => MatrixDocument) => {
    updateProject((p) => ({
      ...p,
      matrices: p.matrices.map((m) => (m.id === matrix.id ? fn(m) : m)),
    }));
  };

  const runMatrixOp = async (operation: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    setError(null);
    try {
      const res = await callEngine<{
        data?: number[][];
        x?: number[];
        y?: number[];
        z?: number[];
        xMin?: number;
        xMax?: number;
        yMin?: number;
        yMax?: number;
      }>('/api/v1/matrix', {
        operation,
        data: matrix.data,
        xMin: matrix.xMin,
        xMax: matrix.xMax,
        yMin: matrix.yMin,
        yMax: matrix.yMax,
        ...extra,
      });
      if (operation === 'to_xyz' && res.x && res.y && res.z) {
        const now = new Date().toISOString();
        const wbId = `wb-${crypto.randomUUID().slice(0, 8)}`;
        const wsId = `ws-${crypto.randomUUID().slice(0, 8)}`;
        addWorkbook({
          id: wbId,
          name: `${matrix.name} (XYZ)`,
          activeSheetId: wsId,
          createdAt: now,
          updatedAt: now,
          sheets: [
            {
              id: wsId,
              name: 'XYZ Data',
              rowCount: res.x.length,
              defaultRowHeight: 26,
              columns: [
                { id: 'c-x', name: 'X', description: 'Matrix X coordinate', units: matrix.xUnits, role: 'X', dataType: 'float', width: 110, values: res.x },
                { id: 'c-y', name: 'Y', description: 'Matrix Y coordinate', units: matrix.yUnits, role: 'Y', dataType: 'float', width: 110, values: res.y },
                { id: 'c-z', name: 'Z', description: 'Matrix Z value', units: matrix.zUnits, role: 'Z', dataType: 'float', width: 110, values: res.z },
              ],
            },
          ],
        });
        logConsole('success', `Converted matrix '${matrix.name}' to XYZ workbook (${res.x.length} rows).`);
      } else if (res.data) {
        mutateMatrix((m) => ({
          ...m,
          data: res.data!,
          rows: res.data!.length,
          cols: res.data![0]?.length ?? m.cols,
          xMin: res.xMin ?? m.xMin,
          xMax: res.xMax ?? m.xMax,
          yMin: res.yMin ?? m.yMin,
          yMax: res.yMax ?? m.yMax,
          updatedAt: new Date().toISOString(),
        }));
        appendHistory({
          operation: `Matrix ${operation}`,
          inputSummary: `${matrix.name} (${matrix.rows}x${matrix.cols})`,
          parameters: extra,
          method: 'NumPy/SciPy 2D Matrix Engine',
          resultSummary: `Output ${res.data.length}x${res.data[0]?.length ?? 0}`,
        });
        logConsole('success', `Matrix operation '${operation}' completed.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const plotAs = (mode: 'heatmap' | 'contour' | 'surface3d') => {
    const g = createGraphTemplate(
      `${matrix.name} (${mode})`,
      `${matrix.name} — ${mode.toUpperCase()}`,
      mode,
      'X',
      matrix.xUnits,
      'Y',
      matrix.yUnits,
    );
    g.matrixId = matrix.id;
    addGraph(g);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 10px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-panel)',
          flexWrap: 'wrap',
        }}
      >
        <button className="btn" disabled={busy} onClick={() => runMatrixOp('transpose')}>
          <ArrowRightLeft size={13} /> Transpose
        </button>
        <button className="btn" disabled={busy} onClick={() => runMatrixOp('normalize')}>
          Normalize [0,1]
        </button>
        <button className="btn" disabled={busy} onClick={() => runMatrixOp('smooth', { sigma: 1.0 })}>
          <Sparkles size={13} /> Gaussian Smooth
        </button>
        <button className="btn" disabled={busy} onClick={() => runMatrixOp('gradient_magnitude')}>
          |Grad Z|
        </button>
        <button className="btn" disabled={busy} onClick={() => runMatrixOp('to_xyz')}>
          <Grid3X3 size={13} /> To XYZ Workbook
        </button>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 6 }}>
          <Calculator size={13} />
          <input
            className="input mono"
            style={{ width: 140, height: 26 }}
            value={expr}
            onChange={(e) => setExpr(e.target.value)}
            placeholder="z*2 + sin(x)"
          />
          <button className="btn" disabled={busy} onClick={() => runMatrixOp('transform', { expression: expr })}>
            Apply f(z,x,y)
          </button>
        </div>

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          <button className="btn btn-primary" onClick={() => plotAs('heatmap')}>
            Heatmap
          </button>
          <button className="btn" onClick={() => plotAs('contour')}>
            Contour
          </button>
          <button className="btn" onClick={() => plotAs('surface3d')}>
            3D Surface
          </button>
        </div>
      </div>

      {error && <div className="alert alert-error" style={{ margin: 8 }}>{error}</div>}

      {/* Bounds bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '5px 12px',
          borderBottom: '1px solid var(--border-subtle)',
          fontSize: 11.5,
          background: 'var(--bg-surface)',
        }}
        className="mono"
      >
        <span>Dims: {matrix.rows} × {matrix.cols}</span>
        <span>X: [{matrix.xMin}, {matrix.xMax}] {matrix.xUnits}</span>
        <span>Y: [{matrix.yMin}, {matrix.yMax}] {matrix.yUnits}</span>
        {stats && (
          <span>
            Min={stats.min.toPrecision(4)} | Max={stats.max.toPrecision(4)} | Mean={stats.mean.toPrecision(4)}
          </span>
        )}
      </div>

      {/* Editable Matrix Cell Grid */}
      <div style={{ flex: 1, overflow: 'auto', padding: 10 }}>
        <table className="sci-table mono" style={{ width: 'max-content' }}>
          <thead>
            <tr>
              <th>Row\Col</th>
              {Array.from({ length: Math.min(matrix.cols, 64) }, (_, c) => (
                <th key={c} style={{ textAlign: 'center', minWidth: 68 }}>
                  C{c + 1}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.data.slice(0, 100).map((row, rIdx) => (
              <tr key={rIdx}>
                <th style={{ textAlign: 'center' }}>R{rIdx + 1}</th>
                {row.slice(0, 64).map((val, cIdx) => (
                  <td key={cIdx} style={{ padding: 0 }}>
                    <MatrixCellInput
                      value={val}
                      onCommit={(num) =>
                        mutateMatrix((m) => ({
                          ...m,
                          data: m.data.map((rr, ri) =>
                            ri === rIdx ? rr.map((cc, ci) => (ci === cIdx ? num : cc)) : rr,
                          ),
                        }))
                      }
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
