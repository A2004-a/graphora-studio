import React, { useEffect, useState } from 'react';
import { Upload, X } from 'lucide-react';
import type { ColumnDataType, ColumnRole, WorkbookDocument } from '../../types/project';
import { callEngine } from '../../services/engineClient';
import { useAppStore } from '../../store/useAppStore';

interface PreviewColumn {
  index: number;
  name: string;
  units: string;
  dataType: ColumnDataType;
  role: ColumnRole;
  missingCount: number;
  values: (string | number | boolean | null)[];
}

interface ImportResult {
  fileName: string;
  sourceType: string;
  detectedEncoding: string;
  detectedDelimiter: string;
  detectedDecimal: string;
  hasHeader: boolean;
  sheetNames: string[];
  selectedSheet: string | null;
  totalRows: number;
  previewRows: number;
  columns: PreviewColumn[];
  warnings: string[];
}

interface Props {
  onClose: () => void;
}

const ROLES: ColumnRole[] = [
  'X', 'Y', 'Z', 'X Error', 'Y Error', 'Label', 'Category', 'Time', 'Date', 'Weight', 'Frequency', 'Mask', 'Ignore',
];

export const ImportWizardModal: React.FC<Props> = ({ onClose }) => {
  const { addWorkbook, appendHistory, logConsole, preferences } = useAppStore();
  const [fileName, setFileName] = useState('clipboard_data.csv');
  const [rawText, setRawText] = useState<string | null>(null);
  const [rawBase64, setRawBase64] = useState<string | null>(null);
  const [delimiter, setDelimiter] = useState<string>(preferences.importDefaultDelimiter);
  const [decimalSep, setDecimalSep] = useState<string>(preferences.importDefaultDecimal);
  const [hasHeader, setHasHeader] = useState<'auto' | 'true' | 'false'>('auto');
  const [skipRows, setSkipRows] = useState(0);
  const [sheetName, setSheetName] = useState<string>('');
  const [overrides, setOverrides] = useState<Record<number, { name?: string; role?: ColumnRole; units?: string }>>({});
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [batchFiles, setBatchFiles] = useState<{ fileName: string; base64: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runPreview = async (previewOnly: boolean): Promise<ImportResult | null> => {
    if (rawText === null && rawBase64 === null) return null;
    setLoading(true);
    setError(null);
    try {
      const res = await callEngine<ImportResult>('/api/v1/import', {
        fileName,
        text: rawText,
        base64: rawBase64,
        delimiter,
        decimalSeparator: decimalSep,
        hasHeader: hasHeader === 'auto' ? 'auto' : hasHeader === 'true',
        skipRows,
        sheetName: sheetName || undefined,
        columnOverrides: overrides,
        previewOnly,
      });
      if (previewOnly) setPreview(res);
      return res;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (rawText !== null || rawBase64 !== null) {
      runPreview(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawText, rawBase64, delimiter, decimalSep, hasHeader, skipRows, sheetName]);

  const handleFilePick = async (files: FileList) => {
    const picked = Array.from(files);
    if (!picked.length) return;
    const encodeFile = (file: File) =>
      new Promise<{ fileName: string; base64: string }>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const buf = reader.result as ArrayBuffer;
          const bytes = new Uint8Array(buf);
          let bin = '';
          for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
          resolve({ fileName: file.name, base64: btoa(bin) });
        };
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(file);
      });

    const encoded = await Promise.all(picked.map(encodeFile));
    setFileName(encoded[0].fileName);
    setOverrides({});
    setSheetName('');
    setRawBase64(encoded[0].base64);
    setRawText(null);
    setBatchFiles(encoded.length > 1 ? encoded : []);
  };

  const handleImportCommit = async () => {
    if (batchFiles.length > 1) {
      setLoading(true);
      setError(null);
      try {
        const res = await callEngine<{ files: ImportResult[]; count: number; warnings: string[] }>('/api/v1/import/batch', {
          files: batchFiles,
          delimiter,
          decimalSeparator: decimalSep,
          hasHeader: hasHeader === 'auto' ? 'auto' : hasHeader === 'true',
          skipRows,
        });
        const now = new Date().toISOString();
        const wbId = `wb-${crypto.randomUUID().slice(0, 8)}`;
        const sheets = res.files.map((f, idx) => ({
          id: `ws-${crypto.randomUUID().slice(0, 8)}-${idx}`,
          name: f.selectedSheet || f.fileName.replace(/\.[^.]+$/, ''),
          rowCount: f.totalRows,
          defaultRowHeight: 26,
          columns: f.columns.map((c) => ({
            id: `col-${crypto.randomUUID().slice(0, 8)}`,
            name: c.name,
            description: `Imported from ${f.fileName}`,
            units: c.units,
            role: c.role,
            dataType: c.dataType,
            width: 130,
            values: c.values,
          })),
        }));
        addWorkbook({
          id: wbId,
          name: `Batch Import (${res.count} files)`,
          activeSheetId: sheets[0]?.id || '',
          createdAt: now,
          updatedAt: now,
          sheets,
        });
        appendHistory({
          operation: 'Batch Data Import',
          inputSummary: `${res.count} files`,
          parameters: { delimiter, decimalSeparator: decimalSep },
          method: 'Graphora Multi-Format Batch Importer',
          resultSummary: `Imported ${sheets.length} worksheets cleanly`,
          outputTargetId: wbId,
        });
        logConsole('success', `Batch imported ${res.count} files into Workbook.`);
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
      return;
    }

    const full = await runPreview(false);
    if (!full) return;
    const now = new Date().toISOString();
    const wbId = `wb-${crypto.randomUUID().slice(0, 8)}`;
    const wsId = `ws-${crypto.randomUUID().slice(0, 8)}`;
    const cleanName = full.fileName.replace(/\.[^.]+$/, '');
    const wb: WorkbookDocument = {
      id: wbId,
      name: cleanName,
      activeSheetId: wsId,
      createdAt: now,
      updatedAt: now,
      sheets: [
        {
          id: wsId,
          name: full.selectedSheet || 'Imported Data',
          rowCount: full.totalRows,
          defaultRowHeight: 26,
          columns: full.columns.map((c) => {
            const ov = overrides[c.index];
            return {
              id: `col-${crypto.randomUUID().slice(0, 8)}`,
              name: ov?.name || c.name,
              description: `Imported from ${full.fileName}`,
              units: ov?.units ?? c.units,
              role: ov?.role || c.role,
              dataType: c.dataType,
              width: 130,
              values: c.values,
            };
          }),
        },
      ],
    };
    addWorkbook(wb);
    appendHistory({
      operation: 'Data Import',
      inputSummary: `${full.fileName} (${full.sourceType.toUpperCase()})`,
      parameters: {
        encoding: full.detectedEncoding,
        delimiter: full.detectedDelimiter,
        decimal: full.detectedDecimal,
      },
      method: 'Graphora Multi-Format Data Importer',
      resultSummary: `Imported ${full.totalRows} rows × ${full.columns.length} columns`,
      outputTargetId: wbId,
    });
    logConsole('success', `Imported '${full.fileName}' (${full.totalRows} rows × ${full.columns.length} columns).`);
    onClose();
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window wide">
        <div className="modal-header">
          <h3 className="modal-title">Scientific Data Import Wizard</h3>
          <button className="icon-btn" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
            <div style={{ border: '1px dashed var(--border-strong)', borderRadius: 6, padding: 12 }}>
              <label style={{ fontWeight: 600, display: 'block', marginBottom: 6 }}>
                1. Choose File(s) (CSV, TXT, TSV, DAT, ASC, XML, XLSX, JSON)
              </label>
              <input
                type="file"
                multiple
                accept=".csv,.txt,.tsv,.dat,.asc,.xml,.xlsx,.json"
                onChange={(e) => {
                  if (e.target.files?.length) handleFilePick(e.target.files);
                }}
              />
              {batchFiles.length > 1 && (
                <div className="badge badge-accent" style={{ marginTop: 6 }}>
                  Batch mode: {batchFiles.length} files queued (will create {batchFiles.length} sheets)
                </div>
              )}
            </div>

            <div style={{ border: '1px solid var(--border-subtle)', borderRadius: 6, padding: 12 }}>
              <label style={{ fontWeight: 600, display: 'block', marginBottom: 6 }}>
                Or Paste Delimited / JSON Data
              </label>
              <textarea
                className="textarea mono"
                rows={3}
                placeholder="Paste CSV / TSV / table text here..."
                onChange={(e) => {
                  setRawBase64(null);
                  setFileName('pasted_data.txt');
                  setRawText(e.target.value);
                }}
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10, marginBottom: 12 }}>
            <div>
              <label className="prop-label">Delimiter</label>
              <select className="select" value={delimiter} onChange={(e) => setDelimiter(e.target.value)}>
                <option value="auto">Auto-detect</option>
                <option value=",">Comma (,)</option>
                <option value="&#9;">Tab (\t)</option>
                <option value=";">Semicolon (;)</option>
                <option value="whitespace">Whitespace</option>
              </select>
            </div>
            <div>
              <label className="prop-label">Decimal Separator</label>
              <select className="select" value={decimalSep} onChange={(e) => setDecimalSep(e.target.value)}>
                <option value="auto">Auto-detect</option>
                <option value=".">Dot (.)</option>
                <option value=",">Comma (,)</option>
              </select>
            </div>
            <div>
              <label className="prop-label">Header Row</label>
              <select className="select" value={hasHeader} onChange={(e) => setHasHeader(e.target.value as 'auto' | 'true' | 'false')}>
                <option value="auto">Auto-detect</option>
                <option value="true">First row is header</option>
                <option value="false">No header</option>
              </select>
            </div>
            <div>
              <label className="prop-label">Skip Leading Lines</label>
              <input
                className="input mono"
                type="number"
                min={0}
                value={skipRows}
                onChange={(e) => setSkipRows(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>
          </div>

          {preview?.sheetNames && preview.sheetNames.length > 1 && (
            <div style={{ marginBottom: 12 }}>
              <label className="prop-label">Excel Worksheet: </label>
              <select
                className="select"
                style={{ width: 220, display: 'inline-block', marginLeft: 8 }}
                value={preview.selectedSheet || preview.sheetNames[0]}
                onChange={(e) => setSheetName(e.target.value)}
              >
                {preview.sheetNames.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          )}

          {error && <div className="alert alert-error">{error}</div>}
          {preview?.warnings.length ? (
            <div className="alert alert-warn">{preview.warnings.join(' | ')}</div>
          ) : null}

          {preview && (
            <div>
              <div className="mono" style={{ fontSize: 11.5, marginBottom: 8, color: 'var(--text-secondary)' }}>
                Detected: {preview.sourceType.toUpperCase()} | Encoding: {preview.detectedEncoding} | Delimiter: {JSON.stringify(preview.detectedDelimiter)} | Decimal: '{preview.detectedDecimal}' | Rows: {preview.totalRows} (showing first {preview.previewRows})
              </div>

              <div style={{ overflow: 'auto', maxHeight: 300, border: '1px solid var(--border-subtle)' }}>
                <table className="sci-table mono">
                  <thead>
                    <tr>
                      {preview.columns.map((col) => {
                        const ov = overrides[col.index] || {};
                        return (
                          <th key={col.index} style={{ minWidth: 145 }}>
                            <input
                              className="input"
                              style={{ height: 22, marginBottom: 4, fontWeight: 700 }}
                              value={ov.name ?? col.name}
                              onChange={(e) =>
                                setOverrides((prev) => ({
                                  ...prev,
                                  [col.index]: { ...prev[col.index], name: e.target.value },
                                }))
                              }
                            />
                            <div style={{ display: 'flex', gap: 4 }}>
                              <select
                                className="select"
                                style={{ height: 22, fontSize: 11 }}
                                value={ov.role ?? col.role}
                                onChange={(e) =>
                                  setOverrides((prev) => ({
                                    ...prev,
                                    [col.index]: { ...prev[col.index], role: e.target.value as ColumnRole },
                                  }))
                                }
                              >
                                {ROLES.map((r) => (
                                  <option key={r} value={r}>{r}</option>
                                ))}
                              </select>
                              <input
                                className="input"
                                style={{ height: 22, width: 58, fontSize: 11 }}
                                placeholder="unit"
                                value={ov.units ?? col.units}
                                onChange={(e) =>
                                  setOverrides((prev) => ({
                                    ...prev,
                                    [col.index]: { ...prev[col.index], units: e.target.value },
                                  }))
                                }
                              />
                            </div>
                            <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 2 }}>
                              {col.dataType} {col.missingCount ? `(${col.missingCount} missing)` : ''}
                            </div>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {Array.from({ length: Math.min(preview.previewRows, 15) }, (_, r) => (
                      <tr key={r}>
                        {preview.columns.map((c) => (
                          <td key={c.index}>{c.values[r] === null ? <span style={{ color: 'var(--warning)' }}>NA</span> : String(c.values[r])}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button
            className="btn btn-primary"
            disabled={!preview || loading}
            onClick={handleImportCommit}
          >
            <Upload size={14} /> {loading ? 'Processing...' : 'Import Into New Workbook'}
          </button>
        </div>
      </div>
    </div>
  );
};
