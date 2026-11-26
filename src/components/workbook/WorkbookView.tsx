import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownAZ,
  ArrowUpZA,
  Calculator,
  Copy,
  EyeOff,
  Filter,
  Plus,
  Scissors,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  CellValue,
  ColumnRole,
  WorkbookDocument,
  Worksheet,
} from '../../types/project';
import {
  applyColumnFormula,
  colIndexToLetter,
  recalculateWorksheet,
} from '../../core/formula/formulaEngine';
import {
  computeQuickSummary,
  fillSeriesValues,
  sortWorksheetRows,
} from '../../core/data/dataEngine';
import { useAppStore } from '../../store/useAppStore';
import {
  computeOutlierIndices,
  deleteWorksheetColumn,
  deleteWorksheetRows,
  insertWorksheetRow,
  moveWorksheetColumn,
  renameWorksheetColumn,
} from '../../core/data/dataEngine';
import { DataCleaningModal } from './DataCleaningModal';

const ROLES: ColumnRole[] = [
  'X',
  'Y',
  'Z',
  'X Error',
  'Y Error',
  'Label',
  'Category',
  'Time',
  'Date',
  'Weight',
  'Frequency',
  'Mask',
  'Ignore',
];

const ROLE_COLORS: Record<ColumnRole, string> = {
  X: '#1d4ed8',
  Y: '#059669',
  Z: '#7c3aed',
  'X Error': '#d97706',
  'Y Error': '#dc2626',
  Label: '#475569',
  Category: '#0891b2',
  Time: '#2563eb',
  Date: '#2563eb',
  Weight: '#9333ea',
  Frequency: '#0284c7',
  Mask: '#be123c',
  Ignore: '#64748b',
};

interface Props {
  workbook: WorkbookDocument;
  onQuickPlot?: (sheetId: string, colIds: string[]) => void;
  onOpenTransform?: (sheetId: string, colId: string) => void;
}

