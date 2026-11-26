import React, { useEffect, useState } from 'react';
import { BookOpen, Download, Eye, FilePlus2, FolderOpen, Printer, X } from 'lucide-react';
import type { GraphType, ThemeMode } from '../../types/project';
import type { SampleProjectId } from '../../core/project/sampleProjects';
import { convertLength } from '../../core/graph/editorEngine';
import { resolveDefaultXYColumns } from '../../core/data/dataEngine';
import { buildExportableGraph, createGraphTemplate, STYLE_PRESETS } from '../../core/project/projectManager';
import { callEngine } from '../../services/engineClient';
import { saveExportedBinary, DEFAULT_PREFERENCES } from '../../services/desktopStorage';
import { useAppStore } from '../../store/useAppStore';

export const PlotWizardModal: React.FC<{
  initialChartType?: GraphType;
  onClose: () => void;
}> = ({ initialChartType = 'line_symbol', onClose }) => {
  const { project, addGraph, logConsole } = useAppStore();
  const wb = project.workbooks[0];
  const [wbId, setWbId] = useState(wb?.id ?? '');
  const curWb = project.workbooks.find((w) => w.id === wbId) ?? wb;
  const [sheetId, setSheetId] = useState(curWb?.activeSheetId ?? curWb?.sheets[0]?.id ?? '');
  const curSheet = curWb?.sheets.find((s) => s.id === sheetId) ?? curWb?.sheets[0];

  const initialXY = resolveDefaultXYColumns(curSheet?.columns ?? []);
  const [xColId, setXColId] = useState(initialXY.xCol?.id ?? '');
  const [yColIds, setYColIds] = useState<string[]>(() =>
    initialXY.yCols.length ? [initialXY.yCols[0].id] : [],
  );
  const [yErrColId, setYErrColId] = useState(curSheet?.columns.find((c) => c.role === 'Y Error')?.id ?? '');
  const [chartType, setChartType] = useState<GraphType>(initialChartType);
  const [title, setTitle] = useState('');

  useEffect(() => {
    if (curWb && !curWb.sheets.some((s) => s.id === sheetId)) {
      setSheetId(curWb.activeSheetId ?? curWb.sheets[0]?.id ?? '');
    }
  }, [curWb, sheetId]);

  useEffect(() => {
    if (!curSheet) return;
    const defaults = resolveDefaultXYColumns(curSheet.columns);
    if (!curSheet.columns.some((c) => c.id === xColId)) {
      setXColId(defaults.xCol?.id ?? '');
    }
    const validYs = yColIds.filter((id) => curSheet.columns.some((c) => c.id === id));
    if (!validYs.length) {
      setYColIds(defaults.yCols.length ? [defaults.yCols[0].id] : []);
    }
    if (yErrColId && !curSheet.columns.some((c) => c.id === yErrColId)) {
      setYErrColId(curSheet.columns.find((c) => c.role === 'Y Error')?.id ?? '');
    }
  }, [curSheet, xColId, yColIds, yErrColId]);

  const create = () => {
    if (!curWb || !curSheet || !yColIds.length) return;
    const xCol = curSheet.columns.find((c) => c.id === xColId) ?? curSheet.columns[0];
    const firstY = curSheet.columns.find((c) => c.id === yColIds[0]);
    const graphTitle = title.trim() || `${firstY?.name ?? 'Signal'} vs ${xCol?.name ?? 'Index'}`;
    const g = createGraphTemplate(
      graphTitle,
      graphTitle,
      chartType,
      xCol?.name ?? 'X',
      xCol?.units ?? '',
      firstY?.name ?? 'Y',
      firstY?.units ?? '',
    );
    const palette = STYLE_PRESETS.publication.palette;
    yColIds.forEach((yid, idx) => {
      const yCol = curSheet.columns.find((c) => c.id === yid);
      if (!yCol) return;
      const color = palette[idx % palette.length];
      g.curves.push({
        id: `curve-${crypto.randomUUID().slice(0, 8)}`,
        name: yCol.name,
        layerId: g.layers[0].id,
        chartType,
        workbookId: curWb.id,
        sheetId: curSheet.id,
        xColId: xCol.id,
        yColId: yCol.id,
        yErrColId: yErrColId || undefined,
        color,
        lineWidth: 2,
        lineOpacity: 1,
        linePattern: chartType === 'scatter' ? 'none' : 'solid',
        symbol: chartType === 'scatter' || chartType === 'line_symbol' || chartType === 'error_bar' ? 'circle' : 'none',
        symbolSize: 4.5,
        symbolFill: color,
        symbolBorder: '#ffffff',
        symbolOpacity: 1,
        visible: true,
        order: idx,
        errorBar: {
          mode: yErrColId ? 'column' : chartType === 'error_bar' ? 'stddev' : 'none',
          capSize: 4,
          lineWidth: 1.3,
        },
      });
    });
    addGraph(g);
    logConsole('success', `Created ${chartType} graph '${g.name}'.`);
    onClose();
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window">
        <div className="modal-header">
          <h3 className="modal-title">Graph Creation Wizard</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div className="prop-row">
              <label className="prop-label">Workbook</label>
              <select className="select" value={wbId} onChange={(e) => setWbId(e.target.value)}>
                {project.workbooks.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </div>
            <div className="prop-row">
              <label className="prop-label">Worksheet</label>
              <select className="select" value={sheetId} onChange={(e) => setSheetId(e.target.value)}>
                {curWb?.sheets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div className="prop-row">
              <label className="prop-label">Graph Type</label>
              <select className="select" value={chartType} onChange={(e) => setChartType(e.target.value as GraphType)}>
                <option value="line">Line</option>
                <option value="scatter">Scatter</option>
                <option value="line_symbol">Line + Symbol</option>
                <option value="error_bar">Error Bar</option>
                <option value="area">Area</option>
                <option value="stacked_area">Stacked Area</option>
                <option value="column">Column</option>
                <option value="bar">Bar</option>
                <option value="horizontal_bar">Horizontal Bar</option>
                <option value="stacked_bar">Stacked Bar</option>
                <option value="grouped_bar">Grouped Bar</option>
                <option value="histogram">Histogram</option>
                <option value="ecdf">ECDF</option>
                <option value="density">Kernel Density</option>
                <option value="qq_plot">Normal Q-Q Plot</option>
                <option value="waterfall">Waterfall</option>
                <option value="box">Box Plot</option>
                <option value="violin">Violin Plot</option>
                <option value="stem">Stem</option>
                <option value="step">Step</option>
                <option value="bubble">Bubble</option>
                <option value="vector">2D Vector / Quiver</option>
                <option value="streamline">Streamline Flow</option>
                <option value="pareto">Pareto Chart</option>
                <option value="strip">Strip / Swarm</option>
                <option value="pp_plot">Normal P-P Plot</option>
                <option value="rose">Wind / Angle Rose</option>
                <option value="residuals">Residuals Plot</option>
                <option value="bode">Bode Plot</option>
                <option value="nyquist">Nyquist Locus</option>
                <option value="polar">Polar</option>
                <option value="radar">Radar</option>
                <option value="ternary">Ternary</option>
                <option value="scatter3d">3D Scatter</option>
                <option value="line3d">3D Trajectory</option>
                <option value="spectrogram">Spectrogram</option>
                <option value="pie">Pie</option>
                <option value="doughnut">Doughnut</option>
              </select>
            </div>
            <div className="prop-row">
              <label className="prop-label">Graph Title (optional)</label>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Auto from columns" />
            </div>
            <div className="prop-row">
              <label className="prop-label">X Column</label>
              <select
                className="select"
                value={xColId}
                onChange={(e) => {
                  const nextX = e.target.value;
                  setXColId(nextX);
                  setYColIds((prev) => {
                    const filtered = prev.filter((id) => id !== nextX);
                    if (filtered.length) return filtered;
                    const alt = curSheet?.columns.find((c) => c.id !== nextX);
                    return alt ? [alt.id] : prev;
                  });
                }}
              >
                {curSheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.role})</option>)}
              </select>
            </div>
            <div className="prop-row">
              <label className="prop-label">Y Error Column (optional)</label>
              <select className="select" value={yErrColId} onChange={(e) => setYErrColId(e.target.value)}>
                <option value="">None</option>
                {curSheet?.columns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          </div>

          <div className="prop-row" style={{ marginTop: 8 }}>
            <label className="prop-label">Y Columns (select one or more)</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {curSheet?.columns.map((c) => (
                <label key={c.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '3px 8px', border: '1px solid var(--border-subtle)', borderRadius: 4 }}>
                  <input
                    type="checkbox"
                    checked={yColIds.includes(c.id)}
                    onChange={() =>
                      setYColIds((prev) => (prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]))
                    }
                  />
                  <span>{c.name}</span>
                </label>
              ))}
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={!yColIds.length} onClick={create}>Generate Graph</button>
        </div>
      </div>
    </div>
  );
};

