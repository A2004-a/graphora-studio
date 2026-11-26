import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { Worksheet } from '../../types/project';
import {
  applySafeDomainTransform,
  binNumericColumn,
  detectDuplicateRows,
  findAndReplaceInSheet,
  imputeMissingValues,
  removeDuplicateRows,
  type DomainTransformOp,
  type ImputationMethod,
} from '../../core/data/dataEngine';

interface Props {
  sheet: Worksheet;
  onApplySheet: (next: Worksheet, summary: string, method: string) => void;
  onClose: () => void;
}

type TabKind = 'find' | 'duplicates' | 'impute' | 'transform' | 'bin';

export const DataCleaningModal: React.FC<Props> = ({ sheet, onApplySheet, onClose }) => {
  const [tab, setTab] = useState<TabKind>('find');

  // Find & Replace state
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [findColId, setFindColId] = useState<string>('ALL');
  const [matchCase, setMatchCase] = useState(false);
  const [exactCell, setExactCell] = useState(false);

  // Duplicates state
  const [dupKeyCols, setDupKeyCols] = useState<string[]>([]);

  // Impute state
  const [imputeCols, setImputeCols] = useState<string[]>(() => sheet.columns.slice(1).map((c) => c.id));
  const [imputeMethod, setImputeMethod] = useState<ImputationMethod>('linear');
  const [constantVal, setConstantVal] = useState(0);

  // Domain Transform state
  const [txColId, setTxColId] = useState<string>(sheet.columns[1]?.id ?? sheet.columns[0]?.id ?? '');
  const [txOp, setTxOp] = useState<DomainTransformOp>('log10');
  const [txName, setTxName] = useState('');

  // Binning state
  const [binColId, setBinColId] = useState<string>(sheet.columns[1]?.id ?? sheet.columns[0]?.id ?? '');
  const [binCount, setBinCount] = useState(5);
  const [binMode, setBinMode] = useState<'equal_width' | 'quantile'>('equal_width');

  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const dupPreview = useMemo(
    () => detectDuplicateRows(sheet, dupKeyCols.length ? dupKeyCols : undefined),
    [sheet, dupKeyCols],
  );

  const toggleId = (list: string[], id: string, setter: (v: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window wide">
        <div className="modal-header">
          <h3 className="modal-title">Data Cleaning & Engineering ({sheet.name})</h3>
          <button className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
            {(
              [
                ['find', 'Find & Replace'],
                ['duplicates', 'Duplicates'],
                ['impute', 'Missing Imputation'],
                ['transform', 'Safe Math & Scaling'],
                ['bin', 'Binning'],
              ] as [TabKind, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                className={`btn ${tab === id ? 'btn-primary' : ''}`}
                onClick={() => {
                  setTab(id);
                  setStatusMsg(null);
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {statusMsg && <div className="alert alert-info" style={{ marginBottom: 12 }}>{statusMsg}</div>}

          {tab === 'find' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label className="prop-label">Find Text / Number</label>
                <input
                  className="input mono"
                  value={findText}
                  onChange={(e) => setFindText(e.target.value)}
                  placeholder="e.g. NaN or -999"
                />
              </div>
              <div>
                <label className="prop-label">Replace With (leave empty to clear)</label>
                <input
                  className="input mono"
                  value={replaceText}
                  onChange={(e) => setReplaceText(e.target.value)}
                  placeholder="Replacement value"
                />
              </div>
              <div>
                <label className="prop-label">Target Column</label>
                <select className="select" value={findColId} onChange={(e) => setFindColId(e.target.value)}>
                  <option value="ALL">All Columns</option>
                  {sheet.columns.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', gap: 16, alignItems: 'center', paddingTop: 18 }}>
                <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12 }}>
                  <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} />
                  Match case
                </label>
                <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12 }}>
                  <input type="checkbox" checked={exactCell} onChange={(e) => setExactCell(e.target.checked)} />
                  Exact cell only
                </label>
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <button
                  className="btn btn-primary"
                  disabled={!findText}
                  onClick={() => {
                    const res = findAndReplaceInSheet(sheet, findText, replaceText, {
                      colId: findColId === 'ALL' ? undefined : findColId,
                      matchCase,
                      exactCell,
                    });
                    if (res.count === 0) {
                      setStatusMsg(`No occurrences of "${findText}" matched.`);
                      return;
                    }
                    onApplySheet(res.sheet, `Replaced ${res.count} cell(s) matching "${findText}"`, 'Find & Replace');
                    setStatusMsg(`Replaced ${res.count} cell(s).`);
                  }}
                >
                  Replace All
                </button>
              </div>
            </div>
          )}

          {tab === 'duplicates' && (
            <div>
              <label className="prop-label">Key Columns (leave unchecked to match full row)</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                {sheet.columns.map((c) => (
                  <label key={c.id} className="badge" style={{ cursor: 'pointer', display: 'inline-flex', gap: 4 }}>
                    <input
                      type="checkbox"
                      checked={dupKeyCols.includes(c.id)}
                      onChange={() => toggleId(dupKeyCols, c.id, setDupKeyCols)}
                    />
                    {c.name}
                  </label>
                ))}
              </div>
              <div className="mono" style={{ fontSize: 12, marginBottom: 12 }}>
                Detected <strong>{dupPreview.duplicateIndices.length}</strong> duplicate rows out of {sheet.rowCount}.
              </div>
              <button
                className="btn btn-primary"
                disabled={dupPreview.duplicateIndices.length === 0}
                onClick={() => {
                  const res = removeDuplicateRows(sheet, dupKeyCols.length ? dupKeyCols : undefined);
                  onApplySheet(res.sheet, `Removed ${res.removedCount} duplicate rows`, 'Duplicate Row Removal');
                  setStatusMsg(`Removed ${res.removedCount} duplicate rows.`);
                }}
              >
                Remove Duplicate Rows ({dupPreview.duplicateIndices.length})
              </button>
            </div>
          )}

          {tab === 'impute' && (
            <div>
              <label className="prop-label">Columns to Impute</label>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
                {sheet.columns.map((c) => (
                  <label key={c.id} className="badge" style={{ cursor: 'pointer', display: 'inline-flex', gap: 4 }}>
                    <input
                      type="checkbox"
                      checked={imputeCols.includes(c.id)}
                      onChange={() => toggleId(imputeCols, c.id, setImputeCols)}
                    />
                    {c.name}
                  </label>
                ))}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 12 }}>
                <div>
                  <label className="prop-label">Imputation Method</label>
                  <select className="select" value={imputeMethod} onChange={(e) => setImputeMethod(e.target.value as ImputationMethod)}>
                    <option value="linear">Linear Interpolation</option>
                    <option value="mean">Column Mean</option>
                    <option value="median">Column Median</option>
                    <option value="ffill">Forward Fill (Carry Previous)</option>
                    <option value="bfill">Backward Fill (Use Next)</option>
                    <option value="constant">Constant Value</option>
                  </select>
                </div>
                {imputeMethod === 'constant' && (
                  <div>
                    <label className="prop-label">Constant Fill Value</label>
                    <input
                      className="input mono"
                      type="number"
                      value={constantVal}
                      onChange={(e) => setConstantVal(Number(e.target.value) || 0)}
                    />
                  </div>
                )}
              </div>
              <button
                className="btn btn-primary"
                disabled={imputeCols.length === 0}
                onClick={() => {
                  const res = imputeMissingValues(sheet, imputeCols, imputeMethod, constantVal);
                  onApplySheet(
                    res.sheet,
                    `Imputed ${res.filledCount} missing entries (${imputeMethod})`,
                    `Missing Value Imputation (${imputeMethod})`,
                  );
                  setStatusMsg(`Imputed ${res.filledCount} missing entries.`);
                }}
              >
                Apply Imputation
              </button>
            </div>
          )}

          {tab === 'transform' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
              <div>
                <label className="prop-label">Source Column</label>
                <select className="select" value={txColId} onChange={(e) => setTxColId(e.target.value)}>
                  {sheet.columns.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="prop-label">Operation (Domain-Guarded)</label>
                <select className="select" value={txOp} onChange={(e) => setTxOp(e.target.value as DomainTransformOp)}>
                  <option value="log10">log10(x) (x &gt; 0)</option>
                  <option value="ln">ln(x) (x &gt; 0)</option>
                  <option value="exp">exp(x)</option>
                  <option value="sqrt">sqrt(x) (x ≥ 0)</option>
                  <option value="reciprocal">1 / x (x ≠ 0)</option>
                  <option value="zscore">Z-Score Standardize</option>
                  <option value="minmax">Min-Max Scale [0, 1]</option>
                </select>
              </div>
              <div>
                <label className="prop-label">Output Column Name (optional)</label>
                <input
                  className="input"
                  value={txName}
                  onChange={(e) => setTxName(e.target.value)}
                  placeholder="Auto name"
                />
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    const res = applySafeDomainTransform(sheet, txColId, txOp, txName);
                    onApplySheet(
                      res.sheet,
                      `Derived '${txName || txOp}'${res.warning ? ` (${res.warning})` : ''}`,
                      `Domain Transform (${txOp})`,
                    );
                    setStatusMsg(res.warning ?? `Added transformed column using ${txOp}.`);
                  }}
                >
                  Create Derived Column
                </button>
              </div>
            </div>
          )}

          {tab === 'bin' && (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
              <div>
                <label className="prop-label">Numeric Column</label>
                <select className="select" value={binColId} onChange={(e) => setBinColId(e.target.value)}>
                  {sheet.columns.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="prop-label">Number of Bins</label>
                <input
                  className="input mono"
                  type="number"
                  min={2}
                  max={50}
                  value={binCount}
                  onChange={(e) => setBinCount(Math.max(2, Math.min(50, Number(e.target.value) || 5)))}
                />
              </div>
              <div>
                <label className="prop-label">Strategy</label>
                <select className="select" value={binMode} onChange={(e) => setBinMode(e.target.value as 'equal_width' | 'quantile')}>
                  <option value="equal_width">Equal Width</option>
                  <option value="quantile">Equal-Frequency Quantiles</option>
                </select>
              </div>
              <div style={{ gridColumn: '1 / -1' }}>
                <button
                  className="btn btn-primary"
                  onClick={() => {
                    const next = binNumericColumn(sheet, binColId, binCount, binMode);
                    onApplySheet(next, `Created ${binCount}-bin (${binMode}) categorical column`, 'Data Binning');
                    setStatusMsg(`Added ${binCount}-bin column.`);
                  }}
                >
                  Create Binned Category Column
                </button>
              </div>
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