export const WorkbookView: React.FC<Props> = ({
  workbook,
  onQuickPlot,
  onOpenTransform,
}) => {
  const { updateProject, setSelectedObject, selectedObject, appendHistory, logConsole } = useAppStore();
  const [cleanModalOpen, setCleanModalOpen] = useState(false);
  const [showOutliers, setShowOutliers] = useState(false);
  const sheet =
    workbook.sheets.find((s) => s.id === workbook.activeSheetId) ?? workbook.sheets[0];

  const [selStart, setSelStart] = useState<{ row: number; col: number }>({ row: 0, col: 0 });
  const [selEnd, setSelEnd] = useState<{ row: number; col: number }>({ row: 0, col: 0 });
  const [editingCell, setEditingCell] = useState<{ row: number; col: number } | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [formulaBarText, setFormulaBarText] = useState('');
  const [colFormulaExpr, setColFormulaExpr] = useState('');
  const [filterText, setFilterText] = useState('');
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportH, setViewportH] = useState(460);
  const [clipboardBuffer, setClipboardBuffer] = useState<CellValue[][]>([]);
  const gridBodyRef = useRef<HTMLDivElement>(null);

  const visibleRows = useMemo(() => {
    if (!sheet) return [];
    if (!filterText.trim()) {
      return Array.from({ length: sheet.rowCount }, (_, i) => i);
    }
    const q = filterText.trim().toLowerCase();
    const matched: number[] = [];
    for (let r = 0; r < sheet.rowCount; r += 1) {
      const hit = sheet.columns.some((c) => String(c.values[r] ?? '').toLowerCase().includes(q));
      if (hit) matched.push(r);
    }
    return matched;
  }, [sheet, filterText]);

  useEffect(() => {
    const el = gridBodyRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setViewportH(el.clientHeight || 460));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const rowH = sheet?.defaultRowHeight || 26;
  const startVisIdx = Math.max(0, Math.floor(scrollTop / rowH) - 4);
  const visibleCount = Math.ceil(viewportH / rowH) + 10;
  const endVisIdx = Math.min(visibleRows.length, startVisIdx + visibleCount);

  const mutateSheet = useCallback(
    (fn: (s: Worksheet) => Worksheet) => {
      if (!sheet) return;
      updateProject((prev) => ({
        ...prev,
        workbooks: prev.workbooks.map((wb) =>
          wb.id !== workbook.id
            ? wb
            : {
                ...wb,
                updatedAt: new Date().toISOString(),
                sheets: wb.sheets.map((s) => (s.id === sheet.id ? recalculateWorksheet(fn(s)) : s)),
              },
        ),
      }));
    },
    [sheet, updateProject, workbook.id],
  );

  // Sync formula bar with selected cell
  useEffect(() => {
    if (!sheet) return;
    const col = sheet.columns[selStart.col];
    if (!col) return;
    const f = col.formulas?.[selStart.row];
    const v = col.values[selStart.row];
    setFormulaBarText(f ?? (v === null || v === undefined ? '' : String(v)));
  }, [sheet, selStart]);

  const commitCellValue = useCallback(
    (rowIdx: number, colIdx: number, rawText: string) => {
      mutateSheet((s) => {
        const nextCols = s.columns.map((c, ci) => {
          if (ci !== colIdx) return c;
          const nextVals = [...c.values];
          const nextFormulas = { ...(c.formulas ?? {}) };
          const trimmed = rawText.trim();
          if (trimmed.startsWith('=')) {
            nextFormulas[rowIdx] = trimmed;
          } else {
            delete nextFormulas[rowIdx];
            if (trimmed === '') {
              nextVals[rowIdx] = null;
            } else if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(trimmed)) {
              nextVals[rowIdx] = Number(trimmed);
            } else if (trimmed.toLowerCase() === 'true' || trimmed.toLowerCase() === 'false') {
              nextVals[rowIdx] = trimmed.toLowerCase() === 'true';
            } else {
              nextVals[rowIdx] = rawText;
            }
          }
          return {
            ...c,
            values: nextVals,
            formulas: Object.keys(nextFormulas).length ? nextFormulas : undefined,
          };
        });
        return { ...s, columns: nextCols };
      });
    },
    [mutateSheet],
  );

  const selectionBounds = useMemo(() => {
    return {
      r0: Math.min(selStart.row, selEnd.row),
      r1: Math.max(selStart.row, selEnd.row),
      c0: Math.min(selStart.col, selEnd.col),
      c1: Math.max(selStart.col, selEnd.col),
    };
  }, [selStart, selEnd]);

  const selectionSummary = useMemo(() => {
    if (!sheet) return null;
    const vals: CellValue[] = [];
    for (let c = selectionBounds.c0; c <= selectionBounds.c1; c += 1) {
      const col = sheet.columns[c];
      if (!col) continue;
      for (let r = selectionBounds.r0; r <= selectionBounds.r1; r += 1) {
        vals.push(col.values[r] ?? null);
      }
    }
    return computeQuickSummary(vals);
  }, [sheet, selectionBounds]);

  const outlierMap = useMemo(() => {
    const map = new Map<string, Set<number>>();
    if (!sheet || !showOutliers) return map;
    for (const c of sheet.columns) {
      map.set(c.id, computeOutlierIndices(c.values, c.maskedRows));
    }
    return map;
  }, [sheet, showOutliers]);

  const handleCopy = useCallback(() => {
    if (!sheet) return;
    const matrix: CellValue[][] = [];
    const tsvLines: string[] = [];
    for (let r = selectionBounds.r0; r <= selectionBounds.r1; r += 1) {
      const rowArr: CellValue[] = [];
      for (let c = selectionBounds.c0; c <= selectionBounds.c1; c += 1) {
        rowArr.push(sheet.columns[c]?.values[r] ?? null);
      }
      matrix.push(rowArr);
      tsvLines.push(rowArr.map((v) => (v === null ? '' : String(v))).join('\t'));
    }
    setClipboardBuffer(matrix);
    navigator.clipboard?.writeText(tsvLines.join('\n')).catch(() => {});
  }, [selectionBounds, sheet]);

  const handleCut = useCallback(() => {
    handleCopy();
    mutateSheet((s) => ({
      ...s,
      columns: s.columns.map((c, ci) => {
        if (ci < selectionBounds.c0 || ci > selectionBounds.c1) return c;
        const nextVals = [...c.values];
        const nextFormulas = { ...(c.formulas ?? {}) };
        for (let r = selectionBounds.r0; r <= selectionBounds.r1; r += 1) {
          nextVals[r] = null;
          delete nextFormulas[r];
        }
        return { ...c, values: nextVals, formulas: nextFormulas };
      }),
    }));
  }, [handleCopy, mutateSheet, selectionBounds]);

  const applyPastedMatrix = useCallback(
    (rows: CellValue[][]) => {
      if (!sheet || !rows.length) return;
      mutateSheet((s) => {
        const neededRows = Math.max(s.rowCount, selStart.row + rows.length);
        const nextCols = [...s.columns];
        while (nextCols.length < selStart.col + rows[0].length) {
          nextCols.push({
            id: `col-${crypto.randomUUID().slice(0, 8)}`,
            name: `Col_${nextCols.length + 1}`,
            description: '',
            units: '',
            role: 'Y',
            dataType: 'float',
            width: 115,
            values: Array(neededRows).fill(null),
          });
        }
        const updated = nextCols.map((col, ci) => {
          const vals = [...col.values];
          const nextFormulas = { ...(col.formulas ?? {}) };
          while (vals.length < neededRows) vals.push(null);
          const relC = ci - selStart.col;
          if (relC >= 0 && relC < rows[0].length) {
            for (let rr = 0; rr < rows.length; rr += 1) {
              const raw = rows[rr][relC];
              vals[selStart.row + rr] = raw ?? null;
              delete nextFormulas[selStart.row + rr];
            }
          }
          return {
            ...col,
            values: vals,
            formulas: Object.keys(nextFormulas).length ? nextFormulas : undefined,
          };
        });
        return { ...s, rowCount: neededRows, columns: updated };
      });
    },
    [mutateSheet, selStart, sheet],
  );

  const handlePaste = useCallback(async () => {
    try {
      const txt = await navigator.clipboard?.readText();
      if (txt) {
        const parsed = txt
          .replace(/\r/g, '')
          .split('\n')
          .filter((ln, idx, arr) => !(idx === arr.length - 1 && ln === ''))
          .map((ln) =>
            ln.split('\t').map((cell) => {
              const t = cell.trim();
              if (t === '') return null;
              const num = Number(t);
              return Number.isFinite(num) ? num : cell;
            }),
          );
        if (parsed.length) {
          applyPastedMatrix(parsed);
          return;
        }
      }
    } catch {
      // Fallback to in-app buffer
    }
    if (clipboardBuffer.length) applyPastedMatrix(clipboardBuffer);
  }, [applyPastedMatrix, clipboardBuffer]);

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!sheet) return;
    if (editingCell) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      handleCopy();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x') {
      e.preventDefault();
      handleCut();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
      e.preventDefault();
      handlePaste();
      return;
    }

    let nextR = selStart.row;
    let nextC = selStart.col;
    if (e.key === 'ArrowDown') nextR = Math.min(sheet.rowCount - 1, nextR + 1);
    else if (e.key === 'ArrowUp') nextR = Math.max(0, nextR - 1);
    else if (e.key === 'ArrowRight' || e.key === 'Tab') nextC = Math.min(sheet.columns.length - 1, nextC + 1);
    else if (e.key === 'ArrowLeft') nextC = Math.max(0, nextC - 1);
    else if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      const col = sheet.columns[selStart.col];
      const f = col?.formulas?.[selStart.row];
      const v = col?.values[selStart.row];
      setEditDraft(f ?? (v === null || v === undefined ? '' : String(v)));
      setEditingCell(selStart);
      return;
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      mutateSheet((s) => ({
        ...s,
        columns: s.columns.map((c, ci) => {
          if (ci < selectionBounds.c0 || ci > selectionBounds.c1) return c;
          const nextVals = [...c.values];
          const nextFormulas = { ...(c.formulas ?? {}) };
          for (let r = selectionBounds.r0; r <= selectionBounds.r1; r += 1) {
            nextVals[r] = null;
            delete nextFormulas[r];
          }
          return {
            ...c,
            values: nextVals,
            formulas: Object.keys(nextFormulas).length ? nextFormulas : undefined,
          };
        }),
      }));
      return;
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      setEditDraft(e.key);
      setEditingCell(selStart);
      return;
    } else {
      return;
    }

    e.preventDefault();
    setSelStart({ row: nextR, col: nextC });
    if (!e.shiftKey) setSelEnd({ row: nextR, col: nextC });
  };

  if (!sheet) return <div style={{ padding: 20 }}>No worksheets in workbook.</div>;

  const activeCol = sheet.columns[selStart.col];
  const activeColIds = sheet.columns
    .slice(selectionBounds.c0, selectionBounds.c1 + 1)
    .map((c) => c.id);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Workbook Mini-Toolbar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '5px 10px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-panel)',
          flexWrap: 'wrap',
        }}
      >
        <button
          className="btn"
          onClick={() =>
            mutateSheet((s) => ({
              ...s,
              rowCount: s.rowCount + 10,
              columns: s.columns.map((c) => ({
                ...c,
                values: [...c.values, ...Array(10).fill(null)],
              })),
            }))
          }
        >
          <Plus size={13} /> +10 Rows
        </button>
        <button
          className="btn"
          onClick={() =>
            mutateSheet((s) => ({
              ...s,
              columns: [
                ...s.columns,
                {
                  id: `col-${crypto.randomUUID().slice(0, 8)}`,
                  name: `Y${s.columns.length}`,
                  description: '',
                  units: '',
                  role: 'Y',
                  dataType: 'float',
                  width: 120,
                  values: Array(s.rowCount).fill(null),
                },
              ],
            }))
          }
        >
          <Plus size={13} /> + Column
        </button>
        <button className="btn" onClick={handleCopy} title="Copy selection (Ctrl+C)">
          <Copy size={13} /> Copy
        </button>
        <button className="btn" onClick={handleCut} title="Cut selection (Ctrl+X)">
          <Scissors size={13} /> Cut
        </button>
        <button
          className="btn"
          onClick={() => {
            if (!activeCol) return;
            const vals = fillSeriesValues(0, 1, sheet.rowCount);
            mutateSheet((s) => ({
              ...s,
              columns: s.columns.map((c, idx) =>
                idx === selStart.col ? { ...c, values: vals, formulas: undefined } : c,
              ),
            }));
            logConsole('info', `Filled column '${activeCol.name}' with 0..${sheet.rowCount - 1}.`);
          }}
        >
          Fill Row #
        </button>
        <button
          className="btn"
          onClick={() =>
            activeCol && mutateSheet((s) => sortWorksheetRows(s, { columnId: activeCol.id, direction: 'asc' }))
          }
          title="Sort active column ascending"
        >
          <ArrowDownAZ size={13} /> Sort Asc
        </button>
        <button
          className="btn"
          onClick={() =>
            activeCol && mutateSheet((s) => sortWorksheetRows(s, { columnId: activeCol.id, direction: 'desc' }))
          }
          title="Sort active column descending"
        >
          <ArrowUpZA size={13} /> Sort Desc
        </button>
        <button
          className="btn"
          onClick={() => {
            if (!activeCol) return;
            mutateSheet((s) => ({
              ...s,
              columns: s.columns.map((c, ci) => {
                if (ci !== selStart.col) return c;
                const existing = new Set(c.maskedRows ?? []);
                for (let r = selectionBounds.r0; r <= selectionBounds.r1; r += 1) {
                  if (existing.has(r)) existing.delete(r);
                  else existing.add(r);
                }
                return { ...c, maskedRows: Array.from(existing) };
              }),
            }));
          }}
          title="Toggle mask on selected rows (excluded from plots & fits without deleting)"
        >
          <EyeOff size={13} /> Mask Rows
        </button>

        <button
          className="btn"
          onClick={() => mutateSheet((s) => insertWorksheetRow(s, (selStart?.row ?? s.rowCount - 1) + 1))}
          title="Insert blank row after selection"
        >
          + Row
        </button>
        <button
          className="btn"
          onClick={() => {
            if (!selectionBounds) return;
            const rows: number[] = [];
            for (let r = selectionBounds.r0; r <= selectionBounds.r1; r += 1) rows.push(r);
            mutateSheet((s) => deleteWorksheetRows(s, rows));
          }}
          title="Delete selected row(s)"
        >
          - Row
        </button>
        <button
          className="btn"
          onClick={() => setCleanModalOpen(true)}
          title="Find & Replace, Duplicate removal, Imputation, Safe Math & Binning"
        >
          Clean & Math
        </button>
        <button
          className={`btn ${showOutliers ? 'btn-primary' : ''}`}
          onClick={() => setShowOutliers((v) => !v)}
          title="Highlight statistical outliers (IQR 1.5x / |Z| > 3)"
        >
          Outliers
        </button>
        {onOpenTransform && activeCol && (
          <button className="btn" onClick={() => onOpenTransform(sheet.id, activeCol.id)}>
            <Sparkles size={13} /> Transform Column
          </button>
        )}
        {onQuickPlot && (
          <button
            className="btn btn-primary"
            onClick={() => onQuickPlot(sheet.id, activeColIds)}
          >
            Plot Selected
          </button>
        )}
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
          <Filter size={13} color="var(--text-muted)" />
          <input
            className="input"
            style={{ width: 150, height: 26 }}
            placeholder="Filter rows..."
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
          />
        </div>
      </div>

      {/* Formula Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '5px 10px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-surface)',
        }}
      >
        <span
          className="mono badge"
          style={{ minWidth: 52, justifyContent: 'center' }}
          title="Active cell coordinate"
        >
          {colIndexToLetter(selStart.col)}
          {selStart.row + 1}
        </span>
        <span className="mono" style={{ color: 'var(--text-muted)', fontWeight: 700 }}>
          fx
        </span>
        <input
          aria-label="Formula bar"
          className="input mono"
          style={{ flex: 1, height: 26 }}
          value={formulaBarText}
          onChange={(e) => setFormulaBarText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commitCellValue(selStart.row, selStart.col, formulaBarText);
            }
          }}
          placeholder="Enter numeric value, text, or formula e.g. =A1*2 + SIN(B1)"
        />
        <button
          className="btn"
          style={{ height: 26 }}
          onClick={() => commitCellValue(selStart.row, selStart.col, formulaBarText)}
        >
          Apply Cell
        </button>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4, borderLeft: '1px solid var(--border-subtle)', paddingLeft: 8 }}>
          <Calculator size={13} color="var(--text-secondary)" />
          <input
            aria-label="Column formula"
            className="input mono"
            style={{ width: 185, height: 26 }}
            value={colFormulaExpr}
            onChange={(e) => setColFormulaExpr(e.target.value)}
            placeholder="Col formula e.g. =A*2+1"
          />
          <button
            className="btn"
            style={{ height: 26 }}
            onClick={() => {
              if (!colFormulaExpr.trim()) return;
              mutateSheet((s) => applyColumnFormula(s, selStart.col, colFormulaExpr));
              logConsole('success', `Applied column formula '${colFormulaExpr}' to ${activeCol?.name}.`);
            }}
          >
            Set Col
          </button>
        </div>
      </div>

      {/* Virtualized Spreadsheet Grid */}
      <div
        ref={gridBodyRef}
        tabIndex={0}
        onKeyDown={handleGridKeyDown}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        style={{
          flex: 1,
          overflow: 'auto',
          position: 'relative',
          outline: 'none',
          background: 'var(--bg-surface)',
        }}
      >
        <div style={{ minWidth: 'max-content' }}>
          {/* Sticky Header Block */}
          <div
            style={{
              position: 'sticky',
              top: 0,
              zIndex: 10,
              background: 'var(--bg-grid-header)',
              borderBottom: '1px solid var(--border-strong)',
            }}
          >
            {/* Row 1: Column letters + Names + Role pills */}
            <div style={{ display: 'flex' }}>
              <div
                style={{
                  width: 52,
                  flexShrink: 0,
                  borderRight: '1px solid var(--border-strong)',
                  padding: '6px 4px',
                  fontSize: 11,
                  fontWeight: 700,
                  color: 'var(--text-muted)',
                  textAlign: 'center',
                }}
              >
                #
              </div>
              {sheet.columns.map((col, cIdx) => {
                const isSelectedCol =
                  selectedObject?.kind === 'column' && selectedObject.columnId === col.id;
                return (
                  <div
                    key={col.id}
                    onClick={() => {
                      setSelStart({ row: 0, col: cIdx });
                      setSelEnd({ row: sheet.rowCount - 1, col: cIdx });
                      setSelectedObject({
                        kind: 'column',
                        workbookId: workbook.id,
                        sheetId: sheet.id,
                        columnId: col.id,
                      });
                    }}
                    style={{
                      width: col.width,
                      flexShrink: 0,
                      borderRight: '1px solid var(--border-subtle)',
                      padding: '4px 6px',
                      cursor: 'pointer',
                      background: isSelectedCol ? 'var(--bg-selected)' : 'transparent',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                      <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                        {colIndexToLetter(cIdx)}
                      </span>
                      <select
                        aria-label={`Role for ${col.name}`}
                        value={col.role}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) => {
                          const nextRole = e.target.value as ColumnRole;
                          mutateSheet((s) => ({
                            ...s,
                            columns: s.columns.map((cc) =>
                              cc.id === col.id ? { ...cc, role: nextRole } : cc,
                            ),
                          }));
                        }}
                        style={{
                          fontSize: 10,
                          fontWeight: 700,
                          border: 'none',
                          borderRadius: 3,
                          padding: '1px 4px',
                          background: ROLE_COLORS[col.role],
                          color: '#ffffff',
                          cursor: 'pointer',
                        }}
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r} style={{ color: '#0f172a', background: '#fff' }}>
                            {r}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                      <span
                        className="mono"
                        style={{
                          fontWeight: 600,
                          fontSize: 12,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          marginTop: 2,
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          const next = window.prompt('Rename column:', col.name);
                          if (next !== null) mutateSheet((s) => renameWorksheetColumn(s, col.id, next));
                        }}
                        title="Double-click to rename column"
                      >
                        {col.name}
                      </span>
                      {isSelectedCol && (
                        <div style={{ display: 'inline-flex', gap: 2 }} onClick={(e) => e.stopPropagation()}>
                          <button
                            className="icon-btn"
                            style={{ width: 16, height: 16, fontSize: 10 }}
                            title="Move column left"
                            onClick={() => mutateSheet((s) => moveWorksheetColumn(s, col.id, -1))}
                          >
                            &lt;
                          </button>
                          <button
                            className="icon-btn"
                            style={{ width: 16, height: 16, fontSize: 10 }}
                            title="Move column right"
                            onClick={() => mutateSheet((s) => moveWorksheetColumn(s, col.id, 1))}
                          >
                            &gt;
                          </button>
                          {sheet.columns.length > 1 && (
                            <button
                              className="icon-btn"
                              style={{ width: 16, height: 16, fontSize: 10 }}
                              title="Delete column"
                              onClick={() => mutateSheet((s) => deleteWorksheetColumn(s, col.id))}
                            >
                              ×
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                      {col.units ? `[${col.units}]` : col.dataType}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Virtual Spacer & Visible Rows */}
          <div style={{ height: visibleRows.length * rowH, position: 'relative' }}>
            <div style={{ position: 'absolute', top: startVisIdx * rowH, left: 0, right: 0 }}>
              {visibleRows.slice(startVisIdx, endVisIdx).map((rowIdx) => (
                <div
                  key={rowIdx}
                  style={{
                    display: 'flex',
                    height: rowH,
                    borderBottom: '1px solid var(--border-subtle)',
                  }}
                >
                  <div
                    style={{
                      width: 52,
                      flexShrink: 0,
                      borderRight: '1px solid var(--border-strong)',
                      background: 'var(--bg-grid-header)',
                      color: 'var(--text-muted)',
                      fontSize: 11,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                    className="mono"
                  >
                    {rowIdx + 1}
                  </div>
                  {sheet.columns.map((col, cIdx) => {
                    const inSel =
                      rowIdx >= selectionBounds.r0 &&
                      rowIdx <= selectionBounds.r1 &&
                      cIdx >= selectionBounds.c0 &&
                      cIdx <= selectionBounds.c1;
                    const isPrimary = selStart.row === rowIdx && selStart.col === cIdx;
                    const isEditing =
                      editingCell?.row === rowIdx && editingCell?.col === cIdx;
                    const isMasked = col.maskedRows?.includes(rowIdx) ?? false;
                    const rawVal = col.values[rowIdx];
                    const hasFormula = Boolean(col.formulas?.[rowIdx]);
                    const isError = typeof rawVal === 'string' && rawVal.startsWith('#');

                    const isOutlier = showOutliers && (outlierMap.get(col.id)?.has(rowIdx) ?? false);
                    return (
                      <div
                        key={`${col.id}-${rowIdx}`}
                        title={isOutlier ? 'Flagged potential statistical outlier (1.5x IQR / |Z|>3)' : undefined}
                        onMouseDown={(e) => {
                          if (e.shiftKey) {
                            setSelEnd({ row: rowIdx, col: cIdx });
                          } else {
                            setSelStart({ row: rowIdx, col: cIdx });
                            setSelEnd({ row: rowIdx, col: cIdx });
                          }
                          setSelectedObject({
                            kind: 'column',
                            workbookId: workbook.id,
                            sheetId: sheet.id,
                            columnId: col.id,
                          });
                        }}
                        onDoubleClick={() => {
                          const f = col.formulas?.[rowIdx];
                          setEditDraft(f ?? (rawVal === null || rawVal === undefined ? '' : String(rawVal)));
                          setEditingCell({ row: rowIdx, col: cIdx });
                        }}
                        style={{
                          width: col.width,
                          flexShrink: 0,
                          borderRight: '1px solid var(--border-subtle)',
                          padding: '0 6px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: typeof rawVal === 'number' ? 'flex-end' : 'flex-start',
                          background: isPrimary
                            ? 'var(--bg-selected)'
                            : inSel
                              ? 'var(--accent-soft)'
                              : isOutlier
                                ? 'rgba(245, 158, 11, 0.16)'
                                : 'transparent',
                          outline: isPrimary ? '2px solid var(--accent)' : 'none',
                          outlineOffset: -2,
                          color: isError
                            ? 'var(--danger)'
                            : isMasked
                              ? 'var(--text-muted)'
                              : 'var(--text-primary)',
                          textDecoration: isMasked ? 'line-through' : 'none',
                          fontStyle: hasFormula ? 'italic' : 'normal',
                          overflow: 'hidden',
                          whiteSpace: 'nowrap',
                        }}
                        className="mono"
                      >
                        {isEditing ? (
                          <input
                            autoFocus
                            value={editDraft}
                            onChange={(e) => setEditDraft(e.target.value)}
                            onBlur={() => {
                              commitCellValue(rowIdx, cIdx, editDraft);
                              setEditingCell(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                commitCellValue(rowIdx, cIdx, editDraft);
                                setEditingCell(null);
                                const nextRow = Math.min(sheet.rowCount - 1, rowIdx + 1);
                                setSelStart({ row: nextRow, col: cIdx });
                                setSelEnd({ row: nextRow, col: cIdx });
                                gridBodyRef.current?.focus();
                              } else if (e.key === 'Tab') {
                                e.preventDefault();
                                commitCellValue(rowIdx, cIdx, editDraft);
                                setEditingCell(null);
                                const nextCol = e.shiftKey
                                  ? Math.max(0, cIdx - 1)
                                  : Math.min(sheet.columns.length - 1, cIdx + 1);
                                setSelStart({ row: rowIdx, col: nextCol });
                                setSelEnd({ row: rowIdx, col: nextCol });
                                gridBodyRef.current?.focus();
                              } else if (e.key === 'Escape') {
                                setEditingCell(null);
                              }
                            }}
                            style={{
                              width: '100%',
                              height: '100%',
                              border: 'none',
                              outline: 'none',
                              background: 'var(--bg-surface)',
                              fontFamily: 'var(--font-mono)',
                            }}
                          />
                        ) : rawVal === null || rawVal === undefined ? (
                          ''
                        ) : typeof rawVal === 'number' ? (
                          Number.isInteger(rawVal) ? String(rawVal) : Number(rawVal.toPrecision(7)).toString()
                        ) : (
                          String(rawVal)
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Worksheet Tabs & Quick Data Summary Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '4px 10px',
          borderTop: '1px solid var(--border-subtle)',
          background: 'var(--bg-panel)',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {workbook.sheets.map((sh) => (
            <div key={sh.id} style={{ display: 'inline-flex', alignItems: 'center' }}>
              <button
                className="btn"
                style={{
                  height: 24,
                  padding: '0 8px',
                  fontWeight: sh.id === sheet.id ? 700 : 400,
                  borderColor: sh.id === sheet.id ? 'var(--accent)' : 'var(--border-subtle)',
                  background: sh.id === sheet.id ? 'var(--bg-surface)' : 'transparent',
                }}
                onClick={() =>
                  updateProject((p) => ({
                    ...p,
                    workbooks: p.workbooks.map((w) =>
                      w.id === workbook.id ? { ...w, activeSheetId: sh.id } : w,
                    ),
                  }))
                }
              >
                {sh.name}
              </button>
              {workbook.sheets.length > 1 && (
                <button
                  className="icon-btn"
                  style={{ width: 20, height: 20 }}
                  title={`Delete ${sh.name}`}
                  onClick={() =>
                    updateProject((p) => ({
                      ...p,
                      workbooks: p.workbooks.map((w) => {
                        if (w.id !== workbook.id) return w;
                        const remaining = w.sheets.filter((x) => x.id !== sh.id);
                        return { ...w, sheets: remaining, activeSheetId: remaining[0].id };
                      }),
                    }))
                  }
                >
                  <Trash2 size={11} />
                </button>
              )}
            </div>
          ))}
          <button
            className="btn"
            style={{ height: 24, padding: '0 7px' }}
            onClick={() => {
              const newId = `ws-${crypto.randomUUID().slice(0, 8)}`;
              const newSheet: Worksheet = {
                id: newId,
                name: `Sheet ${workbook.sheets.length + 1}`,
                rowCount: 20,
                defaultRowHeight: 26,
                columns: [
                  {
                    id: `col-${crypto.randomUUID().slice(0, 8)}`,
                    name: 'X',
                    description: '',
                    units: '',
                    role: 'X',
                    dataType: 'float',
                    width: 120,
                    values: Array(20).fill(null),
                  },
                  {
                    id: `col-${crypto.randomUUID().slice(0, 8)}`,
                    name: 'Y',
                    description: '',
                    units: '',
                    role: 'Y',
                    dataType: 'float',
                    width: 120,
                    values: Array(20).fill(null),
                  },
                ],
              };
              updateProject((p) => ({
                ...p,
                workbooks: p.workbooks.map((w) =>
                  w.id === workbook.id
                    ? { ...w, sheets: [...w.sheets, newSheet], activeSheetId: newId }
                    : w,
                ),
              }));
            }}
          >
            <Plus size={12} /> Sheet
          </button>
        </div>

        <div className="mono" style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
          {selectionSummary
            ? `N=${selectionSummary.count} | Mean=${selectionSummary.mean.toPrecision(5)} | SD=${selectionSummary.stdDev.toPrecision(4)} | Min=${selectionSummary.min.toPrecision(5)} | Max=${selectionSummary.max.toPrecision(5)}`
            : `Rows: ${sheet.rowCount} | Cols: ${sheet.columns.length}`}
        </div>
      </div>

      {cleanModalOpen && sheet && (
        <DataCleaningModal
          sheet={sheet}
          onApplySheet={(nextSheet, summary, method) => {
            mutateSheet(() => nextSheet);
            appendHistory({
              operation: 'Data Cleaning',
              inputSummary: `${workbook.name}/${sheet.name}`,
              parameters: {},
              method,
              resultSummary: summary,
              outputTargetId: workbook.id,
            });
            logConsole('success', summary);
          }}
          onClose={() => setCleanModalOpen(false)}
        />
      )}
    </div>
  );
};