export const ExportGraphModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { project, activeTabId, preferences, logConsole } = useAppStore();
  const activeTabGraph = project.graphs.find((g) => `tab-${g.id}` === activeTabId) ?? project.graphs[0];
  const activeTabFigure = project.figures.find((f) => `tab-${f.id}` === activeTabId);

  const [targetKind, setTargetKind] = useState<'graph' | 'figure'>(activeTabFigure ? 'figure' : 'graph');
  const [graphId, setGraphId] = useState(activeTabGraph?.id ?? '');
  const [figureId, setFigureId] = useState(activeTabFigure?.id ?? project.figures[0]?.id ?? '');
  const [panelFilterId, setPanelFilterId] = useState<string>('all');
  const [format, setFormat] = useState<'svg' | 'pdf' | 'eps' | 'png' | 'jpeg' | 'tiff'>(preferences.exportDefaultFormat);
  const selectedFigObj = project.figures.find((f) => f.id === figureId);

  const [dpi, setDpi] = useState(selectedFigObj?.dpi ?? preferences.exportDefaultDpi);
  const [widthInches, setWidthInches] = useState(() =>
    selectedFigObj
      ? Number(convertLength(selectedFigObj.physicalWidth ?? selectedFigObj.width, selectedFigObj.unit ?? 'px', 'in', selectedFigObj.dpi ?? 96).toFixed(2))
      : 7.0,
  );
  const [heightInches, setHeightInches] = useState(() =>
    selectedFigObj
      ? Number(convertLength(selectedFigObj.physicalHeight ?? selectedFigObj.height, selectedFigObj.unit ?? 'px', 'in', selectedFigObj.dpi ?? 96).toFixed(2))
      : 4.8,
  );
  const [fontScale, setFontScale] = useState(1.0);
  const [transparent, setTransparent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (targetKind !== 'figure' || !selectedFigObj) return;
    const fDpi = selectedFigObj.dpi ?? 96;
    const fUnit = selectedFigObj.unit ?? 'px';
    const wIn = convertLength(selectedFigObj.physicalWidth ?? selectedFigObj.width, fUnit, 'in', fDpi);
    const hIn = convertLength(selectedFigObj.physicalHeight ?? selectedFigObj.height, fUnit, 'in', fDpi);
    if (wIn >= 1 && hIn >= 1) {
      setWidthInches(Number(wIn.toFixed(2)));
      setHeightInches(Number(hIn.toFixed(2)));
      if (selectedFigObj.dpi) setDpi(selectedFigObj.dpi);
    }
  }, [targetKind, figureId, selectedFigObj]);

  const resolveGraphWithData = (gId: string) => {
    const g = project.graphs.find((x) => x.id === gId);
    if (!g) return null;
    return buildExportableGraph(g, project);
  };

  const buildPayload = (overrideFormat?: string, overrideDpi?: number): { payload: Record<string, unknown>; baseName: string } => {
    const payload: Record<string, unknown> = {
      format: overrideFormat ?? format,
      dpi: overrideDpi ?? dpi,
      widthInches,
      heightInches,
      fontScale,
      transparent,
    };
    let baseName = 'graphora_figure';
    if (targetKind === 'figure') {
      const fig = project.figures.find((f) => f.id === figureId);
      if (!fig) throw new Error('No figure selected.');
      if (panelFilterId !== 'all') {
        const chosenPanel = fig.items.find((it) => it.id === panelFilterId && it.type === 'graph');
        if (chosenPanel?.graphId) {
          const single = resolveGraphWithData(chosenPanel.graphId);
          if (!single) throw new Error('Panel graph missing.');
          payload.graph = single;
          baseName = `${fig.name}_${chosenPanel.name || 'panel'}`;
          return { payload, baseName };
        }
      }
      const graphsById: Record<string, unknown> = {};
      project.graphs.forEach((g) => {
        graphsById[g.id] = resolveGraphWithData(g.id);
      });
      const imagesById: Record<string, string> = {};
      project.images.forEach((im) => {
        if (im.sourceBase64) imagesById[im.id] = im.sourceBase64;
      });
      payload.figure = fig;
      payload.graphsById = graphsById;
      payload.imagesById = imagesById;
      baseName = fig.name;
    } else {
      const resolved = resolveGraphWithData(graphId);
      if (!resolved) throw new Error('No graph selected.');
      payload.graph = resolved;
      baseName = String(resolved.title || 'graph');
    }
    return { payload, baseName };
  };

  const runPreview = async () => {
    setBusy(true);
    setError(null);
    try {
      const { payload } = buildPayload('png', 120);
      const res = await callEngine<{ format: string; byteSize: number; base64: string }>('/api/v1/export/graph', payload);
      setPreviewSrc(`data:image/png;base64,${res.base64}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const runPrintLayout = async () => {
    setBusy(true);
    setError(null);
    try {
      let src = previewSrc;
      if (!src) {
        const { payload } = buildPayload('png', 200);
        const res = await callEngine<{ format: string; byteSize: number; base64: string }>('/api/v1/export/graph', payload);
        src = `data:image/png;base64,${res.base64}`;
        setPreviewSrc(src);
      }
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);
      const doc = iframe.contentWindow?.document;
      if (doc && iframe.contentWindow) {
        doc.open();
        doc.write(
          `<!doctype html><html><head><title>Print Layout</title><style>@page{margin:12mm;}body{margin:0;display:flex;justify-content:center;align-items:center;}img{max-width:100%;max-height:96vh;}</style></head><body><img src="${src}" /></body></html>`,
        );
        doc.close();
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
        setTimeout(() => document.body.removeChild(iframe), 1500);
      }
      logConsole('info', 'Prepared figure print layout sheet.');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const runExport = async () => {
    setBusy(true);
    setError(null);
    try {
      const { payload, baseName } = buildPayload();
      const res = await callEngine<{ format: string; byteSize: number; base64: string }>('/api/v1/export/graph', payload);
      const mimeMap: Record<string, string> = {
        svg: 'image/svg+xml',
        pdf: 'application/pdf',
        eps: 'application/postscript',
        png: 'image/png',
        jpeg: 'image/jpeg',
        tiff: 'image/tiff',
      };
      const fileName = `${baseName.replace(/[^a-zA-Z0-9_-]/g, '_')}.${res.format}`;
      const saved = await saveExportedBinary(fileName, res.base64, mimeMap[res.format] || 'application/octet-stream', res.format);
      logConsole('success', `Exported ${res.format.toUpperCase()} (${(res.byteSize / 1024).toFixed(1)} KB) -> ${saved || fileName}`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window" style={{ width: previewSrc ? 740 : 540 }}>
        <div className="modal-header">
          <h3 className="modal-title">Publication Export & Print Engine (Vector & High-DPI)</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div className="prop-row">
              <label className="prop-label">Export Source</label>
              <select
                className="select"
                value={targetKind}
                onChange={(e) => {
                  setTargetKind(e.target.value as 'graph' | 'figure');
                  setPanelFilterId('all');
                }}
              >
                <option value="graph">Single Graph</option>
                <option value="figure" disabled={!project.figures.length}>Multi-Panel Figure</option>
              </select>
            </div>
            {targetKind === 'graph' ? (
              <div className="prop-row">
                <label className="prop-label">Graph</label>
                <select className="select" value={graphId} onChange={(e) => setGraphId(e.target.value)}>
                  {project.graphs.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </div>
            ) : (
              <div className="prop-row">
                <label className="prop-label">Figure</label>
                <select
                  className="select"
                  value={figureId}
                  onChange={(e) => {
                    setFigureId(e.target.value);
                    setPanelFilterId('all');
                  }}
                >
                  {project.figures.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </div>
            )}
            {targetKind === 'figure' && selectedFigObj && (
              <div className="prop-row" style={{ gridColumn: '1 / -1' }}>
                <label className="prop-label">Panel Crop / Region</label>
                <select className="select" value={panelFilterId} onChange={(e) => setPanelFilterId(e.target.value)}>
                  <option value="all">Full Multi-Panel Figure Canvas</option>
                  {selectedFigObj.items
                    .filter((it) => it.type === 'graph')
                    .map((it, idx) => (
                      <option key={it.id} value={it.id}>
                        Isolate Panel {String.fromCharCode(65 + idx)}: {it.name || it.id}
                      </option>
                    ))}
                </select>
              </div>
            )}
            <div className="prop-row">
              <label className="prop-label">Format</label>
              <select className="select" value={format} onChange={(e) => setFormat(e.target.value as typeof format)}>
                <option value="svg">SVG (Scalable Vector)</option>
                <option value="pdf">PDF (Print Vector)</option>
                <option value="eps">EPS (PostScript Vector)</option>
                <option value="png">PNG (High-DPI Raster)</option>
                <option value="tiff">TIFF (Publication Raster)</option>
                <option value="jpeg">JPEG</option>
              </select>
            </div>
            <div className="prop-row">
              <label className="prop-label">DPI</label>
              <input className="input mono" type="number" min={72} max={1200} value={dpi} onChange={(e) => setDpi(Number(e.target.value) || 300)} />
            </div>
            <div className="prop-row">
              <label className="prop-label">Width (inches)</label>
              <input className="input mono" type="number" step="0.2" min={2} value={widthInches} onChange={(e) => setWidthInches(Number(e.target.value) || 7)} />
            </div>
            <div className="prop-row">
              <label className="prop-label">Height (inches)</label>
              <input className="input mono" type="number" step="0.2" min={2} value={heightInches} onChange={(e) => setHeightInches(Number(e.target.value) || 4.8)} />
            </div>
            <div className="prop-row">
              <label className="prop-label">Font Scale</label>
              <input className="input mono" type="number" step="0.1" min={0.6} max={2.0} value={fontScale} onChange={(e) => setFontScale(Number(e.target.value) || 1)} />
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 18 }}>
              <input type="checkbox" checked={transparent} onChange={(e) => setTransparent(e.target.checked)} />
              <span>Transparent background</span>
            </div>
          </div>

          {previewSrc && (
            <div
              style={{
                marginTop: 12,
                padding: 8,
                border: '1px solid var(--border-subtle)',
                borderRadius: 6,
                background: '#f8fafc',
                maxHeight: 300,
                overflow: 'auto',
                textAlign: 'center',
              }}
            >
              <img src={previewSrc} alt="Export Render Preview" style={{ maxWidth: '100%', maxHeight: 270, objectFit: 'contain' }} />
            </div>
          )}

          {error && <div className="alert alert-error">{error}</div>}
        </div>
        <div className="modal-footer">
          <button className="btn" disabled={busy} onClick={runPreview}>
            <Eye size={14} /> Preview Render
          </button>
          <button className="btn" disabled={busy} onClick={runPrintLayout}>
            <Printer size={14} /> Print Layout
          </button>
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy} onClick={runExport}>
            <Download size={14} /> {busy ? 'Rendering...' : 'Export File'}
          </button>
        </div>
      </div>
    </div>
  );
};

export const SettingsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { preferences, setPreferences, project, updateProject } = useAppStore();
  return (
    <div className="modal-backdrop">
      <div className="modal-window">
        <div className="modal-header">
          <h3 className="modal-title">GRAPHORA STUDIO Settings & Preferences</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div className="prop-row">
              <label className="prop-label">Interface Theme</label>
              <select className="select" value={preferences.theme} onChange={(e) => setPreferences((p) => ({ ...p, theme: e.target.value as ThemeMode }))}>
                <option value="light">Light Theme</option>
                <option value="dark">Dark Theme</option>
                <option value="system">Match System</option>
              </select>
            </div>
            <div className="prop-row">
              <label className="prop-label">Default Export DPI</label>
              <input className="input mono" type="number" value={preferences.exportDefaultDpi} onChange={(e) => setPreferences((p) => ({ ...p, exportDefaultDpi: Number(e.target.value) || 300 }))} />
            </div>
            <div className="prop-row">
              <label className="prop-label">Autosave Interval (seconds)</label>
              <input
                className="input mono"
                type="number"
                min={10}
                value={project.settings.autosaveIntervalSec}
                onChange={(e) => updateProject((p) => ({ ...p, settings: { ...p.settings, autosaveIntervalSec: Math.max(10, Number(e.target.value) || 30) } }))}
              />
            </div>
            <div className="prop-row-inline" style={{ paddingTop: 18 }}>
              <label className="prop-label">Enable Autosave & Crash Recovery</label>
              <input
                type="checkbox"
                checked={project.settings.autosaveEnabled}
                onChange={(e) => updateProject((p) => ({ ...p, settings: { ...p.settings, autosaveEnabled: e.target.checked } }))}
              />
            </div>
          </div>

          <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid var(--border-subtle)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <h4 style={{ margin: 0, fontSize: 12.5 }}>Keyboard Shortcuts</h4>
              <button
                className="btn"
                style={{ height: 24, fontSize: 11 }}
                onClick={() => setPreferences((p) => ({ ...p, shortcuts: { ...DEFAULT_PREFERENCES.shortcuts } }))}
              >
                Reset Defaults
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {(
                [
                  ['save', 'Save Project'],
                  ['open', 'Open Project'],
                  ['undo', 'Undo'],
                  ['redo', 'Redo'],
                  ['importData', 'Import Data'],
                  ['newPlot', 'Graph Wizard'],
                  ['curveFit', 'Curve Fit'],
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="prop-row-inline">
                  <label className="prop-label">{label}</label>
                  <input
                    className="input mono"
                    style={{ width: 110, height: 24 }}
                    value={preferences.shortcuts?.[key] ?? DEFAULT_PREFERENCES.shortcuts[key]}
                    onChange={(e) =>
                      setPreferences((p) => ({
                        ...p,
                        shortcuts: {
                          ...(p.shortcuts ?? DEFAULT_PREFERENCES.shortcuts),
                          [key]: e.target.value,
                        },
                      }))
                    }
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn btn-primary" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
};

export const WelcomeModal: React.FC<{
  onClose: () => void;
  onImport: () => void;
  onOpenFile: () => void;
}> = ({ onClose, onImport, onOpenFile }) => {
  const { newProject, loadSample } = useAppStore();
  const samples: { id: SampleProjectId; title: string; desc: string }[] = [
    { id: 'gaussian_laser_beam', title: 'Gaussian Laser Beam Knife-Edge', desc: '632.8 nm HeNe knife-edge scan ready for exact erf + |dP/dx| beam waist extraction.' },
    { id: 'peak_spectroscopy', title: 'Multi-Peak Fluorescence Spectrum', desc: '3-peak optical emission spectrum on linear baseline for FWHM & area deconvolution.' },
    { id: 'fft_vibration', title: 'FFT Vibration Time Series', desc: '500 Hz sampled multi-harmonic waveform (35 Hz & 110 Hz) for spectral analysis.' },
    { id: 'anova_error_bars', title: 'Assay Calibration & 2D Thermal Field', desc: 'Error-bar linear calibration dataset paired with a 25×25 2D thermal hotspot matrix.' },
  ];

  return (
    <div className="modal-backdrop">
      <div className="modal-window wide">
        <div className="modal-header">
          <h3 className="modal-title">Welcome to GRAPHORA STUDIO</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body">
          <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
            <button className="btn btn-primary" onClick={() => { newProject(); onClose(); }}>
              <FilePlus2 size={14} /> New Project
            </button>
            <button className="btn" onClick={() => { onClose(); onOpenFile(); }}>
              <FolderOpen size={14} /> Open .graphora Project
            </button>
            <button className="btn" onClick={() => { onClose(); onImport(); }}>
              Import CSV / XLSX / JSON Data
            </button>
          </div>

          <h4 className="prop-group-title">Verified Scientific Sample Projects</h4>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {samples.map((s) => (
              <div
                key={s.id}
                style={{
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 6,
                  padding: 12,
                  background: 'var(--bg-panel)',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <div>
                  <div style={{ fontWeight: 700, marginBottom: 4 }}>{s.title}</div>
                  <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{s.desc}</div>
                </div>
                <button
                  className="btn"
                  onClick={() => {
                    loadSample(s.id);
                    onClose();
                  }}
                >
                  <BookOpen size={13} /> Load Sample Dataset
                </button>
              </div>
            ))}
          </div>
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Continue to Workspace</button>
        </div>
      </div>
    </div>
  );
};
