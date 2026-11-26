import React from 'react';
import type {
  AxisScale,
  ColorBarConfig,
  ColumnDataType,
  ColumnRole,
  FigureDocument,
  GraphDocument,
  GraphType,
  LinePattern,
  StylePresetId,
  SymbolShape,
  TickFormat,
} from '../../types/project';
import { STYLE_PRESETS } from '../../core/project/projectManager';
import { computeContrastRatio, SCIENTIFIC_PALETTES } from '../../core/graph/stylePresets';
import { useAppStore } from '../../store/useAppStore';

const ALL_GRAPH_TYPES: { id: GraphType; label: string }[] = [
  { id: 'line', label: 'Line' },
  { id: 'scatter', label: 'Scatter' },
  { id: 'line_symbol', label: 'Line + Symbol' },
  { id: 'area', label: 'Area' },
  { id: 'stacked_area', label: 'Stacked Area' },
  { id: 'column', label: 'Column' },
  { id: 'bar', label: 'Bar' },
  { id: 'horizontal_bar', label: 'Horizontal Bar' },
  { id: 'stacked_bar', label: 'Stacked Bar' },
  { id: 'grouped_bar', label: 'Grouped Bar' },
  { id: 'histogram', label: 'Histogram' },
  { id: 'ecdf', label: 'ECDF' },
  { id: 'density', label: 'Kernel Density' },
  { id: 'qq_plot', label: 'Normal Q-Q Plot' },
  { id: 'waterfall', label: 'Waterfall' },
  { id: 'error_bar', label: 'Error Bar' },
  { id: 'box', label: 'Box Plot' },
  { id: 'violin', label: 'Violin Plot' },
  { id: 'stem', label: 'Stem Plot' },
  { id: 'step', label: 'Step Plot' },
  { id: 'bubble', label: 'Bubble Plot' },
  { id: 'vector', label: '2D Vector / Quiver' },
  { id: 'streamline', label: 'Streamline Flow' },
  { id: 'pareto', label: 'Pareto Chart' },
  { id: 'strip', label: 'Strip / Swarm' },
  { id: 'pp_plot', label: 'Normal P-P Plot' },
  { id: 'rose', label: 'Wind / Angle Rose' },
  { id: 'residuals', label: 'Residuals Plot' },
  { id: 'bode', label: 'Bode Plot' },
  { id: 'nyquist', label: 'Nyquist Locus' },
  { id: 'polar', label: 'Polar' },
  { id: 'radar', label: 'Radar' },
  { id: 'ternary', label: 'Ternary' },
  { id: 'pie', label: 'Pie' },
  { id: 'doughnut', label: 'Doughnut' },
  { id: 'heatmap', label: 'Heatmap' },
  { id: 'contour', label: 'Contour' },
  { id: 'spectrogram', label: 'Spectrogram' },
  { id: 'surface3d', label: '3D Surface' },
  { id: 'scatter3d', label: '3D Scatter' },
  { id: 'line3d', label: '3D Trajectory' },
];

