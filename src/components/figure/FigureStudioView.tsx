import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignLeft,
  AlignRight,
  AlignStartVertical,
  AlignEndVertical,
  Download,
  Grid,
  Link2,
  Lock,
  Magnet,
  PanelLeft,
  Plus,
  Ruler,
  Shapes,
  Trash2,
  Unlock,
} from 'lucide-react';
import type {
  FigureDocument,
  FigureItem,
  FigureLayer,
  GraphDocument,
  LinkedAxisGroup,
} from '../../types/project';
import {
  alignBoxes,
  computeSnapPosition,
  convertLength,
  distributeBoxes,
  parseRichSciText,
  reorderZOrder,
  type LengthUnit,
  type SnapLine,
} from '../../core/graph/editorEngine';
import { FIGURE_DIMENSION_PRESETS } from '../../core/graph/stylePresets';
import { useAppStore } from '../../store/useAppStore';
import { GraphObjectPanel, type LayerNode, type ObjectNode } from '../graph/GraphObjectPanel';
import { GuideLinesOverlay, HorizontalRuler, VerticalRuler } from '../graph/PrecisionRulers';
import { GraphContextMenu, type ContextMenuItem } from '../graph/GraphContextMenu';

interface Props {
  figure: FigureDocument;
  onExportFigure: () => void;
}

type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

type DragState =
  | {
      kind: 'move';
      startX: number;
      startY: number;
      origPositions: Record<string, { x: number; y: number }>;
    }
  | {
      kind: 'resize';
      itemId: string;
      handle: ResizeHandle;
      startX: number;
      startY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
    }
  | {
      kind: 'marquee';
      startX: number;
      startY: number;
      curX: number;
      curY: number;
    };

function renderRichSvgSpans(text: string) {
  const runs = parseRichSciText(text);
  return runs.map((r, i) =>
    r.script === 'super' ? (
      <sup key={i} style={{ fontSize: '0.72em' }}>
        {r.text}
      </sup>
    ) : r.script === 'sub' ? (
      <sub key={i} style={{ fontSize: '0.72em' }}>
        {r.text}
      </sub>
    ) : (
      <React.Fragment key={i}>{r.text}</React.Fragment>
    ),
  );
}

