import React, { useEffect, useState } from 'react';
import { Download, Grid, Plus, Trash2 } from 'lucide-react';
import type { FigureDocument, FigureItem } from '../../types/project';
import { useAppStore } from '../../store/useAppStore';

interface Props {
  figure: FigureDocument;
  onExportFigure: () => void;
}

export const FigureStudioView: React.FC<Props> = ({ figure, onExportFigure }) => {
  const { project, updateProject, selectedObject, setSelectedObject } = useAppStore();
  const [dragInfo, setDragInfo] = useState<{ itemId: string; startX: number; startY: number; origX: number; origY: number } | null>(null);
  const [selectedGraphToAdd, setSelectedGraphToAdd] = useState<string>(project.graphs[0]?.id ?? '');

  useEffect(() => {
    if ((!selectedGraphToAdd || !project.graphs.some((g) => g.id === selectedGraphToAdd)) && project.graphs[0]) {
      setSelectedGraphToAdd(project.graphs[0].id);
    }
  }, [project.graphs, selectedGraphToAdd]);

  const mutateFigure = (fn: (f: FigureDocument) => FigureDocument, recordUndo = true) => {
    updateProject(
      (p) => ({
        ...p,
        figures: p.figures.map((ff) => (ff.id === figure.id ? fn(ff) : ff)),
      }),
      recordUndo,
    );
  };

  const addGraphPanel = () => {
    if (!selectedGraphToAdd) return;
    const count = figure.items.filter((i) => i.type === 'graph').length;
    const col = count % 2;
    const row = Math.floor(count / 2);
    const panel: FigureItem = {
      id: `fig-item-${crypto.randomUUID().slice(0, 6)}`,
      type: 'graph',
      graphId: selectedGraphToAdd,
      x: 36 + col * 460,
      y: 36 + row * 310,
      width: 430,
      height: 280,
      zIndex: figure.items.length + 1,
    };
    const label: FigureItem = {
      id: `fig-lbl-${crypto.randomUUID().slice(0, 6)}`,
      type: 'label',
      text: String.fromCharCode(65 + count),
      x: panel.x + 8,
      y: panel.y + 4,
      width: 30,
      height: 24,
      zIndex: figure.items.length + 2,
      fontSize: 16,
      color: '#0f172a',
    };
    mutateFigure((f) => ({ ...f, items: [...f.items, panel, label] }));
  };

  const autoArrangeGrid = () => {
    const graphs = figure.items.filter((i) => i.type === 'graph');
    if (!graphs.length) return;
    const cols = graphs.length <= 1 ? 1 : 2;
    const pad = 32;
    const panelW = (figure.width - pad * (cols + 1)) / cols;
    const rows = Math.ceil(graphs.length / cols);
    const panelH = (figure.height - pad * (rows + 1)) / rows;
    const newPositions = new Map<string, { x: number; y: number }>();
    graphs.forEach((g, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      newPositions.set(g.id, {
        x: Math.round(pad + c * (panelW + pad)),
        y: Math.round(pad + r * (panelH + pad)),
      });
    });
    const labels = figure.items.filter((i) => i.type === 'label');
    mutateFigure((f) => ({
      ...f,
      items: f.items.map((item) => {
        if (item.type === 'graph') {
          const pos = newPositions.get(item.id);
          return pos
            ? {
                ...item,
                x: pos.x,
                y: pos.y,
                width: Math.round(panelW),
                height: Math.round(panelH),
              }
            : item;
        }
        if (item.type === 'label') {
          const lIdx = labels.findIndex((l) => l.id === item.id);
          const pairedGraph = graphs[lIdx];
          const pos = pairedGraph ? newPositions.get(pairedGraph.id) : undefined;
          return pos ? { ...item, x: pos.x + 8, y: pos.y + 4 } : item;
        }
        return item;
      }),
    }));
  };

  const activeItemId = selectedObject?.kind === 'figure' && selectedObject.figureId === figure.id ? selectedObject.itemId : undefined;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '6px 10px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-panel)',
          flexWrap: 'wrap',
        }}
      >
        <select
          className="select"
          style={{ width: 200, height: 28 }}
          value={selectedGraphToAdd}
          onChange={(e) => setSelectedGraphToAdd(e.target.value)}
        >
          {project.graphs.length === 0 ? (
            <option value="">No graphs created yet</option>
          ) : (
            project.graphs.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))
          )}
        </select>
        <button className="btn" disabled={!selectedGraphToAdd} onClick={addGraphPanel}>
          <Plus size={13} /> Add Graph Panel
        </button>
        <button
          className="btn"
          onClick={() =>
            mutateFigure((f) => ({
              ...f,
              items: [
                ...f.items,
                {
                  id: `fig-txt-${crypto.randomUUID().slice(0, 6)}`,
                  type: 'text',
                  text: 'Figure Caption / Note',
                  x: 40,
                  y: figure.height - 40,
                  width: 320,
                  height: 28,
                  zIndex: f.items.length + 1,
                  fontSize: 13,
                  color: '#0f172a',
                },
              ],
            }))
          }
        >
          + Caption
        </button>
        <button className="btn" onClick={autoArrangeGrid}>
          <Grid size={13} /> Auto-Grid Layout
        </button>
        {activeItemId && (
          <button
            className="btn btn-danger"
            onClick={() =>
              mutateFigure((f) => ({ ...f, items: f.items.filter((i) => i.id !== activeItemId) }))
            }
          >
            <Trash2 size={13} /> Remove Item
          </button>
        )}
        <button className="btn btn-primary" style={{ marginLeft: 'auto' }} onClick={onExportFigure}>
          <Download size={13} /> Export Multi-Panel Figure
        </button>
      </div>

      <div
        style={{
          flex: 1,
          overflow: 'auto',
          background: 'var(--bg-app)',
          padding: 24,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'flex-start',
        }}
      >
        <div
          style={{
            position: 'relative',
            width: figure.width,
            height: figure.height,
            background: figure.backgroundColor,
            border: '1px solid var(--border-strong)',
            boxShadow: 'var(--shadow-md)',
            flexShrink: 0,
          }}
          onMouseMove={(e) => {
            if (!dragInfo) return;
            const dx = e.clientX - dragInfo.startX;
            const dy = e.clientY - dragInfo.startY;
            mutateFigure(
              (f) => ({
                ...f,
                items: f.items.map((it) =>
                  it.id === dragInfo.itemId ? { ...it, x: Math.max(0, dragInfo.origX + dx), y: Math.max(0, dragInfo.origY + dy) } : it,
                ),
              }),
              false,
            );
          }}
          onMouseUp={() => setDragInfo(null)}
        >
          {figure.items.map((item) => {
            const linkedGraph = item.graphId ? project.graphs.find((g) => g.id === item.graphId) : undefined;
            const isSel = activeItemId === item.id;
            return (
              <div
                key={item.id}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  setSelectedObject({ kind: 'figure', figureId: figure.id, itemId: item.id });
                  setDragInfo({
                    itemId: item.id,
                    startX: e.clientX,
                    startY: e.clientY,
                    origX: item.x,
                    origY: item.y,
                  });
                }}
                style={{
                  position: 'absolute',
                  left: item.x,
                  top: item.y,
                  width: item.width,
                  height: item.height,
                  zIndex: item.zIndex,
                  border: isSel ? '2px solid var(--accent)' : item.type === 'graph' ? '1px solid #cbd5e1' : 'none',
                  background: item.type === 'graph' ? '#ffffff' : 'transparent',
                  cursor: 'move',
                  padding: item.type === 'graph' ? 8 : 2,
                  color: '#0f172a',
                  userSelect: 'none',
                }}
              >
                {item.type === 'graph' && (
                  <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                    <div style={{ fontSize: 12, fontWeight: 700, textAlign: 'center', marginBottom: 4 }}>
                      {linkedGraph?.title || linkedGraph?.name || 'Missing Graph'}
                    </div>
                    <div
                      style={{
                        flex: 1,
                        border: '1px solid #94a3b8',
                        position: 'relative',
                        overflow: 'hidden',
                        background: linkedGraph?.style.plotBackground ?? '#ffffff',
                      }}
                    >
                      {linkedGraph ? (
                        <svg viewBox="0 0 320 180" style={{ width: '100%', height: '100%', display: 'block' }}>
                          <line x1={32} y1={14} x2={32} y2={152} stroke="#334155" strokeWidth={1.2} />
                          <line x1={32} y1={152} x2={304} y2={152} stroke="#334155" strokeWidth={1.2} />
                          {(() => {
                            const seriesData = linkedGraph.curves
                              .filter((c) => c.visible)
                              .map((c) => {
                                let xs: number[] = [];
                                let ys: number[] = [];
                                if (c.inlineX && c.inlineY) {
                                  xs = c.inlineX.filter((v): v is number => typeof v === 'number');
                                  ys = c.inlineY.filter((v): v is number => typeof v === 'number');
                                } else {
                                  const wb = project.workbooks.find((w) => w.id === c.workbookId);
                                  const sh = wb?.sheets.find((s) => s.id === c.sheetId);
                                  const xc = sh?.columns.find((col) => col.id === c.xColId);
                                  const yc = sh?.columns.find((col) => col.id === c.yColId);
                                  if (sh && yc) {
                                    for (let i = 0; i < sh.rowCount; i += 1) {
                                      const xv = Number(xc ? xc.values[i] : i);
                                      const yv = Number(yc.values[i]);
                                      if (Number.isFinite(xv) && Number.isFinite(yv)) {
                                        xs.push(xv);
                                        ys.push(yv);
                                      }
                                    }
                                  }
                                }
                                return { c, xs, ys };
                              });
                            const allX = seriesData.flatMap((s) => s.xs);
                            const allY = seriesData.flatMap((s) => s.ys);
                            const xmin = allX.length ? Math.min(...allX) : 0;
                            const xmax = allX.length ? Math.max(...allX) : 1;
                            const ymin = allY.length ? Math.min(...allY) : 0;
                            const ymax = allY.length ? Math.max(...allY) : 1;
                            const mx = (v: number) => 36 + ((v - xmin) / Math.max(xmax - xmin, 1e-9)) * 260;
                            const my = (v: number) => 146 - ((v - ymin) / Math.max(ymax - ymin, 1e-9)) * 124;
                            const ct = linkedGraph.chartType;
                            const linkedMat = linkedGraph.matrixId ? project.matrices.find((m) => m.id === linkedGraph.matrixId) : undefined;
                            if (linkedMat && (ct === 'heatmap' || ct === 'contour' || ct === 'surface3d')) {
                              const flat = linkedMat.data.flat().filter(Number.isFinite);
                              const z0 = Math.min(...flat);
                              const sp = Math.max(Math.max(...flat) - z0, 1e-9);
                              const nr = Math.min(linkedMat.data.length, 16);
                              const nc = Math.min(linkedMat.data[0]?.length ?? 1, 16);
                              return Array.from({ length: nr }, (_, r) =>
                                Array.from({ length: nc }, (_, c) => {
                                  const t = (linkedMat.data[Math.floor((r / nr) * linkedMat.data.length)][Math.floor((c / nc) * (linkedMat.data[0]?.length ?? 1))] - z0) / sp;
                                  const gCol = Math.round(40 + t * 195);
                                  return (
                                    <rect
                                      key={`${r}-${c}`}
                                      x={34 + (c / nc) * 266}
                                      y={16 + (r / nr) * 134}
                                      width={Math.ceil(266 / nc)}
                                      height={Math.ceil(134 / nr)}
                                      fill={`rgb(${Math.round(68 + 185 * t)}, ${gCol}, ${Math.round(180 - 90 * t)})`}
                                    />
                                  );
                                }),
                              );
                            }
                            if (ct === 'bar' || ct === 'column' || ct === 'stacked_bar' || ct === 'grouped_bar') {
                              return seriesData.map((s) =>
                                s.ys.slice(0, 24).map((yv, i) => {
                                  const bw = Math.max(4, 240 / Math.max(s.ys.length, 1) - 2);
                                  const bh = Math.max(2, 146 - my(yv));
                                  return <rect key={`${s.c.id}-${i}`} x={38 + (i / Math.max(s.ys.length, 1)) * 256} y={my(yv)} width={bw} height={bh} fill={s.c.color} opacity={0.8} />;
                                }),
                              );
                            }
                            if (ct === 'ecdf') {
                              return seriesData.map((s) => {
                                const sorted = [...s.ys].sort((a, b) => a - b);
                                const eMin = sorted[0] ?? 0;
                                const eMax = sorted[sorted.length - 1] ?? 1;
                                const pts = sorted.map((v, i) => `${(36 + ((v - eMin) / Math.max(eMax - eMin, 1e-9)) * 260).toFixed(1)},${(146 - ((i + 1) / Math.max(sorted.length, 1)) * 124).toFixed(1)}`);
                                return <polyline key={s.c.id} fill="none" stroke={s.c.color} strokeWidth={1.8} points={pts.join(' ')} />;
                              });
                            }
                            return seriesData.map((s) => {
                              const step = Math.max(1, Math.floor(s.xs.length / 120));
                              const pts: string[] = [];
                              for (let i = 0; i < s.xs.length; i += step) {
                                pts.push(`${mx(s.xs[i]).toFixed(1)},${my(s.ys[i]).toFixed(1)}`);
                              }
                              return (
                                <polyline
                                  key={s.c.id}
                                  fill="none"
                                  stroke={s.c.color}
                                  strokeWidth={1.8}
                                  points={pts.join(' ')}
                                />
                              );
                            });
                          })()}
                        </svg>
                      ) : (
                        <div style={{ padding: 12, fontSize: 11, color: '#475569' }}>Unlinked graph</div>
                      )}
                    </div>
                  </div>
                )}
                {(item.type === 'label' || item.type === 'text') && (
                  <div style={{ fontSize: item.fontSize ?? 14, fontWeight: item.type === 'label' ? 800 : 500 }}>
                    {item.text}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