export const PropertiesInspector: React.FC = () => {
  const { project, preferences, selectedObject, setSelectedObject, updateProject } = useAppStore();

  if (!preferences.showInspector) return null;

  return (
    <aside className="side-pane right" style={{ width: preferences.inspectorWidth }}>
      <div className="pane-header">
        <span>Properties Inspector</span>
        {selectedObject && <span className="badge">{selectedObject.kind}</span>}
      </div>

      <div className="pane-scroll">
        {!selectedObject && (
          <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>
            Select a worksheet column, graph, curve, axis, matrix, image, or figure item to edit properties.
          </div>
        )}

        {selectedObject?.kind === 'workbook' && (() => {
          const wb = project.workbooks.find((w) => w.id === selectedObject.workbookId);
          const sh = wb?.sheets.find((s) => s.id === selectedObject.sheetId) ?? wb?.sheets[0];
          if (!wb || !sh) return null;
          return (
            <div>
              <div className="prop-group">
                <h4 className="prop-group-title">Workbook & Worksheet</h4>
                <div className="prop-row">
                  <label className="prop-label">Workbook Name</label>
                  <input
                    className="input"
                    value={wb.name}
                    onChange={(e) =>
                      updateProject((p) => ({
                        ...p,
                        workbooks: p.workbooks.map((w) => (w.id === wb.id ? { ...w, name: e.target.value } : w)),
                      }))
                    }
                  />
                </div>
                <div className="prop-row">
                  <label className="prop-label">Active Sheet Name</label>
                  <input
                    className="input"
                    value={sh.name}
                    onChange={(e) =>
                      updateProject((p) => ({
                        ...p,
                        workbooks: p.workbooks.map((w) =>
                          w.id !== wb.id
                            ? w
                            : { ...w, sheets: w.sheets.map((s) => (s.id === sh.id ? { ...s, name: e.target.value } : s)) },
                        ),
                      }))
                    }
                  />
                </div>
                <div className="mono" style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  Rows: {sh.rowCount} | Columns: {sh.columns.length}
                </div>
              </div>
              <div className="prop-group">
                <h4 className="prop-group-title">Columns Overview</h4>
                {sh.columns.map((c) => (
                  <div
                    key={c.id}
                    className="tree-item"
                    style={{ paddingLeft: 6, cursor: 'pointer' }}
                    onClick={() =>
                      setSelectedObject({ kind: 'column', workbookId: wb.id, sheetId: sh.id, columnId: c.id })
                    }
                  >
                    <span>{c.name} {c.units ? `[${c.units}]` : ''}</span>
                    <span className="badge">{c.role}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {selectedObject?.kind === 'figure' && (() => {
          const fig = project.figures.find((f) => f.id === selectedObject.figureId);
          if (!fig) return null;
          const item = selectedObject.itemId ? fig.items.find((i) => i.id === selectedObject.itemId) : undefined;
          const patchFig = (fn: (f: FigureDocument) => FigureDocument) =>
            updateProject((p) => ({
              ...p,
              figures: p.figures.map((ff) => (ff.id === fig.id ? fn(ff) : ff)),
            }));
          return (
            <div>
              <div className="prop-group">
                <h4 className="prop-group-title">Figure Page</h4>
                <div className="prop-row">
                  <label className="prop-label">Figure Name</label>
                  <input className="input" value={fig.name} onChange={(e) => patchFig((f) => ({ ...f, name: e.target.value }))} />
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                  <div>
                    <label className="prop-label">Width (px)</label>
                    <input className="input mono" type="number" min={300} value={fig.width} onChange={(e) => patchFig((f) => ({ ...f, width: Number(e.target.value) || 960 }))} />
                  </div>
                  <div>
                    <label className="prop-label">Height (px)</label>
                    <input className="input mono" type="number" min={300} value={fig.height} onChange={(e) => patchFig((f) => ({ ...f, height: Number(e.target.value) || 660 }))} />
                  </div>
                </div>
              </div>
              {item && (
                <div className="prop-group">
                  <h4 className="prop-group-title">Selected Panel ({item.type})</h4>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    <div>
                      <label className="prop-label">X</label>
                      <input className="input mono" type="number" value={item.x} onChange={(e) => patchFig((f) => ({ ...f, items: f.items.map((it) => (it.id === item.id ? { ...it, x: Number(e.target.value) || 0 } : it)) }))} />
                    </div>
                    <div>
                      <label className="prop-label">Y</label>
                      <input className="input mono" type="number" value={item.y} onChange={(e) => patchFig((f) => ({ ...f, items: f.items.map((it) => (it.id === item.id ? { ...it, y: Number(e.target.value) || 0 } : it)) }))} />
                    </div>
                    <div>
                      <label className="prop-label">Width</label>
                      <input className="input mono" type="number" value={item.width} onChange={(e) => patchFig((f) => ({ ...f, items: f.items.map((it) => (it.id === item.id ? { ...it, width: Math.max(40, Number(e.target.value) || 100) } : it)) }))} />
                    </div>
                    <div>
                      <label className="prop-label">Height</label>
                      <input className="input mono" type="number" value={item.height} onChange={(e) => patchFig((f) => ({ ...f, items: f.items.map((it) => (it.id === item.id ? { ...it, height: Math.max(24, Number(e.target.value) || 100) } : it)) }))} />
                    </div>
                  </div>
                  {(item.type === 'label' || item.type === 'text') && (
                    <div className="prop-row" style={{ marginTop: 8 }}>
                      <label className="prop-label">Text</label>
                      <input className="input" value={item.text ?? ''} onChange={(e) => patchFig((f) => ({ ...f, items: f.items.map((it) => (it.id === item.id ? { ...it, text: e.target.value } : it)) }))} />
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {selectedObject?.kind === 'column' && (() => {
          const wb = project.workbooks.find((w) => w.id === selectedObject.workbookId);
          const sh = wb?.sheets.find((s) => s.id === selectedObject.sheetId);
          const col = sh?.columns.find((c) => c.id === selectedObject.columnId);
          if (!wb || !sh || !col) return null;
          const patchCol = (patch: Partial<typeof col>) =>
            updateProject((p) => ({
              ...p,
              workbooks: p.workbooks.map((w) =>
                w.id !== wb.id
                  ? w
                  : {
                      ...w,
                      sheets: w.sheets.map((s) =>
                        s.id !== sh.id
                          ? s
                          : { ...s, columns: s.columns.map((c) => (c.id === col.id ? { ...c, ...patch } : c)) },
                      ),
                    },
              ),
            }));
          return (
            <div>
              <div className="prop-group">
                <h4 className="prop-group-title">Column Metadata</h4>
                <div className="prop-row">
                  <label className="prop-label">Column Name</label>
                  <input className="input" value={col.name} onChange={(e) => patchCol({ name: e.target.value })} />
                </div>
                <div className="prop-row">
                  <label className="prop-label">Units</label>
                  <input className="input" value={col.units} onChange={(e) => patchCol({ units: e.target.value })} placeholder="e.g. mm, mW, s" />
                </div>
                <div className="prop-row">
                  <label className="prop-label">Description</label>
                  <input className="input" value={col.description} onChange={(e) => patchCol({ description: e.target.value })} />
                </div>
                <div className="prop-row">
                  <label className="prop-label">Data Role</label>
                  <select className="select" value={col.role} onChange={(e) => patchCol({ role: e.target.value as ColumnRole })}>
                    {['X', 'Y', 'Z', 'X Error', 'Y Error', 'Label', 'Category', 'Time', 'Date', 'Weight', 'Frequency', 'Mask', 'Ignore'].map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
                <div className="prop-row">
                  <label className="prop-label">Data Type</label>
                  <select className="select" value={col.dataType} onChange={(e) => patchCol({ dataType: e.target.value as ColumnDataType })}>
                    {['integer', 'float', 'text', 'boolean', 'date', 'time', 'category'].map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
                <div className="prop-row">
                  <label className="prop-label">Column Width (px)</label>
                  <input
                    className="input"
                    type="number"
                    min={60}
                    max={400}
                    value={col.width}
                    onChange={(e) => patchCol({ width: Math.max(60, Number(e.target.value) || 120) })}
                  />
                </div>
              </div>
            </div>
          );
        })()}

        {(selectedObject?.kind === 'graph' || selectedObject?.kind === 'curve' || selectedObject?.kind === 'axis' || selectedObject?.kind === 'annotation') && (() => {
          const graph = project.graphs.find((g) => g.id === selectedObject.graphId);
          if (!graph) return null;

          const patchGraph = (fn: (g: GraphDocument) => GraphDocument) =>
            updateProject((p) => ({
              ...p,
              graphs: p.graphs.map((g) => (g.id === graph.id ? fn(g) : g)),
            }));

          const swapXYColumnsOnGraph = (g: GraphDocument, targetCurveId?: string): GraphDocument => {
            const refCurve = targetCurveId
              ? g.curves.find((c) => c.id === targetCurveId)
              : g.curves.find((c) => !(c.inlineX && c.inlineY) && c.workbookId && c.sheetId);
            const wb = refCurve ? project.workbooks.find((w) => w.id === refCurve.workbookId) : undefined;
            const sh = wb?.sheets.find((s) => s.id === refCurve?.sheetId);
            const oldX = sh?.columns.find((col) => col.id === refCurve?.xColId);
            const oldY = sh?.columns.find((col) => col.id === refCurve?.yColId);
            return {
              ...g,
              axes: g.axes.map((ax) => {
                if (ax.position === 'bottom' && oldY) {
                  return { ...ax, title: oldY.name, units: oldY.units, autoRange: true, min: null, max: null };
                }
                if (ax.position === 'left' && oldX) {
                  return { ...ax, title: oldX.name, units: oldX.units, autoRange: true, min: null, max: null };
                }
                return ax;
              }),
              curves: g.curves.map((c) => {
                if (targetCurveId && c.id !== targetCurveId) return c;
                if ((c.inlineX && c.inlineY) || !c.xColId || !c.yColId) return c;
                const cWb = project.workbooks.find((w) => w.id === c.workbookId);
                const cSh = cWb?.sheets.find((s) => s.id === c.sheetId);
                const cOldX = cSh?.columns.find((col) => col.id === c.xColId);
                return {
                  ...c,
                  xColId: c.yColId,
                  yColId: c.xColId,
                  name: cOldX?.name || c.name,
                };
              }),
            };
          };

          const activeAxis =
            selectedObject.kind === 'axis'
              ? graph.axes.find((a) => a.id === selectedObject.axisId) ?? graph.axes[0]
              : graph.axes[0];

          const activeCurve =
            selectedObject.kind === 'curve'
              ? graph.curves.find((c) => c.id === selectedObject.curveId) ?? graph.curves[0]
              : graph.curves[0];

          return (
            <div>
              {/* Object Selector inside Graph */}
              <div className="prop-group">
                <h4 className="prop-group-title">Graph Objects</h4>
                <div className="prop-row">
                  <label className="prop-label">Inspect Object</label>
                  <select
                    className="select"
                    value={
                      selectedObject.kind === 'axis'
                        ? `axis:${activeAxis?.id}`
                        : selectedObject.kind === 'curve'
                          ? `curve:${activeCurve?.id}`
                          : 'graph'
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === 'graph') setSelectedObject({ kind: 'graph', graphId: graph.id });
                      else if (val.startsWith('axis:')) setSelectedObject({ kind: 'axis', graphId: graph.id, axisId: val.slice(5) });
                      else if (val.startsWith('curve:')) setSelectedObject({ kind: 'curve', graphId: graph.id, curveId: val.slice(6) });
                    }}
                  >
                    <option value="graph">Graph Canvas & Style</option>
                    {graph.axes.map((a) => (
                      <option key={a.id} value={`axis:${a.id}`}>Axis ({a.position}): {a.title || a.position}</option>
                    ))}
                    {graph.curves.map((c) => (
                      <option key={c.id} value={`curve:${c.id}`}>Curve: {c.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {selectedObject.kind === 'graph' && (() => {
                const primaryCurveColor = graph.curves[0]?.color ?? '#1d4ed8';
                const contrast = computeContrastRatio(primaryCurveColor, graph.style.plotBackground || '#ffffff');
                return (
                  <div>
                    <div className="prop-group">
                      <h4 className="prop-group-title">Graph Style & Palette</h4>
                      <div className="prop-row">
                        <label className="prop-label">Graph Title (supports TeX ^super/_sub)</label>
                        <input className="input" value={graph.title} onChange={(e) => patchGraph((g) => ({ ...g, title: e.target.value }))} />
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 6, marginBottom: 6 }}>
                        <div>
                          <label className="prop-label">Title Size (pt)</label>
                          <input
                            className="input mono"
                            type="number"
                            min={8}
                            max={36}
                            value={graph.style.titleFontSize ?? graph.style.fontSize + 3}
                            onChange={(e) =>
                              patchGraph((g) => ({ ...g, style: { ...g.style, titleFontSize: Number(e.target.value) || 14 } }))
                            }
                          />
                        </div>
                        <div>
                          <label className="prop-label">Title Color</label>
                          <input
                            type="color"
                            value={graph.style.titleColor ?? '#0f172a'}
                            onChange={(e) => patchGraph((g) => ({ ...g, style: { ...g.style, titleColor: e.target.value } }))}
                          />
                        </div>
                      </div>
                      <div className="prop-row">
                        <label className="prop-label">Graph Type</label>
                        <select
                          className="select"
                          value={graph.chartType}
                          onChange={(e) => {
                            const ct = e.target.value as GraphType;
                            patchGraph((g) => ({
                              ...g,
                              chartType: ct,
                              curves: g.curves.map((c) => ({ ...c, chartType: ct })),
                            }));
                          }}
                        >
                          {ALL_GRAPH_TYPES.map((t) => (
                            <option key={t.id} value={t.id}>{t.label}</option>
                          ))}
                        </select>
                      </div>
                      <div className="prop-row">
                        <label className="prop-label">Publication Style Preset</label>
                        <select
                          className="select"
                          value={graph.stylePreset}
                          onChange={(e) => {
                            const presetId = e.target.value as StylePresetId;
                            const preset = STYLE_PRESETS[presetId];
                            patchGraph((g) => ({
                              ...g,
                              stylePreset: presetId,
                              style: {
                                ...g.style,
                                backgroundColor: preset.backgroundColor,
                                plotBackground: preset.plotBackground,
                                fontFamily: preset.fontFamily,
                                fontSize: preset.fontSize,
                              },
                              curves: g.curves.map((c, idx) => ({
                                ...c,
                                color: preset.palette[idx % preset.palette.length],
                                symbolFill: preset.palette[idx % preset.palette.length],
                              })),
                            }));
                          }}
                        >
                          {Object.entries(STYLE_PRESETS).map(([k, v]) => (
                            <option key={k} value={k}>{v.label}</option>
                          ))}
                        </select>
                      </div>
                      <div className="prop-row">
                        <label className="prop-label">Scientific Color Palette</label>
                        <select
                          className="select"
                          defaultValue=""
                          onChange={(e) => {
                            const pal = SCIENTIFIC_PALETTES.find((p) => p.id === e.target.value);
                            if (!pal) return;
                            patchGraph((g) => ({
                              ...g,
                              curves: g.curves.map((c, idx) => ({
                                ...c,
                                color: pal.colors[idx % pal.colors.length],
                                symbolFill: pal.colors[idx % pal.colors.length],
                              })),
                            }));
                          }}
                        >
                          <option value="" disabled>Apply journal palette...</option>
                          {SCIENTIFIC_PALETTES.map((p) => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                      </div>
                      <div className="prop-row-inline">
                        <label className="prop-label">Plot Background & WCAG Contrast</label>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <span
                            className="badge"
                            style={{
                              background: contrast.rating === 'Low' ? '#fee2e2' : '#dcfce7',
                              color: contrast.rating === 'Low' ? '#991b1b' : '#166534',
                            }}
                            title="Contrast ratio of primary curve color against plot background"
                          >
                            {contrast.ratio}:1 ({contrast.rating})
                          </span>
                          <input
                            type="color"
                            value={graph.style.plotBackground}
                            onChange={(e) => patchGraph((g) => ({ ...g, style: { ...g.style, plotBackground: e.target.value } }))}
                          />
                        </div>
                      </div>
                      <div className="prop-row">
                        <label className="prop-label">Base Font Size (pt)</label>
                        <input
                          className="input"
                          type="number"
                          min={8}
                          max={24}
                          value={graph.style.fontSize}
                          onChange={(e) => patchGraph((g) => ({ ...g, style: { ...g.style, fontSize: Number(e.target.value) || 11 } }))}
                        />
                      </div>
                      {graph.curves.some((c) => !(c.inlineX && c.inlineY) && c.workbookId && c.sheetId) && (
                        <button
                          type="button"
                          className="btn"
                          style={{ width: '100%', marginTop: 4 }}
                          onClick={() => patchGraph((g) => swapXYColumnsOnGraph(g))}
                        >
                          Swap X / Y Data Columns
                        </button>
                      )}
                    </div>

                    <div className="prop-group">
                      <h4 className="prop-group-title">Legend Box Editor</h4>
                      <div className="prop-row-inline">
                        <label className="prop-label">Show Legend</label>
                        <input
                          type="checkbox"
                          checked={graph.style.showLegend}
                          onChange={(e) => patchGraph((g) => ({ ...g, style: { ...g.style, showLegend: e.target.checked } }))}
                        />
                      </div>
                      {graph.style.showLegend && (
                        <>
                          <div className="prop-row">
                            <label className="prop-label">Legend Title</label>
                            <input
                              className="input"
                              value={graph.style.legendConfig?.title ?? ''}
                              placeholder="Optional legend heading"
                              onChange={(e) =>
                                patchGraph((g) => ({
                                  ...g,
                                  style: { ...g.style, legendConfig: { ...(g.style.legendConfig ?? {}), title: e.target.value } },
                                }))
                              }
                            />
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                            <div>
                              <label className="prop-label">Columns</label>
                              <input
                                className="input mono"
                                type="number"
                                min={1}
                                max={4}
                                value={graph.style.legendConfig?.columns ?? 1}
                                onChange={(e) =>
                                  patchGraph((g) => ({
                                    ...g,
                                    style: {
                                      ...g.style,
                                      legendConfig: { ...(g.style.legendConfig ?? {}), columns: Math.max(1, Number(e.target.value) || 1) },
                                    },
                                  }))
                                }
                              />
                            </div>
                            <div>
                              <label className="prop-label">Font Size (pt)</label>
                              <input
                                className="input mono"
                                type="number"
                                min={7}
                                max={20}
                                value={graph.style.legendConfig?.fontSize ?? Math.max(9, graph.style.fontSize - 1)}
                                onChange={(e) =>
                                  patchGraph((g) => ({
                                    ...g,
                                    style: {
                                      ...g.style,
                                      legendConfig: { ...(g.style.legendConfig ?? {}), fontSize: Number(e.target.value) || 10 },
                                    },
                                  }))
                                }
                              />
                            </div>
                          </div>
                          <div className="prop-row-inline" style={{ marginTop: 4 }}>
                            <label className="prop-label">Box Bg / Border</label>
                            <div style={{ display: 'inline-flex', gap: 6 }}>
                              <input
                                type="color"
                                value={graph.style.legendConfig?.backgroundColor ?? '#ffffff'}
                                onChange={(e) =>
                                  patchGraph((g) => ({
                                    ...g,
                                    style: { ...g.style, legendConfig: { ...(g.style.legendConfig ?? {}), backgroundColor: e.target.value } },
                                  }))
                                }
                              />
                              <input
                                type="color"
                                value={graph.style.legendConfig?.borderColor ?? '#cbd5e1'}
                                onChange={(e) =>
                                  patchGraph((g) => ({
                                    ...g,
                                    style: { ...g.style, legendConfig: { ...(g.style.legendConfig ?? {}), borderColor: e.target.value } },
                                  }))
                                }
                              />
                            </div>
                          </div>
                        </>
                      )}
                    </div>

                    <div className="prop-group">
                      <h4 className="prop-group-title">Color Bar / Scale</h4>
                      <div className="prop-row-inline">
                        <label className="prop-label">Enable Color Bar</label>
                        <input
                          type="checkbox"
                          checked={Boolean(graph.style.colorbar?.enabled)}
                          onChange={(e) => {
                            const next: ColorBarConfig = graph.style.colorbar ?? {
                              enabled: e.target.checked,
                              title: 'Z Value',
                              cmap: 'viridis',
                              reversed: false,
                              position: 'right',
                              vmin: 0,
                              vmax: 100,
                              width: 14,
                              tickDecimals: 1,
                            };
                            patchGraph((g) => ({
                              ...g,
                              style: { ...g.style, marginRight: Math.max(g.style.marginRight, 72), colorbar: { ...next, enabled: e.target.checked } },
                            }));
                          }}
                        />
                      </div>
                      {graph.style.colorbar?.enabled && (
                        <>
                          <div className="prop-row">
                            <label className="prop-label">Color Bar Title</label>
                            <input
                              className="input"
                              value={graph.style.colorbar.title}
                              onChange={(e) =>
                                patchGraph((g) => ({
                                  ...g,
                                  style: { ...g.style, colorbar: { ...g.style.colorbar!, title: e.target.value } },
                                }))
                              }
                            />
                          </div>
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 4 }}>
                            <div>
                              <label className="prop-label">Palette</label>
                              <select
                                className="select"
                                value={graph.style.colorbar.cmap}
                                onChange={(e) =>
                                  patchGraph((g) => ({
                                    ...g,
                                    style: { ...g.style, colorbar: { ...g.style.colorbar!, cmap: e.target.value as ColorBarConfig['cmap'] } },
                                  }))
                                }
                              >
                                <option value="viridis">Viridis</option>
                                <option value="plasma">Plasma</option>
                                <option value="inferno">Inferno</option>
                                <option value="coolwarm">Cool-Warm</option>
                                <option value="grayscale">Gray</option>
                              </select>
                            </div>
                            <div>
                              <label className="prop-label">Min</label>
                              <input
                                className="input mono"
                                type="number"
                                value={graph.style.colorbar.vmin ?? 0}
                                onChange={(e) =>
                                  patchGraph((g) => ({
                                    ...g,
                                    style: { ...g.style, colorbar: { ...g.style.colorbar!, vmin: Number(e.target.value) } },
                                  }))
                                }
                              />
                            </div>
                            <div>
                              <label className="prop-label">Max</label>
                              <input
                                className="input mono"
                                type="number"
                                value={graph.style.colorbar.vmax ?? 100}
                                onChange={(e) =>
                                  patchGraph((g) => ({
                                    ...g,
                                    style: { ...g.style, colorbar: { ...g.style.colorbar!, vmax: Number(e.target.value) } },
                                  }))
                                }
                              />
                            </div>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                );
              })()}

              {selectedObject.kind === 'axis' && activeAxis && (
                <div className="prop-group">
                  <h4 className="prop-group-title">Axis ({activeAxis.position})</h4>
                  <div className="prop-row">
                    <label className="prop-label">Axis Title</label>
                    <input
                      className="input"
                      value={activeAxis.title}
                      onChange={(e) =>
                        patchGraph((g) => ({
                          ...g,
                          axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, title: e.target.value } : a)),
                        }))
                      }
                    />
                  </div>
                  <div className="prop-row">
                    <label className="prop-label">Units</label>
                    <input
                      className="input"
                      value={activeAxis.units}
                      onChange={(e) =>
                        patchGraph((g) => ({
                          ...g,
                          axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, units: e.target.value } : a)),
                        }))
                      }
                    />
                  </div>
                  <div className="prop-row">
                    <label className="prop-label">Scale Type</label>
                    <select
                      className="select"
                      value={activeAxis.scale}
                      onChange={(e) =>
                        patchGraph((g) => ({
                          ...g,
                          axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, scale: e.target.value as AxisScale } : a)),
                        }))
                      }
                    >
                      <option value="linear">Linear</option>
                      <option value="log">Logarithmic (Log10)</option>
                      <option value="date">Date</option>
                      <option value="time">Time</option>
                      <option value="category">Category</option>
                    </select>
                  </div>
                  <div className="prop-row-inline">
                    <label className="prop-label">Auto Range</label>
                    <input
                      type="checkbox"
                      checked={activeAxis.autoRange}
                      onChange={(e) =>
                        patchGraph((g) => ({
                          ...g,
                          axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, autoRange: e.target.checked } : a)),
                        }))
                      }
                    />
                  </div>
                  {!activeAxis.autoRange && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 8 }}>
                      <div>
                        <label className="prop-label">Min</label>
                        <input
                          className="input mono"
                          type="number"
                          value={activeAxis.min ?? 0}
                          onChange={(e) =>
                            patchGraph((g) => ({
                              ...g,
                              axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, min: Number(e.target.value) } : a)),
                            }))
                          }
                        />
                      </div>
                      <div>
                        <label className="prop-label">Max</label>
                        <input
                          className="input mono"
                          type="number"
                          value={activeAxis.max ?? 10}
                          onChange={(e) =>
                            patchGraph((g) => ({
                              ...g,
                              axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, max: Number(e.target.value) } : a)),
                            }))
                          }
                        />
                      </div>
                    </div>
                  )}
                  <div className="prop-row-inline">
                    <label className="prop-label">Reversed Axis</label>
                    <input
                      type="checkbox"
                      checked={activeAxis.reversed}
                      onChange={(e) =>
                        patchGraph((g) => ({
                          ...g,
                          axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, reversed: e.target.checked } : a)),
                        }))
                      }
                    />
                  </div>
                  <div className="prop-row-inline">
                    <label className="prop-label">Gridlines / Minor</label>
                    <div style={{ display: 'inline-flex', gap: 8 }}>
                      <input
                        type="checkbox"
                        checked={activeAxis.gridlines}
                        onChange={(e) =>
                          patchGraph((g) => ({
                            ...g,
                            axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, gridlines: e.target.checked } : a)),
                          }))
                        }
                        title="Major gridlines"
                      />
                      <input
                        type="checkbox"
                        checked={Boolean(activeAxis.minorGridlines)}
                        onChange={(e) =>
                          patchGraph((g) => ({
                            ...g,
                            axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, minorGridlines: e.target.checked } : a)),
                          }))
                        }
                        title="Minor gridlines"
                      />
                    </div>
                  </div>
                  <div className="prop-row">
                    <label className="prop-label">Tick Format</label>
                    <select
                      className="select"
                      value={activeAxis.tickFormat}
                      onChange={(e) =>
                        patchGraph((g) => ({
                          ...g,
                          axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, tickFormat: e.target.value as TickFormat } : a)),
                        }))
                      }
                    >
                      <option value="auto">Automatic</option>
                      <option value="fixed">Fixed Decimals</option>
                      <option value="thousands">Thousands (1,000)</option>
                      <option value="scientific">Scientific (1e+x)</option>
                      <option value="engineering">Engineering (SI)</option>
                      <option value="percent">Percent (%)</option>
                    </select>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 6 }}>
                    <div>
                      <label className="prop-label">Prefix</label>
                      <input
                        className="input"
                        value={activeAxis.prefix ?? ''}
                        placeholder="$ / ~"
                        onChange={(e) =>
                          patchGraph((g) => ({
                            ...g,
                            axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, prefix: e.target.value } : a)),
                          }))
                        }
                      />
                    </div>
                    <div>
                      <label className="prop-label">Suffix</label>
                      <input
                        className="input"
                        value={activeAxis.suffix ?? ''}
                        placeholder="V / %"
                        onChange={(e) =>
                          patchGraph((g) => ({
                            ...g,
                            axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, suffix: e.target.value } : a)),
                          }))
                        }
                      />
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 6 }}>
                    <div>
                      <label className="prop-label">Tick Dir</label>
                      <select
                        className="select"
                        value={activeAxis.tickDirection ?? 'out'}
                        onChange={(e) =>
                          patchGraph((g) => ({
                            ...g,
                            axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, tickDirection: e.target.value as 'in' | 'out' | 'both' } : a)),
                          }))
                        }
                      >
                        <option value="out">Outward</option>
                        <option value="in">Inward</option>
                        <option value="both">Both</option>
                      </select>
                    </div>
                    <div>
                      <label className="prop-label">Tick Rotation (°)</label>
                      <input
                        className="input mono"
                        type="number"
                        min={-90}
                        max={90}
                        value={activeAxis.tickRotation ?? 0}
                        onChange={(e) =>
                          patchGraph((g) => ({
                            ...g,
                            axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, tickRotation: Number(e.target.value) || 0 } : a)),
                          }))
                        }
                      />
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 6, marginBottom: 6, alignItems: 'end' }}>
                    <div>
                      <label className="prop-label">Tick Len (px)</label>
                      <input
                        className="input mono"
                        type="number"
                        min={2}
                        max={14}
                        value={activeAxis.tickLength ?? 5}
                        onChange={(e) =>
                          patchGraph((g) => ({
                            ...g,
                            axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, tickLength: Number(e.target.value) || 5 } : a)),
                          }))
                        }
                      />
                    </div>
                    <div>
                      <label className="prop-label">Axis Width</label>
                      <input
                        className="input mono"
                        type="number"
                        step={0.3}
                        min={0.5}
                        max={5}
                        value={activeAxis.axisWidth ?? 1.3}
                        onChange={(e) =>
                          patchGraph((g) => ({
                            ...g,
                            axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, axisWidth: Number(e.target.value) || 1.3 } : a)),
                          }))
                        }
                      />
                    </div>
                    <input
                      type="color"
                      value={activeAxis.axisColor ?? '#1e293b'}
                      onChange={(e) =>
                        patchGraph((g) => ({
                          ...g,
                          axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, axisColor: e.target.value, tickColor: e.target.value } : a)),
                        }))
                      }
                      title="Axis Line Color"
                    />
                  </div>
                  <div className="prop-row-inline">
                    <label className="prop-label">Visual Axis Break (//)</label>
                    <input
                      type="checkbox"
                      checked={Boolean(activeAxis.axisBreak?.enabled)}
                      onChange={(e) =>
                        patchGraph((g) => ({
                          ...g,
                          axes: g.axes.map((a) =>
                            a.id === activeAxis.id
                              ? { ...a, axisBreak: { enabled: e.target.checked, start: a.axisBreak?.start ?? 0, end: a.axisBreak?.end ?? 1 } }
                              : a,
                          ),
                        }))
                      }
                    />
                  </div>
                </div>
              )}

              {selectedObject.kind === 'curve' && activeCurve && (() => {
                const curveSheet = project.workbooks
                  .find((w) => w.id === activeCurve.workbookId)
                  ?.sheets.find((s) => s.id === activeCurve.sheetId);
                return (
                  <div className="prop-group">
                    <h4 className="prop-group-title">Curve Line, Marker & Fill</h4>
                    <div className="prop-row">
                      <label className="prop-label">Series Name</label>
                      <input
                        className="input"
                        value={activeCurve.name}
                        onChange={(e) =>
                          patchGraph((g) => ({
                            ...g,
                            curves: g.curves.map((c) => (c.id === activeCurve.id ? { ...c, name: e.target.value } : c)),
                          }))
                        }
                      />
                    </div>
                    {curveSheet && !(activeCurve.inlineX && activeCurve.inlineY) && (
                      <div className="prop-row" style={{ marginBottom: 6 }}>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                          <div>
                            <label className="prop-label">X Data Column</label>
                            <select
                              aria-label="Curve X Column"
                              className="select"
                              value={activeCurve.xColId}
                              onChange={(e) => {
                                const nextXId = e.target.value;
                                const nextXCol = curveSheet.columns.find((col) => col.id === nextXId);
                                patchGraph((g) => ({
                                  ...g,
                                  axes: g.axes.map((ax) =>
                                    ax.position === 'bottom' && nextXCol
                                      ? { ...ax, title: nextXCol.name, units: nextXCol.units }
                                      : ax,
                                  ),
                                  curves: g.curves.map((c) => (c.id === activeCurve.id ? { ...c, xColId: nextXId } : c)),
                                }));
                              }}
                            >
                              {curveSheet.columns.map((col) => (
                                <option key={col.id} value={col.id}>
                                  {col.name} ({col.role})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="prop-label">Y Data Column</label>
                            <select
                              aria-label="Curve Y Column"
                              className="select"
                              value={activeCurve.yColId}
                              onChange={(e) => {
                                const nextYId = e.target.value;
                                const nextYCol = curveSheet.columns.find((col) => col.id === nextYId);
                                patchGraph((g) => ({
                                  ...g,
                                  axes: g.axes.map((ax) =>
                                    ax.position === 'left' && nextYCol
                                      ? { ...ax, title: nextYCol.name, units: nextYCol.units }
                                      : ax,
                                  ),
                                  curves: g.curves.map((c) =>
                                    c.id === activeCurve.id
                                      ? { ...c, yColId: nextYId, name: nextYCol?.name || c.name }
                                      : c,
                                  ),
                                }));
                              }}
                            >
                              {curveSheet.columns.map((col) => (
                                <option key={col.id} value={col.id}>
                                  {col.name} ({col.role})
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn"
                          style={{ marginTop: 6, width: '100%' }}
                          onClick={() => patchGraph((g) => swapXYColumnsOnGraph(g, activeCurve.id))}
                        >
                          Swap X / Y Columns
                        </button>
                      </div>
                    )}
                    {graph.axes.some((a) => a.position === 'right') && (
                      <div className="prop-row">
                        <label className="prop-label">Y Axis Assignment</label>
                        <select
                          className="select"
                          value={activeCurve.yAxisId ?? ''}
                          onChange={(e) =>
                            patchGraph((g) => ({
                              ...g,
                              curves: g.curves.map((c) =>
                                c.id === activeCurve.id ? { ...c, yAxisId: e.target.value || undefined } : c,
                              ),
                            }))
                          }
                        >
                          <option value="">Primary Left Y Axis</option>
                          {graph.axes
                            .filter((a) => a.position === 'right')
                            .map((ra) => (
                              <option key={ra.id} value={ra.id}>
                                Secondary Right Y ({ra.title || 'Right'})
                              </option>
                            ))}
                        </select>
                      </div>
                    )}
                    <div className="prop-row-inline">
                      <label className="prop-label">Stroke & Marker Color</label>
                      <input
                        type="color"
                        value={activeCurve.color}
                        onChange={(e) =>
                          patchGraph((g) => ({
                            ...g,
                            curves: g.curves.map((c) =>
                              c.id === activeCurve.id ? { ...c, color: e.target.value, symbolFill: e.target.value } : c,
                            ),
                          }))
                        }
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <div>
                        <label className="prop-label">Line Pattern</label>
                        <select
                          className="select"
                          value={activeCurve.linePattern}
                          onChange={(e) =>
                            patchGraph((g) => ({
                              ...g,
                              curves: g.curves.map((c) => (c.id === activeCurve.id ? { ...c, linePattern: e.target.value as LinePattern } : c)),
                            }))
                          }
                        >
                          <option value="solid">Solid</option>
                          <option value="dashed">Dashed</option>
                          <option value="dotted">Dotted</option>
                          <option value="dashdot">Dash-Dot</option>
                          <option value="none">No Line</option>
                        </select>
                      </div>
                      <div>
                        <label className="prop-label">Width (px)</label>
                        <input
                          className="input mono"
                          type="number"
                          step={0.5}
                          min={0.5}
                          max={8}
                          value={activeCurve.lineWidth}
                          onChange={(e) =>
                            patchGraph((g) => ({
                              ...g,
                              curves: g.curves.map((c) => (c.id === activeCurve.id ? { ...c, lineWidth: Number(e.target.value) || 1.5 } : c)),
                            }))
                          }
                        />
                      </div>
                    </div>
                    <div className="prop-row" style={{ marginTop: 4 }}>
                      <label className="prop-label">Custom Dash (e.g. 6,3,2,3)</label>
                      <input
                        className="input mono"
                        value={activeCurve.customDash ?? ''}
                        placeholder="Optional px array"
                        onChange={(e) =>
                          patchGraph((g) => ({
                            ...g,
                            curves: g.curves.map((c) => (c.id === activeCurve.id ? { ...c, customDash: e.target.value } : c)),
                          }))
                        }
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                      <div>
                        <label className="prop-label">Symbol Shape</label>
                        <select
                          className="select"
                          value={activeCurve.symbol}
                          onChange={(e) =>
                            patchGraph((g) => ({
                              ...g,
                              curves: g.curves.map((c) => (c.id === activeCurve.id ? { ...c, symbol: e.target.value as SymbolShape } : c)),
                            }))
                          }
                        >
                          <option value="none">None</option>
                          <option value="circle">Circle</option>
                          <option value="square">Square</option>
                          <option value="triangle">Triangle</option>
                          <option value="diamond">Diamond</option>
                          <option value="star">Star</option>
                          <option value="hexagon">Hexagon</option>
                          <option value="cross">Cross</option>
                          <option value="plus">Plus</option>
                        </select>
                      </div>
                      <div>
                        <label className="prop-label">Step / Size</label>
                        <div style={{ display: 'flex', gap: 4 }}>
                          <input
                            className="input mono"
                            type="number"
                            min={1}
                            max={50}
                            value={activeCurve.symbolSpacing ?? 1}
                            title="Draw every Nth marker"
                            onChange={(e) =>
                              patchGraph((g) => ({
                                ...g,
                                curves: g.curves.map((c) =>
                                  c.id === activeCurve.id ? { ...c, symbolSpacing: Math.max(1, Number(e.target.value) || 1) } : c,
                                ),
                              }))
                            }
                          />
                          <input
                            className="input mono"
                            type="number"
                            min={2}
                            max={16}
                            value={activeCurve.symbolSize}
                            title="Marker radius (px)"
                            onChange={(e) =>
                              patchGraph((g) => ({
                                ...g,
                                curves: g.curves.map((c) =>
                                  c.id === activeCurve.id ? { ...c, symbolSize: Math.max(2, Number(e.target.value) || 4) } : c,
                                ),
                              }))
                            }
                          />
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: 6, marginTop: 6, alignItems: 'end' }}>
                      <div>
                        <label className="prop-label">Fill Under Curve</label>
                        <select
                          className="select"
                          value={activeCurve.fillTo ?? 'none'}
                          onChange={(e) =>
                            patchGraph((g) => ({
                              ...g,
                              curves: g.curves.map((c) =>
                                c.id === activeCurve.id
                                  ? { ...c, fillTo: e.target.value as NonNullable<typeof c.fillTo> }
                                  : c,
                              ),
                            }))
                          }
                        >
                          <option value="none">None</option>
                          <option value="zero">To Y = 0</option>
                          <option value="bottom">To Bottom Axis</option>
                          <option value="top">To Top Axis</option>
                          <option value="value">To Custom Baseline</option>
                        </select>
                      </div>
                      <input
                        type="color"
                        value={activeCurve.fillColor ?? activeCurve.color}
                        onChange={(e) =>
                          patchGraph((g) => ({
                            ...g,
                            curves: g.curves.map((c) => (c.id === activeCurve.id ? { ...c, fillColor: e.target.value } : c)),
                          }))
                        }
                        title="Area Fill Color"
                      />
                    </div>
                    {activeCurve.fillTo === 'value' && (
                      <div className="prop-row" style={{ marginTop: 4 }}>
                        <label className="prop-label">Fill Baseline Value</label>
                        <input
                          className="input mono"
                          type="number"
                          step="any"
                          value={activeCurve.fillValue ?? 0}
                          onChange={(e) =>
                            patchGraph((g) => ({
                              ...g,
                              curves: g.curves.map((c) =>
                                c.id === activeCurve.id ? { ...c, fillValue: Number(e.target.value) || 0 } : c,
                              ),
                            }))
                          }
                        />
                      </div>
                    )}
                    <div className="prop-row" style={{ marginTop: 6 }}>
                      <label className="prop-label">Error Bar Mode</label>
                      <select
                        className="select"
                        value={activeCurve.errorBar.mode}
                        onChange={(e) =>
                          patchGraph((g) => ({
                            ...g,
                            curves: g.curves.map((c) =>
                              c.id === activeCurve.id
                                ? { ...c, errorBar: { ...c.errorBar, mode: e.target.value as typeof activeCurve.errorBar.mode } }
                                : c,
                            ),
                          }))
                        }
                      >
                        <option value="none">None</option>
                        <option value="column">From Error Column</option>
                        <option value="stddev">Sample Std Dev</option>
                        <option value="stderr">Standard Error (SEM)</option>
                        <option value="ci95">95% Confidence Interval</option>
                        <option value="percent">Fixed Percentage (5%)</option>
                      </select>
                    </div>
                    {activeCurve.errorBar.mode === 'column' && curveSheet && (
                      <div className="prop-row">
                        <label className="prop-label">Lower Asymmetric Error Column</label>
                        <select
                          className="select"
                          value={activeCurve.yErrLowColId ?? ''}
                          onChange={(e) =>
                            patchGraph((g) => ({
                              ...g,
                              curves: g.curves.map((c) =>
                                c.id === activeCurve.id ? { ...c, yErrLowColId: e.target.value || undefined } : c,
                              ),
                            }))
                          }
                        >
                          <option value="">Symmetric (Same as Upper)</option>
                          {curveSheet.columns.map((col) => (
                            <option key={col.id} value={col.id}>{col.name}</option>
                          ))}
                        </select>
                      </div>
                    )}
                    <div className="prop-row-inline" style={{ marginTop: 4 }}>
                      <label className="prop-label">Include in Legend</label>
                      <input
                        type="checkbox"
                        checked={activeCurve.showInLegend !== false}
                        onChange={(e) =>
                          patchGraph((g) => ({
                            ...g,
                            curves: g.curves.map((c) =>
                              c.id === activeCurve.id ? { ...c, showInLegend: e.target.checked } : c,
                            ),
                          }))
                        }
                      />
                    </div>
                  </div>
                );
              })()}

              {selectedObject.kind === 'annotation' && (() => {
                const ann = graph.annotations.find((a) => a.id === selectedObject.annotationId);
                if (!ann) return null;
                const patchAnn = (patch: Partial<typeof ann>) =>
                  patchGraph((g) => ({
                    ...g,
                    annotations: g.annotations.map((a) => (a.id === ann.id ? { ...a, ...patch } : a)),
                  }));
                return (
                  <div className="prop-group">
                    <h4 className="prop-group-title">Annotation ({ann.type})</h4>
                    {(ann.type === 'text' || ann.type === 'callout' || ann.type === 'bracket') && (
                      <>
                        <div className="prop-row">
                          <label className="prop-label">Label / Math (TeX ^_ supported)</label>
                          <input className="input" value={ann.text ?? ''} onChange={(e) => patchAnn({ text: e.target.value })} />
                        </div>
                        <div style={{ display: 'flex', gap: 4, marginBottom: 6 }}>
                          <button className={`btn ${ann.bold ?? true ? 'btn-primary' : ''}`} style={{ flex: 1 }} onClick={() => patchAnn({ bold: !(ann.bold ?? true) })}>B</button>
                          <button className={`btn ${ann.italic ? 'btn-primary' : ''}`} style={{ flex: 1 }} onClick={() => patchAnn({ italic: !ann.italic })}>I</button>
                          <button className={`btn ${ann.underline ? 'btn-primary' : ''}`} style={{ flex: 1 }} onClick={() => patchAnn({ underline: !ann.underline })}>U</button>
                          <input
                            className="input mono"
                            type="number"
                            min={7}
                            max={40}
                            style={{ width: 54 }}
                            value={ann.fontSize ?? graph.style.fontSize}
                            onChange={(e) => patchAnn({ fontSize: Number(e.target.value) || 12 })}
                          />
                        </div>
                      </>
                    )}
                    <div className="prop-row-inline">
                      <label className="prop-label">Color / Fill</label>
                      <div style={{ display: 'inline-flex', gap: 6 }}>
                        <input type="color" value={ann.color} onChange={(e) => patchAnn({ color: e.target.value })} />
                        <input type="color" value={ann.fillColor ?? '#ffffff'} onChange={(e) => patchAnn({ fillColor: e.target.value })} />
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 4 }}>
                      <div>
                        <label className="prop-label">Rotation (°)</label>
                        <input className="input mono" type="number" value={ann.rotation ?? 0} onChange={(e) => patchAnn({ rotation: Number(e.target.value) || 0 })} />
                      </div>
                      <div>
                        <label className="prop-label">Opacity</label>
                        <input className="input mono" type="number" step={0.1} min={0.1} max={1} value={ann.opacity ?? 1} onChange={(e) => patchAnn({ opacity: Number(e.target.value) || 1 })} />
                      </div>
                    </div>
                    <div className="prop-row-inline" style={{ marginTop: 4 }}>
                      <label className="prop-label">Lock Position</label>
                      <input type="checkbox" checked={Boolean(ann.locked)} onChange={(e) => patchAnn({ locked: e.target.checked })} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 6 }}>
                      <div>
                        <label className="prop-label">X</label>
                        <input className="input mono" type="number" step="any" value={ann.x} disabled={Boolean(ann.locked)} onChange={(e) => patchAnn({ x: Number(e.target.value) || 0 })} />
                      </div>
                      <div>
                        <label className="prop-label">Y</label>
                        <input className="input mono" type="number" step="any" value={ann.y} disabled={Boolean(ann.locked)} onChange={(e) => patchAnn({ y: Number(e.target.value) || 0 })} />
                      </div>
                    </div>
                    <button
                      className="btn btn-danger"
                      style={{ marginTop: 8, width: '100%' }}
                      onClick={() => {
                        patchGraph((g) => ({ ...g, annotations: g.annotations.filter((a) => a.id !== ann.id) }));
                        setSelectedObject(null);
                      }}
                    >
                      Delete Annotation
                    </button>
                  </div>
                );
              })()}
            </div>
          );
        })()}

        {selectedObject?.kind === 'figure' && (() => {
          const fig = project.figures.find((f) => f.id === selectedObject.figureId);
          if (!fig) return null;
          const item = selectedObject.itemId ? fig.items.find((it) => it.id === selectedObject.itemId) : undefined;
          const patchFig = (fn: (f: FigureDocument) => FigureDocument) =>
            updateProject((p) => ({
              ...p,
              figures: p.figures.map((f) => (f.id === fig.id ? fn(f) : f)),
            }));
          const patchItem = (patch: Partial<NonNullable<typeof item>>) => {
            if (!item) return;
            patchFig((f) => ({
              ...f,
              items: f.items.map((it) => (it.id === item.id ? { ...it, ...patch } : it)),
            }));
          };
          return (
            <div>
              <div className="prop-group">
                <h4 className="prop-group-title">Figure Page Style</h4>
                <div className="prop-row-inline">
                  <label className="prop-label">Page Bg / Border</label>
                  <div style={{ display: 'inline-flex', gap: 6 }}>
                    <input type="color" value={fig.backgroundColor} onChange={(e) => patchFig((f) => ({ ...f, backgroundColor: e.target.value }))} />
                    <input type="color" value={fig.borderColor ?? '#cbd5e1'} onChange={(e) => patchFig((f) => ({ ...f, borderColor: e.target.value }))} />
                  </div>
                </div>
              </div>
              {item && (
                <div className="prop-group">
                  <h4 className="prop-group-title">Figure Object ({item.type})</h4>
                  <div className="prop-row">
                    <label className="prop-label">Object Name</label>
                    <input className="input" value={item.name ?? ''} onChange={(e) => patchItem({ name: e.target.value })} />
                  </div>
                  {(item.type === 'text' || item.type === 'label' || item.type === 'bracket' || item.type === 'colorbar') && (
                    <div className="prop-row">
                      <label className="prop-label">Text Content</label>
                      <input className="input" value={item.text ?? ''} onChange={(e) => patchItem({ text: e.target.value })} />
                    </div>
                  )}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    <div>
                      <label className="prop-label">X (px)</label>
                      <input className="input mono" type="number" disabled={Boolean(item.locked)} value={item.x} onChange={(e) => patchItem({ x: Number(e.target.value) || 0 })} />
                    </div>
                    <div>
                      <label className="prop-label">Y (px)</label>
                      <input className="input mono" type="number" disabled={Boolean(item.locked)} value={item.y} onChange={(e) => patchItem({ y: Number(e.target.value) || 0 })} />
                    </div>
                    <div>
                      <label className="prop-label">Width (px)</label>
                      <input className="input mono" type="number" disabled={Boolean(item.locked)} min={12} value={item.width} onChange={(e) => patchItem({ width: Math.max(12, Number(e.target.value) || 12) })} />
                    </div>
                    <div>
                      <label className="prop-label">Height (px)</label>
                      <input className="input mono" type="number" disabled={Boolean(item.locked)} min={12} value={item.height} onChange={(e) => patchItem({ height: Math.max(12, Number(e.target.value) || 12) })} />
                    </div>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 6 }}>
                    <div>
                      <label className="prop-label">Rotation (°)</label>
                      <input className="input mono" type="number" value={item.rotation ?? 0} onChange={(e) => patchItem({ rotation: Number(e.target.value) || 0 })} />
                    </div>
                    <div>
                      <label className="prop-label">Opacity</label>
                      <input className="input mono" type="number" step={0.1} min={0.1} max={1} value={item.opacity ?? 1} onChange={(e) => patchItem({ opacity: Number(e.target.value) || 1 })} />
                    </div>
                  </div>
                  {item.type === 'graph' && (
                    <div className="prop-row-inline" style={{ marginTop: 6 }}>
                      <label className="prop-label">Panel Bg / Border</label>
                      <div style={{ display: 'inline-flex', gap: 6 }}>
                        <input type="color" value={item.panelBackground ?? '#ffffff'} onChange={(e) => patchItem({ panelBackground: e.target.value })} />
                        <input type="color" value={item.borderColor ?? '#cbd5e1'} onChange={(e) => patchItem({ borderColor: e.target.value })} />
                      </div>
                    </div>
                  )}
                  {item.type === 'scalebar' && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 6 }}>
                      <div>
                        <label className="prop-label">Length</label>
                        <input className="input mono" type="number" value={item.scaleLength ?? 100} onChange={(e) => patchItem({ scaleLength: Number(e.target.value) || 1 })} />
                      </div>
                      <div>
                        <label className="prop-label">Units</label>
                        <input className="input" value={item.scaleUnits ?? 'µm'} onChange={(e) => patchItem({ scaleUnits: e.target.value })} />
                      </div>
                    </div>
                  )}
                  <div className="prop-row-inline" style={{ marginTop: 6 }}>
                    <label className="prop-label">Lock Item</label>
                    <input type="checkbox" checked={Boolean(item.locked)} onChange={(e) => patchItem({ locked: e.target.checked })} />
                  </div>
                </div>
              )}
            </div>
          );
        })()}

        {selectedObject?.kind === 'matrix' && (() => {
          const mat = project.matrices.find((m) => m.id === selectedObject.matrixId);
          if (!mat) return null;
          const patchMat = (patch: Partial<typeof mat>) =>
            updateProject((p) => ({
              ...p,
              matrices: p.matrices.map((m) => (m.id === mat.id ? { ...m, ...patch } : m)),
            }));
          return (
            <div className="prop-group">
              <h4 className="prop-group-title">Matrix Properties</h4>
              <div className="prop-row">
                <label className="prop-label">Colormap</label>
                <select className="select" value={mat.colormap} onChange={(e) => patchMat({ colormap: e.target.value as typeof mat.colormap })}>
                  <option value="viridis">Viridis</option>
                  <option value="coolwarm">Cool-Warm</option>
                  <option value="grayscale">Grayscale</option>
                </select>
              </div>
              <div className="prop-row">
                <label className="prop-label">Z Units</label>
                <input className="input" value={mat.zUnits} onChange={(e) => patchMat({ zUnits: e.target.value })} />
              </div>
            </div>
          );
        })()}

        {selectedObject?.kind === 'image' && (() => {
          const img = project.images.find((i) => i.id === selectedObject.imageId);
          if (!img) return null;
          const patchImg = (patch: Partial<typeof img>) =>
            updateProject((p) => ({
              ...p,
              images: p.images.map((i) => (i.id === img.id ? { ...i, ...patch } : i)),
            }));
          return (
            <div className="prop-group">
              <h4 className="prop-group-title">Image Calibration</h4>
              <div className="prop-row">
                <label className="prop-label">Pixels per Physical Unit</label>
                <input
                  className="input mono"
                  type="number"
                  min={0.001}
                  step={0.1}
                  value={img.pixelsPerUnit}
                  onChange={(e) => patchImg({ pixelsPerUnit: Math.max(0.0001, Number(e.target.value) || 1) })}
                />
              </div>
              <div className="prop-row">
                <label className="prop-label">Physical Unit Name</label>
                <input className="input" value={img.unitName} onChange={(e) => patchImg({ unitName: e.target.value })} />
              </div>
            </div>
          );
        })()}
      </div>
    </aside>
  );
};
