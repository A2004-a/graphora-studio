import React from 'react';
import type {
  AxisScale,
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

              {selectedObject.kind === 'graph' && (
                <div className="prop-group">
                  <h4 className="prop-group-title">Graph Style & Layout</h4>
                  <div className="prop-row">
                    <label className="prop-label">Graph Title</label>
                    <input className="input" value={graph.title} onChange={(e) => patchGraph((g) => ({ ...g, title: e.target.value }))} />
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
                  <div className="prop-row-inline">
                    <label className="prop-label">Show Legend</label>
                    <input
                      type="checkbox"
                      checked={graph.style.showLegend}
                      onChange={(e) => patchGraph((g) => ({ ...g, style: { ...g.style, showLegend: e.target.checked } }))}
                    />
                  </div>
                  <div className="prop-row">
                    <label className="prop-label">Font Size (pt)</label>
                    <input
                      className="input"
                      type="number"
                      min={8}
                      max={24}
                      value={graph.style.fontSize}
                      onChange={(e) => patchGraph((g) => ({ ...g, style: { ...g.style, fontSize: Number(e.target.value) || 11 } }))}
                    />
                  </div>
                </div>
              )}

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
                    <label className="prop-label">Gridlines</label>
                    <input
                      type="checkbox"
                      checked={activeAxis.gridlines}
                      onChange={(e) =>
                        patchGraph((g) => ({
                          ...g,
                          axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, gridlines: e.target.checked } : a)),
                        }))
                      }
                    />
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
                      <option value="scientific">Scientific (1e+x)</option>
                      <option value="engineering">Engineering (SI)</option>
                      <option value="percent">Percent (%)</option>
                    </select>
                  </div>
                  <div className="prop-row-inline">
                    <label className="prop-label">Minor Gridlines</label>
                    <input
                      type="checkbox"
                      checked={Boolean(activeAxis.minorGridlines)}
                      onChange={(e) =>
                        patchGraph((g) => ({
                          ...g,
                          axes: g.axes.map((a) => (a.id === activeAxis.id ? { ...a, minorGridlines: e.target.checked } : a)),
                        }))
                      }
                    />
                  </div>
                  <div className="prop-row">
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

              {selectedObject.kind === 'curve' && activeCurve && (
                <div className="prop-group">
                  <h4 className="prop-group-title">Curve Styling</h4>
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
                    <label className="prop-label">Color</label>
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
                  <div className="prop-row">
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
                  <div className="prop-row">
                    <label className="prop-label">Line Width (px)</label>
                    <input
                      className="input"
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
                  <div className="prop-row">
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
                      <option value="cross">Cross</option>
                      <option value="plus">Plus</option>
                    </select>
                  </div>
                  <div className="prop-row">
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
                </div>
              )}

              {selectedObject.kind === 'annotation' && (() => {
                const ann = graph.annotations.find((a) => a.id === selectedObject.annotationId);
                if (!ann) return null;
                return (
                  <div className="prop-group">
                    <h4 className="prop-group-title">Annotation</h4>
                    {ann.type === 'text' && (
                      <div className="prop-row">
                        <label className="prop-label">Text</label>
                        <input
                          className="input"
                          value={ann.text ?? ''}
                          onChange={(e) =>
                            patchGraph((g) => ({
                              ...g,
                              annotations: g.annotations.map((a) => (a.id === ann.id ? { ...a, text: e.target.value } : a)),
                            }))
                          }
                        />
                      </div>
                    )}
                    <div className="prop-row-inline">
                      <label className="prop-label">Color</label>
                      <input
                        type="color"
                        value={ann.color}
                        onChange={(e) =>
                          patchGraph((g) => ({
                            ...g,
                            annotations: g.annotations.map((a) => (a.id === ann.id ? { ...a, color: e.target.value } : a)),
                          }))
                        }
                      />
                    </div>
                    <div className="prop-row-inline">
                      <label className="prop-label">Lock Position</label>
                      <input
                        type="checkbox"
                        checked={Boolean(ann.locked)}
                        onChange={(e) =>
                          patchGraph((g) => ({
                            ...g,
                            annotations: g.annotations.map((a) => (a.id === ann.id ? { ...a, locked: e.target.checked } : a)),
                          }))
                        }
                      />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginTop: 6 }}>
                      <div>
                        <label className="prop-label">X</label>
                        <input
                          className="input mono"
                          type="number"
                          step="any"
                          value={ann.x}
                          disabled={Boolean(ann.locked)}
                          onChange={(e) =>
                            patchGraph((g) => ({
                              ...g,
                              annotations: g.annotations.map((a) => (a.id === ann.id ? { ...a, x: Number(e.target.value) || 0 } : a)),
                            }))
                          }
                        />
                      </div>
                      <div>
                        <label className="prop-label">Y</label>
                        <input
                          className="input mono"
                          type="number"
                          step="any"
                          value={ann.y}
                          disabled={Boolean(ann.locked)}
                          onChange={(e) =>
                            patchGraph((g) => ({
                              ...g,
                              annotations: g.annotations.map((a) => (a.id === ann.id ? { ...a, y: Number(e.target.value) || 0 } : a)),
                            }))
                          }
                        />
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