export const FigureStudioView: React.FC<Props> = ({ figure, onExportFigure }) => {
  const { project, updateProject, selectedObject, setSelectedObject } = useAppStore();
  const canvasRef = useRef<HTMLDivElement>(null);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [selectedGraphToAdd, setSelectedGraphToAdd] = useState<string>(project.graphs[0]?.id ?? '');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showObjectsPanel, setShowObjectsPanel] = useState(true);
  const [showLinkAxesBar, setShowLinkAxesBar] = useState(false);
  const [linkMode, setLinkMode] = useState<'x' | 'y' | 'both'>('y');
  const [linkShareLabels, setLinkShareLabels] = useState(true);
  const [linkSelectedGraphs, setLinkSelectedGraphs] = useState<string[]>([]);
  const [snapLines, setSnapLines] = useState<SnapLine[]>([]);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [shapeToAdd, setShapeToAdd] = useState<
    'rect' | 'circle' | 'ellipse' | 'line' | 'arrow' | 'bracket' | 'scalebar' | 'colorbar'
  >('rect');
  const [layoutTemplate, setLayoutTemplate] = useState<'1x1' | '1x2' | '2x1' | '2x2' | '2x3' | '3x3'>('2x2');

  useEffect(() => {
    if ((!selectedGraphToAdd || !project.graphs.some((g) => g.id === selectedGraphToAdd)) && project.graphs[0]) {
      setSelectedGraphToAdd(project.graphs[0].id);
    }
  }, [project.graphs, selectedGraphToAdd]);

  const activeItemId =
    selectedObject?.kind === 'figure' && selectedObject.figureId === figure.id ? selectedObject.itemId : undefined;

  useEffect(() => {
    if (activeItemId && !selectedIds.includes(activeItemId)) {
      setSelectedIds([activeItemId]);
    }
  }, [activeItemId]);

  const mutateFigure = useCallback(
    (fn: (f: FigureDocument) => FigureDocument, recordUndo = true) => {
      updateProject(
        (p) => ({
          ...p,
          figures: p.figures.map((ff) => (ff.id === figure.id ? fn(ff) : ff)),
        }),
        recordUndo,
      );
    },
    [figure.id, updateProject],
  );

  const dpi = figure.dpi ?? 96;
  const unit: LengthUnit = figure.unit ?? 'in';
  const physW = figure.physicalWidth ?? Number(convertLength(figure.width, 'px', unit, dpi).toFixed(2));
  const physH = figure.physicalHeight ?? Number(convertLength(figure.height, 'px', unit, dpi).toFixed(2));

  const layers: FigureLayer[] = useMemo(
    () =>
      figure.layers?.length
        ? figure.layers
        : [{ id: 'fig-layer-1', name: 'Base Layer', visible: true, locked: false, opacity: 1, order: 1 }],
    [figure.layers],
  );

  const selectItems = useCallback(
    (ids: string[]) => {
      setSelectedIds(ids);
      setSelectedObject({ kind: 'figure', figureId: figure.id, itemId: ids[0] });
    },
    [figure.id, setSelectedObject],
  );

  const addGraphPanel = () => {
    if (!selectedGraphToAdd) return;
    const count = figure.items.filter((i) => i.type === 'graph').length;
    const col = count % 2;
    const row = Math.floor(count / 2);
    const panel: FigureItem = {
      id: `fig-item-${crypto.randomUUID().slice(0, 6)}`,
      name: `Panel ${String.fromCharCode(65 + count)}`,
      type: 'graph',
      graphId: selectedGraphToAdd,
      x: 36 + col * 460,
      y: 36 + row * 310,
      width: 430,
      height: 280,
      zIndex: figure.items.length + 1,
      layerId: layers[0].id,
      visible: true,
      panelBackground: '#ffffff',
      borderColor: '#cbd5e1',
      borderWidth: 1,
    };
    const label: FigureItem = {
      id: `fig-lbl-${crypto.randomUUID().slice(0, 6)}`,
      name: `Label ${String.fromCharCode(65 + count)}`,
      type: 'label',
      text: String.fromCharCode(65 + count),
      x: panel.x + 8,
      y: panel.y + 4,
      width: 30,
      height: 24,
      zIndex: figure.items.length + 2,
      layerId: layers[0].id,
      fontSize: 16,
      bold: true,
      color: '#0f172a',
      visible: true,
    };
    mutateFigure((f) => ({ ...f, items: [...f.items, panel, label] }));
    selectItems([panel.id]);
  };

  const addShapeOrAnnotation = (kind: typeof shapeToAdd | 'text' | 'image') => {
    const id = `fig-${kind}-${crypto.randomUUID().slice(0, 6)}`;
    const nextZ = figure.items.length + 1;
    let item: FigureItem;
    if (kind === 'text') {
      item = {
        id,
        name: 'Caption',
        type: 'text',
        text: 'Figure Caption (R^2 = 0.99, \\alpha = 0.05)',
        x: 40,
        y: Math.max(24, figure.height - 40),
        width: 340,
        height: 28,
        zIndex: nextZ,
        layerId: layers[0].id,
        fontSize: 13,
        color: '#0f172a',
        visible: true,
      };
    } else if (kind === 'image') {
      const img = project.images[0];
      item = {
        id,
        name: img?.name ?? 'Image Panel',
        type: 'image',
        imageId: img?.id,
        x: 60,
        y: 60,
        width: 240,
        height: 180,
        zIndex: nextZ,
        layerId: layers[0].id,
        visible: true,
      };
    } else if (kind === 'scalebar') {
      item = {
        id,
        name: 'Scale Bar',
        type: 'scalebar',
        x: 60,
        y: Math.max(40, figure.height - 80),
        width: 120,
        height: 28,
        zIndex: nextZ,
        layerId: layers[0].id,
        color: '#0f172a',
        lineWidth: 3,
        scaleLength: 100,
        scaleUnits: 'µm',
        visible: true,
      };
    } else if (kind === 'colorbar') {
      item = {
        id,
        name: 'Color Bar',
        type: 'colorbar',
        x: Math.max(40, figure.width - 78),
        y: 60,
        width: 44,
        height: 190,
        zIndex: nextZ,
        layerId: layers[0].id,
        cmap: 'viridis',
        vmin: 0,
        vmax: 100,
        text: 'Intensity (a.u.)',
        visible: true,
      };
    } else if (kind === 'bracket') {
      item = {
        id,
        name: 'Significance Bracket',
        type: 'bracket',
        x: 120,
        y: 80,
        width: 140,
        height: 32,
        zIndex: nextZ,
        layerId: layers[0].id,
        color: '#0f172a',
        text: 'p < 0.001 ***',
        lineWidth: 1.8,
        visible: true,
      };
    } else {
      item = {
        id,
        name: kind.charAt(0).toUpperCase() + kind.slice(1),
        type: kind,
        x: 90,
        y: 90,
        width: kind === 'circle' ? 90 : 140,
        height: kind === 'line' || kind === 'arrow' ? 40 : 90,
        zIndex: nextZ,
        layerId: layers[0].id,
        color: '#0f172a',
        fillColor: kind === 'line' || kind === 'arrow' ? undefined : 'rgba(37, 99, 235, 0.12)',
        lineWidth: 2,
        visible: true,
      };
    }
    mutateFigure((f) => ({ ...f, items: [...f.items, item] }));
    selectItems([item.id]);
  };

  const applyLayoutGrid = (preset?: typeof layoutTemplate) => {
    const mode = preset ?? layoutTemplate;
    const [rows, cols] =
      mode === '1x1'
        ? [1, 1]
        : mode === '1x2'
          ? [1, 2]
          : mode === '2x1'
            ? [2, 1]
            : mode === '2x2'
              ? [2, 2]
              : mode === '2x3'
                ? [2, 3]
                : [3, 3];
    const pad = 28;
    const targetSlots = rows * cols;
    let currentItems = [...figure.items];
    let graphs = currentItems.filter((i) => i.type === 'graph');

    // If user selects a template needing more panels and graphs exist, append linked panels smoothly
    if (preset && graphs.length < targetSlots && project.graphs.length > 0) {
      for (let k = graphs.length; k < targetSlots; k += 1) {
        const g = project.graphs[k % project.graphs.length];
        const p: FigureItem = {
          id: `fig-item-${crypto.randomUUID().slice(0, 6)}`,
          name: `Panel ${String.fromCharCode(65 + k)}`,
          type: 'graph',
          graphId: g.id,
          x: 0,
          y: 0,
          width: 300,
          height: 220,
          zIndex: currentItems.length + 1,
          layerId: layers[0].id,
          visible: true,
          panelBackground: '#ffffff',
          borderColor: '#cbd5e1',
          borderWidth: 1,
        };
        const lbl: FigureItem = {
          id: `fig-lbl-${crypto.randomUUID().slice(0, 6)}`,
          name: `Label ${String.fromCharCode(65 + k)}`,
          type: 'label',
          text: String.fromCharCode(65 + k),
          x: 0,
          y: 0,
          width: 28,
          height: 22,
          zIndex: currentItems.length + 2,
          layerId: layers[0].id,
          fontSize: 16,
          bold: true,
          color: '#0f172a',
          visible: true,
        };
        currentItems.push(p, lbl);
      }
      graphs = currentItems.filter((i) => i.type === 'graph');
    }

    if (!graphs.length) return;
    const effectiveCols = preset ? cols : graphs.length <= 1 ? 1 : 2;
    const effectiveRows = preset ? rows : Math.ceil(graphs.length / effectiveCols);
    const panelW = Math.max(120, (figure.width - pad * (effectiveCols + 1)) / effectiveCols);
    const panelH = Math.max(90, (figure.height - pad * (effectiveRows + 1)) / effectiveRows);

    const newPositions = new Map<string, { x: number; y: number }>();
    graphs.forEach((g, idx) => {
      const c = idx % effectiveCols;
      const r = Math.floor(idx / effectiveCols);
      newPositions.set(g.id, {
        x: Math.round(pad + c * (panelW + pad)),
        y: Math.round(pad + r * (panelH + pad)),
      });
    });

    const labels = currentItems.filter((i) => i.type === 'label');
    mutateFigure((f) => ({
      ...f,
      items: currentItems.map((item) => {
        if (item.locked) return item;
        if (item.type === 'graph') {
          const pos = newPositions.get(item.id);
          return pos ? { ...item, x: pos.x, y: pos.y, width: Math.round(panelW), height: Math.round(panelH) } : item;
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

  const syncLinkedAxisGroup = (group: LinkedAxisGroup) => {
    const targetGraphs = project.graphs.filter((g) => group.graphIds.includes(g.id));
    if (targetGraphs.length < 2) return;

    const getCurveVals = (g: GraphDocument) => {
      const xs: number[] = [];
      const ys: number[] = [];
      g.curves
        .filter((c) => c.visible)
        .forEach((c) => {
          if (c.inlineX && c.inlineY) {
            c.inlineX.forEach((v) => typeof v === 'number' && Number.isFinite(v) && xs.push(v));
            c.inlineY.forEach((v) => typeof v === 'number' && Number.isFinite(v) && ys.push(v));
            return;
          }
          const wb = project.workbooks.find((w) => w.id === c.workbookId);
          const sh = wb?.sheets.find((s) => s.id === c.sheetId);
          const xc = sh?.columns.find((col) => col.id === c.xColId);
          const yc = sh?.columns.find((col) => col.id === c.yColId);
          if (sh && yc) {
            for (let i = 0; i < sh.rowCount; i += 1) {
              const xv = Number(xc ? xc.values[i] : i);
              const yv = Number(yc.values[i]);
              if (Number.isFinite(xv)) xs.push(xv);
              if (Number.isFinite(yv)) ys.push(yv);
            }
          }
        });
      return { xs, ys };
    };

    const allX: number[] = [];
    const allY: number[] = [];
    targetGraphs.forEach((g) => {
      const xAx = g.axes.find((a) => a.position === 'bottom') ?? g.axes[0];
      const yAx = g.axes.find((a) => a.position === 'left') ?? g.axes[1] ?? g.axes[0];
      const { xs, ys } = getCurveVals(g);
      if (!xAx.autoRange && xAx.min !== null && xAx.max !== null) {
        allX.push(xAx.min, xAx.max);
      } else if (xs.length) {
        allX.push(Math.min(...xs), Math.max(...xs));
      }
      if (!yAx.autoRange && yAx.min !== null && yAx.max !== null) {
        allY.push(yAx.min, yAx.max);
      } else if (ys.length) {
        allY.push(Math.min(...ys), Math.max(...ys));
      }
    });

    const sharedXMin = allX.length ? Math.min(...allX) : 0;
    const sharedXMax = allX.length ? Math.max(...allX) : 1;
    const sharedYMin = allY.length ? Math.min(...allY) : 0;
    const sharedYMax = allY.length ? Math.max(...allY) : 1;
    const masterGraph = targetGraphs[0];
    const masterX = masterGraph.axes.find((a) => a.position === 'bottom') ?? masterGraph.axes[0];
    const masterY = masterGraph.axes.find((a) => a.position === 'left') ?? masterGraph.axes[1] ?? masterGraph.axes[0];

    updateProject((p) => ({
      ...p,
      graphs: p.graphs.map((g) => {
        if (!group.graphIds.includes(g.id)) return g;
        return {
          ...g,
          axes: g.axes.map((ax) => {
            if ((group.mode === 'x' || group.mode === 'both') && ax.position === 'bottom') {
              return {
                ...ax,
                autoRange: false,
                min: sharedXMin,
                max: sharedXMax,
                ...(group.shareLabels ? { title: masterX.title, units: masterX.units } : {}),
                ...(group.shareFormatting ? { tickFormat: masterX.tickFormat, tickDecimals: masterX.tickDecimals } : {}),
              };
            }
            if ((group.mode === 'y' || group.mode === 'both') && ax.position === 'left') {
              return {
                ...ax,
                autoRange: false,
                min: sharedYMin,
                max: sharedYMax,
                ...(group.shareLabels ? { title: masterY.title, units: masterY.units } : {}),
                ...(group.shareFormatting ? { tickFormat: masterY.tickFormat, tickDecimals: masterY.tickDecimals } : {}),
              };
            }
            return ax;
          }),
        };
      }),
    }));
  };

  const applyPhysicalDimensions = (nextW: number, nextH: number, nextUnit: LengthUnit, nextDpi: number) => {
    const pxW = Math.max(240, Math.min(2400, Math.round(convertLength(nextW, nextUnit, 'px', 96))));
    const pxH = Math.max(200, Math.min(2400, Math.round(convertLength(nextH, nextUnit, 'px', 96))));
    mutateFigure((f) => ({
      ...f,
      physicalWidth: nextW,
      physicalHeight: nextH,
      unit: nextUnit,
      dpi: nextDpi,
      width: pxW,
      height: pxH,
    }));
  };

  // Dragging, resizing & marquee selection
  useEffect(() => {
    if (!dragState) return;
    const onMove = (e: MouseEvent) => {
      const dx = e.clientX - dragState.startX;
      const dy = e.clientY - dragState.startY;
      if (dragState.kind === 'marquee') {
        const rect = canvasRef.current?.getBoundingClientRect();
        if (!rect) return;
        setDragState((prev) =>
          prev && prev.kind === 'marquee' ? { ...prev, curX: e.clientX - rect.left, curY: e.clientY - rect.top } : prev,
        );
        return;
      }

      if (dragState.kind === 'resize') {
        mutateFigure(
          (f) => ({
            ...f,
            items: f.items.map((it) => {
              if (it.id !== dragState.itemId || it.locked) return it;
              let { origX: nx, origY: ny, origW: nw, origH: nh } = dragState;
              const h = dragState.handle;
              if (h.includes('e')) nw = Math.max(20, dragState.origW + dx);
              if (h.includes('s')) nh = Math.max(20, dragState.origH + dy);
              if (h.includes('w')) {
                nw = Math.max(20, dragState.origW - dx);
                nx = dragState.origX + (dragState.origW - nw);
              }
              if (h.includes('n')) {
                nh = Math.max(20, dragState.origH - dy);
                ny = dragState.origY + (dragState.origH - nh);
              }
              return { ...it, x: Math.round(nx), y: Math.round(ny), width: Math.round(nw), height: Math.round(nh) };
            }),
          }),
          false,
        );
        return;
      }

      // Moving single or multi-selected items with smart snap on primary item
      const primaryId = Object.keys(dragState.origPositions)[0];
      const primaryItem = figure.items.find((it) => it.id === primaryId);
      let snappedDx = dx;
      let snappedDy = dy;
      if (primaryItem && (figure.snapToGrid || figure.snapToObjects || figure.snapToGuides)) {
        const origP = dragState.origPositions[primaryId];
        const movingIds = new Set(Object.keys(dragState.origPositions));
        const others = figure.items
          .filter((it) => !movingIds.has(it.id) && it.visible !== false)
          .map((it) => ({ x: it.x, y: it.y, width: it.width, height: it.height }));
        const snap = computeSnapPosition(
          { x: origP.x + dx, y: origP.y + dy, width: primaryItem.width, height: primaryItem.height },
          others,
          (figure.guides ?? []).map((g) => ({ orientation: g.orientation, position: g.position })),
          figure.gridSpacing ?? 20,
          {
            snapGrid: Boolean(figure.snapToGrid),
            snapGuides: Boolean(figure.snapToGuides ?? figure.guides?.length),
            snapObjects: Boolean(figure.snapToObjects),
          },
        );
        setSnapLines(snap.activeLines);
        snappedDx = snap.x - origP.x;
        snappedDy = snap.y - origP.y;
      }

      mutateFigure(
        (f) => ({
          ...f,
          items: f.items.map((it) => {
            const orig = dragState.origPositions[it.id];
            if (!orig || it.locked) return it;
            return {
              ...it,
              x: Math.round(Math.max(0, orig.x + snappedDx)),
              y: Math.round(Math.max(0, orig.y + snappedDy)),
            };
          }),
        }),
        false,
      );
    };

    const onUp = () => {
      if (dragState.kind === 'marquee') {
        const mx0 = Math.min(dragState.startX, dragState.curX);
        const mx1 = Math.max(dragState.startX, dragState.curX);
        const my0 = Math.min(dragState.startY, dragState.curY);
        const my1 = Math.max(dragState.startY, dragState.curY);
        if (mx1 - mx0 > 6 || my1 - my0 > 6) {
          const hits = figure.items
            .filter(
              (it) =>
                it.visible !== false &&
                it.x + it.width >= mx0 &&
                it.x <= mx1 &&
                it.y + it.height >= my0 &&
                it.y <= my1,
            )
            .map((it) => it.id);
          selectItems(hits);
        }
      }
      setSnapLines([]);
      setDragState(null);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [dragState, figure.gridSpacing, figure.guides, figure.items, figure.snapToGrid, figure.snapToGuides, figure.snapToObjects, mutateFigure, selectItems]);

  // Arrow-key micro-nudge & Delete for unlocked selected items
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!selectedIds.length) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        const del = new Set(selectedIds);
        mutateFigure((f) => ({ ...f, items: f.items.filter((it) => !del.has(it.id) || it.locked) }));
        selectItems([]);
        return;
      }
      const step = e.shiftKey ? 10 : 1;
      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowLeft') dx = -step;
      else if (e.key === 'ArrowRight') dx = step;
      else if (e.key === 'ArrowUp') dy = -step;
      else if (e.key === 'ArrowDown') dy = step;
      if (dx === 0 && dy === 0) return;
      e.preventDefault();
      const sel = new Set(selectedIds);
      mutateFigure((f) => ({
        ...f,
        items: f.items.map((it) => (sel.has(it.id) && !it.locked ? { ...it, x: Math.max(0, it.x + dx), y: Math.max(0, it.y + dy) } : it)),
      }));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mutateFigure, selectedIds, selectItems]);

  const figureGraphItems = useMemo(() => figure.items.filter((i) => i.type === 'graph' && i.graphId), [figure.items]);

  const objectNodes: ObjectNode[] = useMemo(
    () =>
      [...figure.items]
        .sort((a, b) => b.zIndex - a.zIndex)
        .map((it) => ({
          id: it.id,
          name: it.name || it.text || (it.graphId ? project.graphs.find((g) => g.id === it.graphId)?.name ?? 'Graph Panel' : it.type),
          category: it.type,
          visible: it.visible !== false,
          locked: Boolean(it.locked),
          layerId: it.layerId,
          groupId: it.groupId,
          zIndex: it.zIndex,
        })),
    [figure.items, project.graphs],
  );

  const layerNodes: LayerNode[] = useMemo(
    () => layers.map((l) => ({ ...l })),
    [layers],
  );

  const duplicateSelected = () => {
    if (!selectedIds.length) return;
    const selSet = new Set(selectedIds);
    const clones: FigureItem[] = [];
    let maxZ = Math.max(0, ...figure.items.map((it) => it.zIndex));
    figure.items.forEach((it) => {
      if (selSet.has(it.id)) {
        maxZ += 1;
        clones.push({
          ...it,
          id: `fig-dup-${crypto.randomUUID().slice(0, 6)}`,
          name: `${it.name || it.type} Copy`,
          x: it.x + 18,
          y: it.y + 18,
          zIndex: maxZ,
          locked: false,
        });
      }
    });
    mutateFigure((f) => ({ ...f, items: [...f.items, ...clones] }));
    selectItems(clones.map((c) => c.id));
  };

  const groupSelected = () => {
    if (selectedIds.length < 2) return;
    const gid = `grp-${crypto.randomUUID().slice(0, 6)}`;
    const selSet = new Set(selectedIds);
    mutateFigure((f) => ({
      ...f,
      groups: [...(f.groups ?? []), { id: gid, name: `Group ${(f.groups?.length ?? 0) + 1}`, visible: true, locked: false }],
      items: f.items.map((it) => (selSet.has(it.id) ? { ...it, groupId: gid } : it)),
    }));
  };

  const ungroupSelected = () => {
    const selSet = new Set(selectedIds);
    mutateFigure((f) => ({
      ...f,
      items: f.items.map((it) => (selSet.has(it.id) ? { ...it, groupId: undefined } : it)),
    }));
  };

  const contextMenuItems: ContextMenuItem[] = useMemo(() => {
    const items: ContextMenuItem[] = [
      {
        id: 'arrange',
        label: 'Auto-Arrange Grid',
        onSelect: () => {
          applyLayoutGrid();
          setContextMenu(null);
        },
      },
      {
        id: 'toggle-rulers',
        label: figure.showRulers !== false ? 'Hide Rulers' : 'Show Rulers',
        onSelect: () => {
          mutateFigure((f) => ({ ...f, showRulers: f.showRulers === false }));
          setContextMenu(null);
        },
      },
      {
        id: 'export',
        label: 'Export Vector / Print...',
        onSelect: () => {
          setContextMenu(null);
          onExportFigure();
        },
      },
    ];
    if (selectedIds.length > 0) {
      items.unshift(
        {
          id: 'dup',
          label: 'Duplicate Selection',
          onSelect: () => {
            duplicateSelected();
            setContextMenu(null);
          },
        },
        {
          id: 'front',
          label: 'Bring to Front',
          onSelect: () => {
            mutateFigure((f) => ({ ...f, items: reorderZOrder(f.items, selectedIds, 'front') }));
            setContextMenu(null);
          },
        },
        {
          id: 'back',
          label: 'Send to Back',
          onSelect: () => {
            mutateFigure((f) => ({ ...f, items: reorderZOrder(f.items, selectedIds, 'back') }));
            setContextMenu(null);
          },
        },
        ...(selectedIds.length >= 2
          ? [
              {
                id: 'group',
                label: 'Group Selected Items',
                onSelect: () => {
                  groupSelected();
                  setContextMenu(null);
                },
              },
            ]
          : []),
        {
          id: 'del',
          label: 'Delete Selected',
          danger: true,
          onSelect: () => {
            const del = new Set(selectedIds);
            mutateFigure((f) => ({ ...f, items: f.items.filter((i) => !del.has(i.id) || i.locked) }));
            selectItems([]);
            setContextMenu(null);
          },
        },
      );
    }
    return items;
  }, [figure.showRulers, mutateFigure, onExportFigure, selectedIds]);

  const showRulers = figure.showRulers !== false;
  const isolatedLayer = layers.find((l) => l.isolated);
  const layerMap = new Map(layers.map((l) => [l.id, l]));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Top Toolbar: Panels, Shapes, Layout Templates, Align/Distribute, Snap & Print/Export */}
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
          className={`btn ${showObjectsPanel ? 'btn-primary' : ''}`}
          onClick={() => setShowObjectsPanel((v) => !v)}
          title="Toggle Figure Object Explorer & Layer Panel"
        >
          <PanelLeft size={13} /> Objects
        </button>

        <select
          className="select"
          style={{ width: 150, height: 26 }}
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
        <button className="btn" onClick={() => addShapeOrAnnotation('text')}>
          + Caption
        </button>
        <button className="btn" onClick={() => addShapeOrAnnotation('image')} disabled={!project.images.length}>
          + Image
        </button>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
          <select
            className="select"
            style={{ width: 92, height: 26, fontSize: 11 }}
            value={shapeToAdd}
            onChange={(e) => setShapeToAdd(e.target.value as typeof shapeToAdd)}
            title="Select scientific vector annotation shape"
          >
            <option value="rect">Rectangle</option>
            <option value="circle">Circle</option>
            <option value="ellipse">Ellipse</option>
            <option value="line">Line</option>
            <option value="arrow">Arrow</option>
            <option value="bracket">Bracket</option>
            <option value="scalebar">Scale Bar</option>
            <option value="colorbar">Color Bar</option>
          </select>
          <button className="btn" onClick={() => addShapeOrAnnotation(shapeToAdd)}>
            <Shapes size={12} /> + Shape
          </button>
        </div>

        <select
          className="select"
          style={{ width: 76, height: 26, fontSize: 11 }}
          value={layoutTemplate}
          onChange={(e) => {
            const tpl = e.target.value as typeof layoutTemplate;
            setLayoutTemplate(tpl);
            applyLayoutGrid(tpl);
          }}
          title="Multi-panel figure grid template"
        >
          <option value="1x1">1×1</option>
          <option value="1x2">1×2</option>
          <option value="2x1">2×1</option>
          <option value="2x2">2×2</option>
          <option value="2x3">2×3</option>
          <option value="3x3">3×3</option>
        </select>
        <button className="btn" onClick={() => applyLayoutGrid()} title="Auto-Arrange Grid">
          <Grid size={13} /> Auto-Grid Layout
        </button>

        {selectedIds.length >= 1 && (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 2, borderLeft: '1px solid var(--border-subtle)', paddingLeft: 6 }}>
            <button
              className="btn"
              title="Align Left"
              onClick={() =>
                mutateFigure((f) => ({
                  ...f,
                  items: alignBoxes(
                    f.items,
                    selectedIds,
                    'left',
                    selectedIds.length === 1 ? { x: 24, y: 24, width: f.width - 48, height: f.height - 48 } : undefined,
                  ),
                }))
              }
            >
              <AlignLeft size={12} />
            </button>
            <button
              className="btn"
              title="Align Center Horizontally"
              onClick={() =>
                mutateFigure((f) => ({
                  ...f,
                  items: alignBoxes(
                    f.items,
                    selectedIds,
                    'centerH',
                    selectedIds.length === 1 ? { x: 0, y: 0, width: f.width, height: f.height } : undefined,
                  ),
                }))
              }
            >
              <AlignCenterHorizontal size={12} />
            </button>
            <button
              className="btn"
              title="Align Right"
              onClick={() =>
                mutateFigure((f) => ({
                  ...f,
                  items: alignBoxes(
                    f.items,
                    selectedIds,
                    'right',
                    selectedIds.length === 1 ? { x: 24, y: 24, width: f.width - 48, height: f.height - 48 } : undefined,
                  ),
                }))
              }
            >
              <AlignRight size={12} />
            </button>
            <button
              className="btn"
              title="Align Top"
              onClick={() =>
                mutateFigure((f) => ({
                  ...f,
                  items: alignBoxes(
                    f.items,
                    selectedIds,
                    'top',
                    selectedIds.length === 1 ? { x: 24, y: 24, width: f.width - 48, height: f.height - 48 } : undefined,
                  ),
                }))
              }
            >
              <AlignStartVertical size={12} />
            </button>
            <button
              className="btn"
              title="Align Center Vertically"
              onClick={() =>
                mutateFigure((f) => ({
                  ...f,
                  items: alignBoxes(
                    f.items,
                    selectedIds,
                    'centerV',
                    selectedIds.length === 1 ? { x: 0, y: 0, width: f.width, height: f.height } : undefined,
                  ),
                }))
              }
            >
              <AlignCenterVertical size={12} />
            </button>
            <button
              className="btn"
              title="Align Bottom"
              onClick={() =>
                mutateFigure((f) => ({
                  ...f,
                  items: alignBoxes(
                    f.items,
                    selectedIds,
                    'bottom',
                    selectedIds.length === 1 ? { x: 24, y: 24, width: f.width - 48, height: f.height - 48 } : undefined,
                  ),
                }))
              }
            >
              <AlignEndVertical size={12} />
            </button>
            {selectedIds.length >= 2 && (
              <>
                <button
                  className="btn"
                  title="Equal Widths"
                  onClick={() => mutateFigure((f) => ({ ...f, items: distributeBoxes(f.items, selectedIds, 'equalW') }))}
                >
                  =W
                </button>
                <button
                  className="btn"
                  title="Equal Heights"
                  onClick={() => mutateFigure((f) => ({ ...f, items: distributeBoxes(f.items, selectedIds, 'equalH') }))}
                >
                  =H
                </button>
              </>
            )}
            {selectedIds.length >= 3 && (
              <>
                <button
                  className="btn"
                  title="Distribute Horizontally"
                  onClick={() => mutateFigure((f) => ({ ...f, items: distributeBoxes(f.items, selectedIds, 'horizontal') }))}
                >
                  Dist-H
                </button>
                <button
                  className="btn"
                  title="Distribute Vertically"
                  onClick={() => mutateFigure((f) => ({ ...f, items: distributeBoxes(f.items, selectedIds, 'vertical') }))}
                >
                  Dist-V
                </button>
              </>
            )}
          </div>
        )}

        <button
          className={`btn ${showLinkAxesBar ? 'btn-primary' : ''}`}
          onClick={() => setShowLinkAxesBar((v) => !v)}
          title="Opt-in Axis Linking across selected multi-panel graphs"
        >
          <Link2 size={13} /> Link Axes
        </button>

        <button
          className={`btn ${showRulers ? 'btn-primary' : ''}`}
          onClick={() => mutateFigure((f) => ({ ...f, showRulers: !showRulers }))}
          title="Toggle Figure Rulers & Guides"
        >
          <Ruler size={13} /> Rulers
        </button>
        <button
          className={`btn ${figure.showGrid ? 'btn-primary' : ''}`}
          onClick={() => mutateFigure((f) => ({ ...f, showGrid: !f.showGrid }))}
        >
          Grid
        </button>
        <button
          className={`btn ${figure.snapToGrid ? 'btn-primary' : ''}`}
          onClick={() =>
            mutateFigure((f) => ({
              ...f,
              snapToGrid: !f.snapToGrid,
              snapToObjects: !f.snapToGrid,
              snapToGuides: !f.snapToGrid,
            }))
          }
        >
          <Magnet size={13} /> Snap
        </button>

        {selectedIds.length > 0 && (
          <button
            className="btn btn-danger"
            onClick={() => {
              const del = new Set(selectedIds);
              mutateFigure((f) => ({ ...f, items: f.items.filter((i) => !del.has(i.id) || i.locked) }));
              selectItems([]);
            }}
          >
            <Trash2 size={13} /> Remove Item
          </button>
        )}

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
          <button className="btn btn-primary" onClick={onExportFigure}>
            <Download size={13} /> Export Multi-Panel Figure
          </button>
        </div>
      </div>

      {/* Physical Dimension & Journal Preset Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '4px 10px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-surface)',
          fontSize: 11.5,
          flexWrap: 'wrap',
        }}
      >
        <span style={{ color: 'var(--text-muted)', fontWeight: 600 }}>Size Preset:</span>
        <select
          className="select"
          style={{ width: 210, height: 24, fontSize: 11 }}
          defaultValue=""
          onChange={(e) => {
            const preset = FIGURE_DIMENSION_PRESETS.find((p) => p.id === e.target.value);
            if (preset) applyPhysicalDimensions(preset.width, preset.height, preset.unit, preset.dpi);
          }}
        >
          <option value="" disabled>
            Journal / Paper Preset...
          </option>
          {FIGURE_DIMENSION_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        <span>W:</span>
        <input
          className="input mono"
          type="number"
          step="0.1"
          style={{ width: 64, height: 24, fontSize: 11 }}
          value={physW}
          onChange={(e) => {
            const nw = Math.max(0.5, Number(e.target.value) || physW);
            const nh = figure.aspectLocked ? Number(((nw * physH) / Math.max(physW, 1e-6)).toFixed(2)) : physH;
            applyPhysicalDimensions(nw, nh, unit, dpi);
          }}
        />
        <span>H:</span>
        <input
          className="input mono"
          type="number"
          step="0.1"
          style={{ width: 64, height: 24, fontSize: 11 }}
          value={physH}
          onChange={(e) => {
            const nh = Math.max(0.5, Number(e.target.value) || physH);
            const nw = figure.aspectLocked ? Number(((nh * physW) / Math.max(physH, 1e-6)).toFixed(2)) : physW;
            applyPhysicalDimensions(nw, nh, unit, dpi);
          }}
        />
        <select
          className="select"
          style={{ width: 58, height: 24, fontSize: 11 }}
          value={unit}
          onChange={(e) => {
            const nextUnit = e.target.value as LengthUnit;
            const nw = Number(convertLength(physW, unit, nextUnit, dpi).toFixed(2));
            const nh = Number(convertLength(physH, unit, nextUnit, dpi).toFixed(2));
            applyPhysicalDimensions(nw, nh, nextUnit, dpi);
          }}
        >
          <option value="px">px</option>
          <option value="in">in</option>
          <option value="cm">cm</option>
          <option value="mm">mm</option>
        </select>
        <button
          className={`btn ${figure.aspectLocked ? 'btn-primary' : ''}`}
          style={{ height: 24, fontSize: 11, padding: '0 6px' }}
          onClick={() => mutateFigure((f) => ({ ...f, aspectLocked: !f.aspectLocked }))}
          title="Lock aspect ratio"
        >
          {figure.aspectLocked ? <Lock size={11} /> : <Unlock size={11} />} Aspect
        </button>
        <span>DPI:</span>
        <select
          className="select mono"
          style={{ width: 68, height: 24, fontSize: 11 }}
          value={dpi}
          onChange={(e) => mutateFigure((f) => ({ ...f, dpi: Number(e.target.value) || 300 }))}
        >
          <option value={96}>96</option>
          <option value={150}>150</option>
          <option value={300}>300</option>
          <option value={600}>600</option>
        </select>
        <span className="mono" style={{ color: 'var(--text-muted)', marginLeft: 'auto' }}>
          {figure.width} × {figure.height}px
        </span>
      </div>

      {/* Opt-In Linked Axes Bar */}
      {showLinkAxesBar && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '6px 10px',
            borderBottom: '1px solid var(--border-subtle)',
            background: 'var(--bg-subtle)',
            fontSize: 11.5,
            flexWrap: 'wrap',
          }}
        >
          <strong>Opt-In Link Axes Across Panels:</strong>
          <select
            className="select"
            style={{ width: 110, height: 24 }}
            value={linkMode}
            onChange={(e) => setLinkMode(e.target.value as 'x' | 'y' | 'both')}
          >
            <option value="x">Link X Axes</option>
            <option value="y">Link Y Axes</option>
            <option value="both">Link Both (X & Y)</option>
          </select>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <input type="checkbox" checked={linkShareLabels} onChange={(e) => setLinkShareLabels(e.target.checked)} />
            <span>Share Axis Title & Units</span>
          </label>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {figureGraphItems.map((fi, idx) => {
              const g = project.graphs.find((gr) => gr.id === fi.graphId);
              if (!g) return null;
              const checked = linkSelectedGraphs.includes(g.id);
              return (
                <label
                  key={fi.id}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '2px 6px',
                    borderRadius: 4,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-surface)',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      setLinkSelectedGraphs((prev) =>
                        prev.includes(g.id) ? prev.filter((id) => id !== g.id) : [...prev, g.id],
                      )
                    }
                  />
                  <span>
                    {String.fromCharCode(65 + idx)}: {g.name}
                  </span>
                </label>
              );
            })}
          </div>
          <button
            className="btn btn-primary"
            style={{ height: 24 }}
            disabled={linkSelectedGraphs.length < 2}
            onClick={() => {
              const grp: LinkedAxisGroup = {
                id: `link-${crypto.randomUUID().slice(0, 6)}`,
                name: `${linkMode.toUpperCase()} Linked (${linkSelectedGraphs.length})`,
                mode: linkMode,
                graphIds: [...linkSelectedGraphs],
                shareLabels: linkShareLabels,
                shareFormatting: true,
              };
              mutateFigure((f) => ({ ...f, linkedAxes: [...(f.linkedAxes ?? []), grp] }));
              syncLinkedAxisGroup(grp);
            }}
          >
            Link & Sync Selected ({linkSelectedGraphs.length})
          </button>
          {(figure.linkedAxes ?? []).map((grp) => (
            <span
              key={grp.id}
              className="badge"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
            >
              {grp.name}
              <button
                className="btn"
                style={{ height: 18, fontSize: 10, padding: '0 4px' }}
                onClick={() => syncLinkedAxisGroup(grp)}
                title="Re-synchronize ranges now"
              >
                Sync
              </button>
              <button
                className="btn"
                style={{ height: 18, fontSize: 10, padding: '0 4px' }}
                onClick={() =>
                  mutateFigure((f) => ({
                    ...f,
                    linkedAxes: (f.linkedAxes ?? []).filter((g) => g.id !== grp.id),
                  }))
                }
                title="Unlink group"
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Main Split Workspace: Left Objects+Layers Panel + Rulers + Interactive Figure Canvas */}
      <div style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {showObjectsPanel && (
          <GraphObjectPanel
            title="Figure Objects & Layers"
            objects={objectNodes}
            layers={layerNodes}
            selectedIds={selectedIds}
            width={228}
            onSelectObject={(id, additive) => {
              if (additive) {
                const next = selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id];
                selectItems(next);
              } else {
                selectItems([id]);
              }
            }}
            onToggleVisible={(id) =>
              mutateFigure((f) => ({
                ...f,
                items: f.items.map((it) => (it.id === id ? { ...it, visible: it.visible === false } : it)),
              }))
            }
            onToggleLock={(id) =>
              mutateFigure((f) => ({
                ...f,
                items: f.items.map((it) => (it.id === id ? { ...it, locked: !it.locked } : it)),
              }))
            }
            onRenameObject={(id, name) =>
              mutateFigure((f) => ({
                ...f,
                items: f.items.map((it) => (it.id === id ? { ...it, name } : it)),
              }))
            }
            onDuplicateObject={(id) => {
              const orig = figure.items.find((it) => it.id === id);
              if (!orig) return;
              const clone: FigureItem = {
                ...orig,
                id: `fig-dup-${crypto.randomUUID().slice(0, 6)}`,
                name: `${orig.name || orig.type} Copy`,
                x: orig.x + 18,
                y: orig.y + 18,
                zIndex: figure.items.length + 1,
                locked: false,
              };
              mutateFigure((f) => ({ ...f, items: [...f.items, clone] }));
              selectItems([clone.id]);
            }}
            onDeleteObject={(id) =>
              mutateFigure((f) => ({ ...f, items: f.items.filter((it) => it.id !== id || it.locked) }))
            }
            onZOrder={(action) =>
              mutateFigure((f) => ({ ...f, items: reorderZOrder(f.items, selectedIds, action) }))
            }
            onGroupSelected={groupSelected}
            onUngroupSelected={ungroupSelected}
            onAddLayer={() =>
              mutateFigure((f) => ({
                ...f,
                layers: [
                  ...layers,
                  {
                    id: `fig-layer-${crypto.randomUUID().slice(0, 5)}`,
                    name: `Layer ${layers.length + 1}`,
                    visible: true,
                    locked: false,
                    opacity: 1,
                    order: layers.length + 1,
                  },
                ],
              }))
            }
            onToggleLayerVisible={(lid) =>
              mutateFigure((f) => ({
                ...f,
                layers: layers.map((l) => (l.id === lid ? { ...l, visible: !l.visible } : l)),
              }))
            }
            onToggleLayerLock={(lid) =>
              mutateFigure((f) => ({
                ...f,
                layers: layers.map((l) => (l.id === lid ? { ...l, locked: !l.locked } : l)),
              }))
            }
            onToggleLayerIsolate={(lid) =>
              mutateFigure((f) => ({
                ...f,
                layers: layers.map((l) => (l.id === lid ? { ...l, isolated: !l.isolated } : { ...l, isolated: false })),
              }))
            }
            onChangeLayerOpacity={(lid, opacity) =>
              mutateFigure((f) => ({
                ...f,
                layers: layers.map((l) => (l.id === lid ? { ...l, opacity } : l)),
              }))
            }
            onMoveObjectToLayer={(objId, lid) =>
              mutateFigure((f) => ({
                ...f,
                items: f.items.map((it) => (it.id === objId ? { ...it, layerId: lid } : it)),
              }))
            }
          />
        )}

        <div
          style={{
            flex: 1,
            overflow: 'auto',
            background: 'var(--bg-app)',
            padding: 20,
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'flex-start',
          }}
        >
          <div style={{ display: 'inline-flex', flexDirection: 'column', boxShadow: 'var(--shadow-md)' }}>
            {showRulers && (
              <div style={{ display: 'flex', height: 20 }}>
                <div
                  style={{
                    width: 22,
                    background: 'var(--bg-panel)',
                    borderRight: '1px solid var(--border-subtle)',
                    borderBottom: '1px solid var(--border-subtle)',
                  }}
                />
                <HorizontalRuler
                  widthPx={figure.width}
                  unit={unit}
                  dpi={96}
                  onAddGuide={(posPx) =>
                    mutateFigure((f) => ({
                      ...f,
                      guides: [...(f.guides ?? []), { id: `fg-${crypto.randomUUID().slice(0, 5)}`, orientation: 'v', position: posPx }],
                    }))
                  }
                />
              </div>
            )}

            <div style={{ display: 'flex' }}>
              {showRulers && (
                <VerticalRuler
                  heightPx={figure.height}
                  unit={unit}
                  dpi={96}
                  onAddGuide={(posPx) =>
                    mutateFigure((f) => ({
                      ...f,
                      guides: [...(f.guides ?? []), { id: `fg-${crypto.randomUUID().slice(0, 5)}`, orientation: 'h', position: posPx }],
                    }))
                  }
                />
              )}

              <div
                ref={canvasRef}
                onMouseDown={(e) => {
                  setContextMenu(null);
                  if (e.button !== 0) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const mx = e.clientX - rect.left;
                  const my = e.clientY - rect.top;
                  selectItems([]);
                  setDragState({ kind: 'marquee', startX: mx, startY: my, curX: mx, curY: my });
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setContextMenu({ x: e.clientX, y: e.clientY });
                }}
                style={{
                  position: 'relative',
                  width: figure.width,
                  height: figure.height,
                  background: figure.backgroundColor,
                  border: `${figure.borderWidth ?? 1}px solid ${figure.borderColor ?? 'var(--border-strong)'}`,
                  backgroundImage: figure.showGrid
                    ? `linear-gradient(to right, rgba(148,163,184,0.16) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.16) 1px, transparent 1px)`
                    : undefined,
                  backgroundSize: figure.showGrid ? `${figure.gridSpacing ?? 20}px ${figure.gridSpacing ?? 20}px` : undefined,
                  flexShrink: 0,
                  overflow: 'hidden',
                }}
              >
                {figure.items.map((item) => {
                  if (item.visible === false) return null;
                  const layer = item.layerId ? layerMap.get(item.layerId) : undefined;
                  if (isolatedLayer && layer?.id !== isolatedLayer.id) return null;
                  if (layer && !layer.visible) return null;

                  const linkedGraph = item.graphId ? project.graphs.find((g) => g.id === item.graphId) : undefined;
                  const linkedImg = item.imageId ? project.images.find((im) => im.id === item.imageId) : undefined;
                  const isSel = selectedIds.includes(item.id);
                  const isLocked = Boolean(item.locked || layer?.locked);

                  return (
                    <div
                      key={item.id}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setContextMenu(null);
                        let targetIds = selectedIds;
                        if (e.shiftKey) {
                          targetIds = selectedIds.includes(item.id)
                            ? selectedIds.filter((id) => id !== item.id)
                            : [...selectedIds, item.id];
                          selectItems(targetIds);
                        } else if (!selectedIds.includes(item.id)) {
                          // If item belongs to a group, select all items in that group together
                          targetIds = item.groupId
                            ? figure.items.filter((i) => i.groupId === item.groupId).map((i) => i.id)
                            : [item.id];
                          selectItems(targetIds);
                        }
                        if (isLocked) return;
                        const origPositions: Record<string, { x: number; y: number }> = {};
                        figure.items.forEach((it) => {
                          if (targetIds.includes(it.id) && !it.locked) {
                            origPositions[it.id] = { x: it.x, y: it.y };
                          }
                        });
                        if (Object.keys(origPositions).length > 0) {
                          setDragState({
                            kind: 'move',
                            startX: e.clientX,
                            startY: e.clientY,
                            origPositions,
                          });
                        }
                      }}
                      style={{
                        position: 'absolute',
                        left: item.x,
                        top: item.y,
                        width: item.width,
                        height: item.height,
                        zIndex: item.zIndex,
                        opacity: (item.opacity ?? 1) * (layer?.opacity ?? 1),
                        transform: item.rotation ? `rotate(${item.rotation}deg)` : undefined,
                        border: isSel
                          ? '2px solid var(--accent)'
                          : item.type === 'graph'
                            ? `${item.borderWidth ?? 1}px solid ${item.borderColor ?? '#cbd5e1'}`
                            : 'none',
                        borderRadius: item.cornerRadius ?? 0,
                        background: item.type === 'graph' ? item.panelBackground ?? '#ffffff' : 'transparent',
                        cursor: isLocked ? 'not-allowed' : 'move',
                        padding: item.type === 'graph' ? 8 : 2,
                        color: item.color ?? '#0f172a',
                        userSelect: 'none',
                        boxSizing: 'border-box',
                      }}
                    >
                      {item.type === 'graph' && (
                        <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
                          <div style={{ fontSize: 12, fontWeight: 700, textAlign: 'center', marginBottom: 4 }}>
                            {renderRichSvgSpans(linkedGraph?.title || linkedGraph?.name || 'Missing Graph')}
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
                                  const xAx = linkedGraph.axes.find((a) => a.position === 'bottom') ?? linkedGraph.axes[0];
                                  const yAx = linkedGraph.axes.find((a) => a.position === 'left') ?? linkedGraph.axes[1] ?? linkedGraph.axes[0];
                                  const allX = seriesData.flatMap((s) => s.xs);
                                  const allY = seriesData.flatMap((s) => s.ys);
                                  const xmin = !xAx.autoRange && xAx.min !== null ? xAx.min : allX.length ? Math.min(...allX) : 0;
                                  const xmax = !xAx.autoRange && xAx.max !== null ? xAx.max : allX.length ? Math.max(...allX) : 1;
                                  const ymin = !yAx.autoRange && yAx.min !== null ? yAx.min : allY.length ? Math.min(...allY) : 0;
                                  const ymax = !yAx.autoRange && yAx.max !== null ? yAx.max : allY.length ? Math.max(...allY) : 1;
                                  const mx = (v: number) => 36 + ((v - xmin) / Math.max(xmax - xmin, 1e-9)) * 260;
                                  const my = (v: number) => 146 - ((v - ymin) / Math.max(ymax - ymin, 1e-9)) * 124;
                                  const ct = linkedGraph.chartType;
                                  const linkedMat = linkedGraph.matrixId
                                    ? project.matrices.find((m) => m.id === linkedGraph.matrixId)
                                    : undefined;
                                  if (linkedMat && (ct === 'heatmap' || ct === 'contour' || ct === 'surface3d')) {
                                    const flat = linkedMat.data.flat().filter(Number.isFinite);
                                    const z0 = Math.min(...flat);
                                    const sp = Math.max(Math.max(...flat) - z0, 1e-9);
                                    const nr = Math.min(linkedMat.data.length, 16);
                                    const nc = Math.min(linkedMat.data[0]?.length ?? 1, 16);
                                    return Array.from({ length: nr }, (_, r) =>
                                      Array.from({ length: nc }, (_, c) => {
                                        const t =
                                          (linkedMat.data[Math.floor((r / nr) * linkedMat.data.length)][
                                            Math.floor((c / nc) * (linkedMat.data[0]?.length ?? 1))
                                          ] -
                                            z0) /
                                          sp;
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
                                        return (
                                          <rect
                                            key={`${s.c.id}-${i}`}
                                            x={38 + (i / Math.max(s.ys.length, 1)) * 256}
                                            y={my(yv)}
                                            width={bw}
                                            height={bh}
                                            fill={s.c.color}
                                            opacity={0.8}
                                          />
                                        );
                                      }),
                                    );
                                  }
                                  if (ct === 'ecdf') {
                                    return seriesData.map((s) => {
                                      const sorted = [...s.ys].sort((a, b) => a - b);
                                      const eMin = sorted[0] ?? 0;
                                      const eMax = sorted[sorted.length - 1] ?? 1;
                                      const pts = sorted.map(
                                        (v, i) =>
                                          `${(36 + ((v - eMin) / Math.max(eMax - eMin, 1e-9)) * 260).toFixed(1)},${(146 - ((i + 1) / Math.max(sorted.length, 1)) * 124).toFixed(1)}`,
                                      );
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

                      {item.type === 'image' && linkedImg && (
                        <img
                          src={linkedImg.previewDataUrl}
                          alt={linkedImg.name}
                          style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block', pointerEvents: 'none' }}
                        />
                      )}

                      {(item.type === 'label' || item.type === 'text') && (
                        <div
                          style={{
                            fontSize: item.fontSize ?? 14,
                            fontWeight: item.bold || item.type === 'label' ? 800 : 500,
                            fontStyle: item.italic ? 'italic' : 'normal',
                            textDecoration: item.underline ? 'underline' : 'none',
                            textAlign: item.textAlign ?? 'left',
                          }}
                        >
                          {renderRichSvgSpans(item.text ?? '')}
                        </div>
                      )}

                      {(item.type === 'rect' || item.type === 'circle' || item.type === 'ellipse' || item.type === 'line' || item.type === 'arrow' || item.type === 'bracket') && (
                        <svg width="100%" height="100%" viewBox={`0 0 ${item.width} ${item.height}`} style={{ display: 'block', overflow: 'visible' }}>
                          {item.type === 'rect' && (
                            <rect
                              x={2}
                              y={2}
                              width={Math.max(4, item.width - 4)}
                              height={Math.max(4, item.height - 4)}
                              rx={item.cornerRadius ?? 0}
                              fill={item.fillColor ?? 'rgba(37,99,235,0.12)'}
                              stroke={item.color ?? '#0f172a'}
                              strokeWidth={item.lineWidth ?? 2}
                            />
                          )}
                          {(item.type === 'circle' || item.type === 'ellipse') && (
                            <ellipse
                              cx={item.width / 2}
                              cy={item.height / 2}
                              rx={Math.max(4, item.width / 2 - 3)}
                              ry={Math.max(4, item.height / 2 - 3)}
                              fill={item.fillColor ?? 'rgba(37,99,235,0.12)'}
                              stroke={item.color ?? '#0f172a'}
                              strokeWidth={item.lineWidth ?? 2}
                            />
                          )}
                          {item.type === 'line' && (
                            <line
                              x1={2}
                              y1={item.height / 2}
                              x2={Math.max(4, item.width - 2)}
                              y2={item.height / 2}
                              stroke={item.color ?? '#0f172a'}
                              strokeWidth={item.lineWidth ?? 2}
                            />
                          )}
                          {item.type === 'arrow' && (
                            <g>
                              <line
                                x1={2}
                                y1={item.height / 2}
                                x2={Math.max(8, item.width - 10)}
                                y2={item.height / 2}
                                stroke={item.color ?? '#0f172a'}
                                strokeWidth={item.lineWidth ?? 2}
                              />
                              <polygon
                                points={`${item.width - 2},${item.height / 2} ${item.width - 12},${item.height / 2 - 5} ${item.width - 12},${item.height / 2 + 5}`}
                                fill={item.color ?? '#0f172a'}
                              />
                            </g>
                          )}
                          {item.type === 'bracket' && (
                            <g>
                              <polyline
                                points={`4,${item.height - 4} 4,14 ${item.width - 4},14 ${item.width - 4},${item.height - 4}`}
                                fill="none"
                                stroke={item.color ?? '#0f172a'}
                                strokeWidth={item.lineWidth ?? 1.8}
                              />
                              <text
                                x={item.width / 2}
                                y={10}
                                fontSize={item.fontSize ?? 11}
                                fontWeight="bold"
                                textAnchor="middle"
                                fill={item.color ?? '#0f172a'}
                              >
                                {item.text ?? '***'}
                              </text>
                            </g>
                          )}
                        </svg>
                      )}

                      {item.type === 'scalebar' && (
                        <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', alignItems: 'center' }}>
                          <div style={{ fontSize: 10.5, fontWeight: 700, marginBottom: 2 }}>
                            {item.scaleLength ?? 100} {item.scaleUnits ?? 'µm'}
                          </div>
                          <div style={{ width: '100%', height: Math.max(2, item.lineWidth ?? 3), background: item.color ?? '#0f172a' }} />
                        </div>
                      )}

                      {item.type === 'colorbar' && (
                        <div style={{ display: 'flex', alignItems: 'stretch', height: '100%', gap: 4 }}>
                          <div
                            style={{
                              width: 14,
                              height: '100%',
                              border: '1px solid #334155',
                              background:
                                item.cmap === 'coolwarm'
                                  ? 'linear-gradient(to bottom, #b40426, #dddcdc, #3b4cc0)'
                                  : item.cmap === 'grayscale'
                                    ? 'linear-gradient(to bottom, #ffffff, #000000)'
                                    : 'linear-gradient(to bottom, #fde725, #21918c, #440154)',
                            }}
                          />
                          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', fontSize: 9.5 }} className="mono">
                            <span>{item.vmax ?? 1}</span>
                            <span style={{ fontSize: 9, fontWeight: 700 }}>{item.text ?? 'Scale'}</span>
                            <span>{item.vmin ?? 0}</span>
                          </div>
                        </div>
                      )}

                      {/* 8-handle resize grips when exclusively selected & unlocked */}
                      {isSel && selectedIds.length === 1 && !isLocked && (
                        <>
                          {(['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as ResizeHandle[]).map((h) => {
                            const leftPos = h.includes('w') ? -5 : h.includes('e') ? item.width - 5 : item.width / 2 - 5;
                            const topPos = h.includes('n') ? -5 : h.includes('s') ? item.height - 5 : item.height / 2 - 5;
                            const cur =
                              h === 'nw' || h === 'se'
                                ? 'nwse-resize'
                                : h === 'ne' || h === 'sw'
                                  ? 'nesw-resize'
                                  : h === 'n' || h === 's'
                                    ? 'ns-resize'
                                    : 'ew-resize';
                            return (
                              <div
                                key={h}
                                onMouseDown={(e) => {
                                  e.stopPropagation();
                                  setDragState({
                                    kind: 'resize',
                                    itemId: item.id,
                                    handle: h,
                                    startX: e.clientX,
                                    startY: e.clientY,
                                    origX: item.x,
                                    origY: item.y,
                                    origW: item.width,
                                    origH: item.height,
                                  });
                                }}
                                style={{
                                  position: 'absolute',
                                  left: leftPos,
                                  top: topPos,
                                  width: 8,
                                  height: 8,
                                  background: '#ffffff',
                                  border: '1.5px solid var(--accent)',
                                  cursor: cur,
                                  zIndex: 99,
                                }}
                              />
                            );
                          })}
                        </>
                      )}
                    </div>
                  );
                })}

                {showRulers && (figure.guides?.length ?? 0) > 0 && (
                  <GuideLinesOverlay
                    guides={figure.guides ?? []}
                    widthPx={figure.width}
                    heightPx={figure.height}
                    onRemoveGuide={(gid) =>
                      mutateFigure((f) => ({
                        ...f,
                        guides: (f.guides ?? []).filter((gd) => gd.id !== gid),
                      }))
                    }
                  />
                )}

                {snapLines.map((ln, idx) =>
                  ln.orientation === 'v' ? (
                    <div
                      key={`f-snap-v-${idx}`}
                      style={{
                        position: 'absolute',
                        left: ln.pos,
                        top: 0,
                        bottom: 0,
                        width: 1,
                        borderLeft: '1px dashed #ec4899',
                        pointerEvents: 'none',
                      }}
                    />
                  ) : (
                    <div
                      key={`f-snap-h-${idx}`}
                      style={{
                        position: 'absolute',
                        top: ln.pos,
                        left: 0,
                        right: 0,
                        height: 1,
                        borderTop: '1px dashed #ec4899',
                        pointerEvents: 'none',
                      }}
                    />
                  ),
                )}

                {dragState?.kind === 'marquee' && (
                  <div
                    style={{
                      position: 'absolute',
                      left: Math.min(dragState.startX, dragState.curX),
                      top: Math.min(dragState.startY, dragState.curY),
                      width: Math.abs(dragState.curX - dragState.startX),
                      height: Math.abs(dragState.curY - dragState.startY),
                      border: '1px dashed #2563eb',
                      background: 'rgba(37, 99, 235, 0.12)',
                      pointerEvents: 'none',
                    }}
                  />
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {contextMenu && (
        <GraphContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          header={figure.name || 'Figure Composer'}
          items={contextMenuItems}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
};
