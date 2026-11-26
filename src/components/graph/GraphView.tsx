import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Maximize2,
  MousePointer,
  Move,
  Plus,
  RotateCcw,
  Sliders,
  Trash2,
  Type,
} from 'lucide-react';
import type {
  AxisConfig,
  CurveSeries,
  GraphAnnotation,
  GraphDocument,
  GraphoraProject,
  MatrixDocument,
} from '../../types/project';
import { computeAxisDomain, formatTickValue, mapValueToPixel } from '../../core/graph/axisMath';
import { downsampleLTTB } from '../../core/graph/lttb';
import { useAppStore } from '../../store/useAppStore';

interface Props {
  graph: GraphDocument;
  onOpenFit?: () => void;
  onOpenPeaks?: () => void;
  onOpenExport?: () => void;
}

interface ResolvedSeries {
  curve: CurveSeries;
  xs: number[];
  ys: number[];
  zs: number[];
  xLabels: string[];
  yErr: number[];
  xErr: number[];
}

function resolveCurveData(curve: CurveSeries, project: GraphoraProject): ResolvedSeries {
  if (curve.inlineX && curve.inlineY) {
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < Math.min(curve.inlineX.length, curve.inlineY.length); i += 1) {
      const xv = curve.inlineX[i];
      const yv = curve.inlineY[i];
      if (typeof xv === 'number' && Number.isFinite(xv) && typeof yv === 'number' && Number.isFinite(yv)) {
        xs.push(xv);
        ys.push(yv);
      }
    }
    return { curve, xs, ys, zs: [], xLabels: xs.map(String), yErr: [], xErr: [] };
  }

  const wb = project.workbooks.find((w) => w.id === curve.workbookId);
  const sh = wb?.sheets.find((s) => s.id === curve.sheetId);
  const xCol = sh?.columns.find((c) => c.id === curve.xColId);
  const yCol = sh?.columns.find((c) => c.id === curve.yColId);
  const zCol = curve.zColId ? sh?.columns.find((c) => c.id === curve.zColId) : undefined;
  const xErrCol = curve.xErrColId ? sh?.columns.find((c) => c.id === curve.xErrColId) : undefined;
  const yErrCol = curve.yErrColId ? sh?.columns.find((c) => c.id === curve.yErrColId) : undefined;

  if (!sh || !yCol) {
    return { curve, xs: [], ys: [], zs: [], xLabels: [], yErr: [], xErr: [] };
  }

  const masked = new Set([...(xCol?.maskedRows ?? []), ...(yCol.maskedRows ?? [])]);
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  const xLabels: string[] = [];
  const yErr: number[] = [];
  const xErr: number[] = [];

  for (let i = 0; i < sh.rowCount; i += 1) {
    if (masked.has(i)) continue;
    const rawY = yCol.values[i];
    const numY = typeof rawY === 'number' ? rawY : Number(rawY);
    if (!Number.isFinite(numY)) continue;

    const rawX = xCol ? xCol.values[i] : i + 1;
    const numX = typeof rawX === 'number' ? rawX : Number(rawX);
    xs.push(Number.isFinite(numX) ? numX : i);
    xLabels.push(rawX === null || rawX === undefined ? String(i + 1) : String(rawX));
    ys.push(numY);

    if (zCol) {
      const zv = Number(zCol.values[i]);
      zs.push(Number.isFinite(zv) ? zv : 0);
    }
    if (yErrCol) {
      const ev = Number(yErrCol.values[i]);
      yErr.push(Number.isFinite(ev) ? Math.abs(ev) : 0);
    }
    if (xErrCol) {
      const ev = Number(xErrCol.values[i]);
      xErr.push(Number.isFinite(ev) ? Math.abs(ev) : 0);
    }
  }

  // Calculated uncertainty error-bar modes
  if (curve.errorBar.mode === 'percent' && ys.length) {
    const pct = (curve.errorBar.percentValue ?? 5) / 100;
    yErr.splice(0, yErr.length, ...ys.map((v) => Math.abs(v * pct)));
  } else if (
    (curve.errorBar.mode === 'stddev' ||
      curve.errorBar.mode === 'stderr' ||
      curve.errorBar.mode === 'ci95') &&
    ys.length > 1
  ) {
    const mean = ys.reduce((a, b) => a + b, 0) / ys.length;
    const sd = Math.sqrt(ys.reduce((a, b) => a + (b - mean) ** 2, 0) / (ys.length - 1));
    const se = sd / Math.sqrt(ys.length);
    const val = curve.errorBar.mode === 'stddev' ? sd : curve.errorBar.mode === 'stderr' ? se : se * 1.96;
    yErr.splice(0, yErr.length, ...ys.map(() => val));
  }

  return { curve, xs, ys, zs, xLabels, yErr, xErr };
}

function drawSymbol(
  ctx: CanvasRenderingContext2D,
  shape: CurveSeries['symbol'],
  x: number,
  y: number,
  r: number,
  fill: string,
  stroke: string,
) {
  if (shape === 'none') return;
  ctx.save();
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  if (shape === 'circle') {
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  } else if (shape === 'square') {
    ctx.rect(x - r, y - r, r * 2, r * 2);
    ctx.fill();
    ctx.stroke();
  } else if (shape === 'triangle') {
    ctx.moveTo(x, y - r * 1.2);
    ctx.lineTo(x + r * 1.1, y + r);
    ctx.lineTo(x - r * 1.1, y + r);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (shape === 'diamond') {
    ctx.moveTo(x, y - r * 1.2);
    ctx.lineTo(x + r * 1.2, y);
    ctx.lineTo(x, y + r * 1.2);
    ctx.lineTo(x - r * 1.2, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (shape === 'cross') {
    ctx.strokeStyle = fill;
    ctx.lineWidth = 1.6;
    ctx.moveTo(x - r, y - r);
    ctx.lineTo(x + r, y + r);
    ctx.moveTo(x + r, y - r);
    ctx.lineTo(x - r, y + r);
    ctx.stroke();
  } else if (shape === 'plus') {
    ctx.strokeStyle = fill;
    ctx.lineWidth = 1.6;
    ctx.moveTo(x - r, y);
    ctx.lineTo(x + r, y);
    ctx.moveTo(x, y - r);
    ctx.lineTo(x, y + r);
    ctx.stroke();
  }
  ctx.restore();
}

function colormapColor(t: number, cmap: MatrixDocument['colormap']): string {
  const c = Math.max(0, Math.min(1, t));
  if (cmap === 'grayscale') {
    const g = Math.round(c * 255);
    return `rgb(${g},${g},${g})`;
  }
  if (cmap === 'coolwarm') {
    const r = Math.round(59 + c * 170);
    const g = Math.round(76 + (1 - Math.abs(c - 0.5) * 2) * 140);
    const b = Math.round(192 - c * 145);
    return `rgb(${r},${g},${b})`;
  }
  // Viridis-inspired perceptual scientific ramp
  const r = Math.round(68 + 185 * Math.pow(c, 1.5));
  const g = Math.round(1 + 225 * Math.sin(c * Math.PI * 0.65));
  const b = Math.round(84 + 90 * Math.sin(c * Math.PI) - 48 * c);
  return `rgb(${Math.max(0, Math.min(255, r))},${Math.max(0, Math.min(255, g))},${Math.max(0, Math.min(255, b))})`;
}

export const GraphView: React.FC<Props> = ({ graph, onOpenFit, onOpenPeaks, onOpenExport }) => {
  const { project, updateProject, selectedObject, setSelectedObject } = useAppStore();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 820, height: 520 });
  const [mode, setMode] = useState<'select' | 'pan' | 'add_text'>('select');
  const [hoverReadout, setHoverReadout] = useState<string>('');
  const [dragState, setDragState] = useState<{
    kind: 'legend' | 'annotation' | 'pan' | 'rotate3d';
    id?: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origXMax?: number;
    origYMax?: number;
  } | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setSize({ width: Math.max(420, el.clientWidth), height: Math.max(320, el.clientHeight) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const resolvedSeries = useMemo(
    () => graph.curves.filter((c) => c.visible).map((c) => resolveCurveData(c, project)),
    [graph.curves, project],
  );

  const primaryXAxis: AxisConfig =
    graph.axes.find((a) => a.position === 'bottom') ?? graph.axes[0];
  const primaryYAxis: AxisConfig =
    graph.axes.find((a) => a.position === 'left') ?? graph.axes[1] ?? graph.axes[0];

  const xDomain = useMemo(() => {
    const allX = resolvedSeries.flatMap((s) => s.xs);
    return computeAxisDomain(primaryXAxis, allX);
  }, [primaryXAxis, resolvedSeries]);

  const yDomain = useMemo(() => {
    const allY = resolvedSeries.flatMap((s) => {
      const base = [...s.ys];
      if (s.yErr.length === s.ys.length) {
        for (let i = 0; i < s.ys.length; i += 1) {
          base.push(s.ys[i] + s.yErr[i], s.ys[i] - s.yErr[i]);
        }
      }
      return base;
    });
    return computeAxisDomain(primaryYAxis, allY);
  }, [primaryYAxis, resolvedSeries]);

  const plotBox = useMemo(() => {
    const m = graph.style;
    return {
      left: m.marginLeft,
      top: m.marginTop,
      right: size.width - m.marginRight,
      bottom: size.height - m.marginBottom,
      width: Math.max(120, size.width - m.marginLeft - m.marginRight),
      height: Math.max(100, size.height - m.marginTop - m.marginBottom),
    };
  }, [graph.style, size]);

  const linkedMatrix = useMemo(
    () => (graph.matrixId ? project.matrices.find((m) => m.id === graph.matrixId) : undefined),
    [graph.matrixId, project.matrices],
  );

  const mutateGraph = useCallback(
    (fn: (g: GraphDocument) => GraphDocument, recordUndo = true) => {
      updateProject(
        (p) => ({
          ...p,
          graphs: p.graphs.map((gg) => (gg.id === graph.id ? fn(gg) : gg)),
        }),
        recordUndo,
      );
    },
    [graph.id, updateProject],
  );

  // Main High-DPI Canvas Renderer
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);

    // Background & plot area
    ctx.fillStyle = graph.style.backgroundColor;
    ctx.fillRect(0, 0, size.width, size.height);

    const { left, top, right, bottom, width, height } = plotBox;
    ctx.fillStyle = graph.style.plotBackground;
    ctx.fillRect(left, top, width, height);

    ctx.font = `${graph.style.fontWeight} ${graph.style.fontSize}px ${graph.style.fontFamily}`;

    // Title
    if (graph.title) {
      ctx.save();
      ctx.fillStyle = '#0f172a';
      ctx.font = `bold ${graph.style.fontSize + 3}px ${graph.style.fontFamily}`;
      ctx.textAlign = 'center';
      ctx.fillText(graph.title, left + width / 2, Math.max(22, top - 16));
      ctx.restore();
    }

    const specialType = graph.chartType;

    // Matrix Heatmap / Contour / Surface3D rendering
    if (linkedMatrix && (specialType === 'heatmap' || specialType === 'contour' || specialType === 'surface3d')) {
      const mat = linkedMatrix.data;
      const rows = mat.length;
      const cols = mat[0]?.length ?? 0;
      const flat = mat.flat().filter((v) => Number.isFinite(v));
      const zMin = Math.min(...flat);
      const zMax = Math.max(...flat);
      const span = Math.max(zMax - zMin, 1e-12);
      if (specialType === 'surface3d') {
        const yaw = ((graph.view3d?.yaw ?? 38) * Math.PI) / 180;
        const pitch = ((graph.view3d?.pitch ?? 28) * Math.PI) / 180;
        const cx = left + width / 2;
        const cy = top + height / 2 + 20;
        const scale = Math.min(width, height) * 0.42 * (graph.view3d?.zoom ?? 1);
        const proj = (nx: number, ny: number, nz: number) => {
          const rx = nx * Math.cos(yaw) - ny * Math.sin(yaw);
          const ry = nx * Math.sin(yaw) + ny * Math.cos(yaw);
          const py = ry * Math.sin(pitch) - nz * Math.cos(pitch);
          return { x: cx + rx * scale, y: cy + py * scale };
        };
        for (let r = 0; r < rows - 1; r += 1) {
          for (let c = 0; c < cols - 1; c += 1) {
            const nx0 = (c / (cols - 1)) * 2 - 1;
            const nx1 = ((c + 1) / (cols - 1)) * 2 - 1;
            const ny0 = (r / (rows - 1)) * 2 - 1;
            const ny1 = ((r + 1) / (rows - 1)) * 2 - 1;
            const nz00 = ((mat[r][c] - zMin) / span) * 1.1 - 0.3;
            const nz10 = ((mat[r][c + 1] - zMin) / span) * 1.1 - 0.3;
            const nz11 = ((mat[r + 1][c + 1] - zMin) / span) * 1.1 - 0.3;
            const nz01 = ((mat[r + 1][c] - zMin) / span) * 1.1 - 0.3;
            const p00 = proj(nx0, ny0, nz00);
            const p10 = proj(nx1, ny0, nz10);
            const p11 = proj(nx1, ny1, nz11);
            const p01 = proj(nx0, ny1, nz01);
            const avgT = (mat[r][c] + mat[r][c + 1] + mat[r + 1][c + 1] + mat[r + 1][c] - 4 * zMin) / (4 * span);
            ctx.fillStyle = colormapColor(avgT, linkedMatrix.colormap);
            ctx.strokeStyle = 'rgba(15,23,42,0.22)';
            ctx.beginPath();
            ctx.moveTo(p00.x, p00.y);
            ctx.lineTo(p10.x, p10.y);
            ctx.lineTo(p11.x, p11.y);
            ctx.lineTo(p01.x, p01.y);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
        }
      } else {
        const cw = width / Math.max(cols, 1);
        const ch = height / Math.max(rows, 1);
        for (let r = 0; r < rows; r += 1) {
          for (let c = 0; c < cols; c += 1) {
            const t = (mat[r][c] - zMin) / span;
            ctx.fillStyle = colormapColor(t, linkedMatrix.colormap);
            ctx.fillRect(left + c * cw, bottom - (r + 1) * ch, Math.ceil(cw), Math.ceil(ch));
          }
        }
        if (specialType === 'contour') {
          ctx.strokeStyle = 'rgba(255,255,255,0.75)';
          ctx.lineWidth = 1;
          const levels = 7;
          for (let lv = 1; lv < levels; lv += 1) {
            const target = zMin + (lv / levels) * span;
            for (let r = 0; r < rows - 1; r += 1) {
              for (let c = 0; c < cols - 1; c += 1) {
                const v00 = mat[r][c];
                const v10 = mat[r][c + 1];
                const v01 = mat[r + 1][c];
                if ((v00 - target) * (v10 - target) < 0 || (v00 - target) * (v01 - target) < 0) {
                  ctx.strokeRect(left + c * cw, bottom - (r + 1) * ch, 1.5, 1.5);
                }
              }
            }
          }
        }
      }
      ctx.strokeStyle = '#334155';
      ctx.strokeRect(left, top, width, height);
      return;
    }

    // Specialized Pie / Doughnut / Polar / Radar / Ternary radial plots
    if (specialType === 'pie' || specialType === 'doughnut') {
      const s = resolvedSeries[0];
      if (s && s.ys.length) {
        const vals = s.ys.map((v) => Math.max(0, v));
        const total = vals.reduce((a, b) => a + b, 0) || 1;
        const cx = left + width / 2;
        const cy = top + height / 2;
        const rad = Math.min(width, height) * 0.38;
        const palette = ['#1d4ed8', '#dc2626', '#059669', '#7c3aed', '#d97706', '#0891b2', '#db2777'];
        let angle = -Math.PI / 2;
        vals.forEach((v, i) => {
          const slice = (v / total) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.arc(cx, cy, rad, angle, angle + slice);
          ctx.closePath();
          ctx.fillStyle = palette[i % palette.length];
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2;
          ctx.stroke();
          angle += slice;
        });
        if (specialType === 'doughnut') {
          ctx.beginPath();
          ctx.arc(cx, cy, rad * 0.52, 0, Math.PI * 2);
          ctx.fillStyle = graph.style.plotBackground;
          ctx.fill();
        }
      }
      return;
    }

    if (specialType === 'polar' || specialType === 'radar') {
      const cx = left + width / 2;
      const cy = top + height / 2;
      const rad = Math.min(width, height) * 0.4;
      ctx.strokeStyle = '#cbd5e1';
      for (let ring = 1; ring <= 4; ring += 1) {
        ctx.beginPath();
        ctx.arc(cx, cy, (rad * ring) / 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (let sp = 0; sp < 8; sp += 1) {
        const a = (sp * Math.PI) / 4;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
        ctx.stroke();
      }
      for (const s of resolvedSeries) {
        const maxR = Math.max(...s.ys.map(Math.abs), 1e-6);
        ctx.beginPath();
        s.ys.forEach((rv, i) => {
          const theta =
            specialType === 'radar'
              ? (i / Math.max(s.ys.length, 1)) * Math.PI * 2 - Math.PI / 2
              : (s.xs[i] * Math.PI) / 180;
          const pr = (Math.abs(rv) / maxR) * rad;
          const px = cx + Math.cos(theta) * pr;
          const py = cy + Math.sin(theta) * pr;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        if (specialType === 'radar') ctx.closePath();
        ctx.strokeStyle = s.curve.color;
        ctx.lineWidth = s.curve.lineWidth;
        ctx.stroke();
      }
      return;
    }

    if (specialType === 'ternary') {
      const cx = left + width / 2;
      const hTri = Math.min(height * 0.85, (Math.sqrt(3) / 2) * width * 0.8);
      const side = (2 * hTri) / Math.sqrt(3);
      const topPt = { x: cx, y: top + (height - hTri) / 2 };
      const leftPt = { x: cx - side / 2, y: topPt.y + hTri };
      const rightPt = { x: cx + side / 2, y: topPt.y + hTri };
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(topPt.x, topPt.y);
      ctx.lineTo(rightPt.x, rightPt.y);
      ctx.lineTo(leftPt.x, leftPt.y);
      ctx.closePath();
      ctx.stroke();
      for (const s of resolvedSeries) {
        for (let i = 0; i < s.xs.length; i += 1) {
          const a = Math.max(0, s.xs[i]);
          const b = Math.max(0, s.ys[i]);
          const c = Math.max(0, s.zs[i] ?? 0);
          const sum = a + b + c || 1;
          const na = a / sum;
          const nb = b / sum;
          const nc = c / sum;
          const px = na * leftPt.x + nb * rightPt.x + nc * topPt.x;
          const py = na * leftPt.y + nb * rightPt.y + nc * topPt.y;
          drawSymbol(ctx, s.curve.symbol === 'none' ? 'circle' : s.curve.symbol, px, py, s.curve.symbolSize, s.curve.color, '#fff');
        }
      }
      return;
    }

    // 2D Cartesian Gridlines
    ctx.save();
    if (primaryXAxis.gridlines) {
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 0.8;
      for (const t of xDomain.ticks) {
        const px = mapValueToPixel(t, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
        if (px >= left && px <= right) {
          ctx.beginPath();
          ctx.moveTo(px, top);
          ctx.lineTo(px, bottom);
          ctx.stroke();
        }
      }
    }
    if (primaryYAxis.gridlines) {
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 0.8;
      for (const t of yDomain.ticks) {
        const py = mapValueToPixel(t, yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);
        if (py >= top && py <= bottom) {
          ctx.beginPath();
          ctx.moveTo(left, py);
          ctx.lineTo(right, py);
          ctx.stroke();
        }
      }
    }
    ctx.restore();

    // Clip to plot area before drawing data curves
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, width, height);
    ctx.clip();

    for (const s of resolvedSeries) {
      const c = s.curve;
      const cType = c.chartType || graph.chartType;
      const isSelectedCurve =
        selectedObject?.kind === 'curve' && selectedObject.curveId === c.id;

      ctx.save();
      ctx.globalAlpha = c.lineOpacity;
      ctx.strokeStyle = c.color;
      ctx.fillStyle = c.color;
      ctx.lineWidth = isSelectedCurve ? c.lineWidth + 1.5 : c.lineWidth;
      if (c.linePattern === 'dashed') ctx.setLineDash([7, 4]);
      else if (c.linePattern === 'dotted') ctx.setLineDash([2, 3]);
      else if (c.linePattern === 'dashdot') ctx.setLineDash([8, 3, 2, 3]);

      if (cType === 'histogram') {
        const vals = s.ys;
        if (vals.length) {
          const bins = Math.max(4, c.bins || Math.min(Math.ceil(Math.sqrt(vals.length)), 30));
          const vmin = Math.min(...vals);
          const vmax = Math.max(...vals);
          const bStep = Math.max((vmax - vmin) / bins, 1e-9);
          const counts = Array(bins).fill(0);
          for (const v of vals) {
            const bi = Math.min(bins - 1, Math.floor((v - vmin) / bStep));
            counts[bi] += 1;
          }
          const maxC = Math.max(...counts, 1);
          for (let bi = 0; bi < bins; bi += 1) {
            const bx0 = left + (bi / bins) * width;
            const bw = width / bins - 2;
            const bh = (counts[bi] / maxC) * (height * 0.9);
            ctx.fillStyle = c.color;
            ctx.globalAlpha = 0.72;
            ctx.fillRect(bx0 + 1, bottom - bh, Math.max(2, bw), bh);
            ctx.strokeStyle = '#0f172a';
            ctx.strokeRect(bx0 + 1, bottom - bh, Math.max(2, bw), bh);
          }
        }
        ctx.restore();
        continue;
      }

      if (cType === 'bar' || cType === 'column' || cType === 'horizontal_bar' || cType === 'stacked_bar') {
        const nBars = s.ys.length;
        const barW = Math.max(4, (width / Math.max(nBars, 1)) * 0.65);
        for (let i = 0; i < nBars; i += 1) {
          if (cType === 'horizontal_bar') {
            const by = top + ((i + 0.5) / Math.max(nBars, 1)) * height - barW / 2;
            const bw = mapValueToPixel(s.ys[i], yDomain.min, yDomain.max, left, right, 'linear', false) - left;
            ctx.fillRect(left, by, Math.max(2, bw), barW * 0.7);
          } else {
            const bx = left + ((i + 0.5) / Math.max(nBars, 1)) * width - barW / 2;
            const py = mapValueToPixel(s.ys[i], yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);
            const p0 = mapValueToPixel(Math.max(0, yDomain.min), yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);
            ctx.fillRect(bx, Math.min(py, p0), barW, Math.max(1, Math.abs(p0 - py)));
          }
        }
        ctx.restore();
        continue;
      }

      if (cType === 'box' || cType === 'violin') {
        const sorted = [...s.ys].sort((a, b) => a - b);
        if (sorted.length) {
          const q1 = sorted[Math.floor(sorted.length * 0.25)];
          const med = sorted[Math.floor(sorted.length * 0.5)];
          const q3 = sorted[Math.floor(sorted.length * 0.75)];
          const minV = sorted[0];
          const maxV = sorted[sorted.length - 1];
          const seriesIdx = resolvedSeries.indexOf(s);
          const cx = left + ((seriesIdx + 0.5) / Math.max(resolvedSeries.length, 1)) * width;
          const bw = Math.min(60, width * 0.22);
          const yQ1 = mapValueToPixel(q1, yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);
          const yQ3 = mapValueToPixel(q3, yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);
          const yMed = mapValueToPixel(med, yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);
          const yMin = mapValueToPixel(minV, yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);
          const yMax = mapValueToPixel(maxV, yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);

          if (cType === 'violin') {
            ctx.globalAlpha = 0.25;
            ctx.beginPath();
            for (let k = 0; k <= 24; k += 1) {
              const yVal = minV + (k / 24) * (maxV - minV);
              const bwHalf = bw * 0.7 * Math.exp(-0.5 * ((yVal - med) / Math.max((q3 - q1) * 0.8, 1e-6)) ** 2);
              const py = mapValueToPixel(yVal, yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);
              if (k === 0) ctx.moveTo(cx - bwHalf, py);
              else ctx.lineTo(cx - bwHalf, py);
            }
            for (let k = 24; k >= 0; k -= 1) {
              const yVal = minV + (k / 24) * (maxV - minV);
              const bwHalf = bw * 0.7 * Math.exp(-0.5 * ((yVal - med) / Math.max((q3 - q1) * 0.8, 1e-6)) ** 2);
              const py = mapValueToPixel(yVal, yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);
              ctx.lineTo(cx + bwHalf, py);
            }
            ctx.closePath();
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.stroke();
          }

          ctx.beginPath();
          ctx.moveTo(cx, yMin);
          ctx.lineTo(cx, yMax);
          ctx.stroke();
          ctx.fillStyle = c.color;
          ctx.globalAlpha = 0.3;
          ctx.fillRect(cx - bw / 2, yQ3, bw, Math.max(2, yQ1 - yQ3));
          ctx.globalAlpha = 1;
          ctx.strokeRect(cx - bw / 2, yQ3, bw, Math.max(2, yQ1 - yQ3));
          ctx.beginPath();
          ctx.moveTo(cx - bw / 2, yMed);
          ctx.lineTo(cx + bw / 2, yMed);
          ctx.stroke();
        }
        ctx.restore();
        continue;
      }

      // Standard XY / Line / Scatter / Area / Stem / Step / Bubble / Vector / Error bars
      const rawPts = s.xs.map((xv, i) => ({ x: xv, y: s.ys[i], origIndex: i }));
      const pts = rawPts.length > 4000 ? downsampleLTTB(rawPts, 2500) : rawPts;

      const mapped = pts
        .map((pt) => ({
          px: mapValueToPixel(pt.x, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed),
          py: mapValueToPixel(pt.y, yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed),
          origIndex: pt.origIndex,
        }))
        .filter((p) => Number.isFinite(p.px) && Number.isFinite(p.py));

      if (cType === 'area' && mapped.length > 1) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(mapped[0].px, bottom);
        mapped.forEach((p) => ctx.lineTo(p.px, p.py));
        ctx.lineTo(mapped[mapped.length - 1].px, bottom);
        ctx.closePath();
        ctx.globalAlpha = 0.22;
        ctx.fill();
        ctx.restore();
      }

      if (cType === 'stem') {
        const yZero = mapValueToPixel(0, yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);
        mapped.forEach((p) => {
          ctx.beginPath();
          ctx.moveTo(p.px, yZero);
          ctx.lineTo(p.px, p.py);
          ctx.stroke();
        });
      } else if (cType !== 'scatter' && cType !== 'bubble' && c.linePattern !== 'none' && mapped.length > 1) {
        ctx.beginPath();
        mapped.forEach((p, idx) => {
          if (idx === 0) ctx.moveTo(p.px, p.py);
          else if (cType === 'step') {
            ctx.lineTo(p.px, mapped[idx - 1].py);
            ctx.lineTo(p.px, p.py);
          } else {
            ctx.lineTo(p.px, p.py);
          }
        });
        ctx.stroke();
      }

      // Error bars
      if (s.yErr.length === s.ys.length || s.xErr.length === s.xs.length) {
        ctx.save();
        ctx.setLineDash([]);
        ctx.strokeStyle = c.errorBar.color || c.color;
        ctx.lineWidth = c.errorBar.lineWidth || 1.2;
        const cap = c.errorBar.capSize || 4;
        for (const p of mapped) {
          const i = p.origIndex;
          if (s.yErr[i] > 0) {
            const pyHi = mapValueToPixel(s.ys[i] + s.yErr[i], yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);
            const pyLo = mapValueToPixel(s.ys[i] - s.yErr[i], yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);
            ctx.beginPath();
            ctx.moveTo(p.px, pyHi);
            ctx.lineTo(p.px, pyLo);
            ctx.moveTo(p.px - cap, pyHi);
            ctx.lineTo(p.px + cap, pyHi);
            ctx.moveTo(p.px - cap, pyLo);
            ctx.lineTo(p.px + cap, pyLo);
            ctx.stroke();
          }
          if (s.xErr[i] > 0) {
            const pxHi = mapValueToPixel(s.xs[i] + s.xErr[i], xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
            const pxLo = mapValueToPixel(s.xs[i] - s.xErr[i], xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
            ctx.beginPath();
            ctx.moveTo(pxLo, p.py);
            ctx.lineTo(pxHi, p.py);
            ctx.moveTo(pxLo, p.py - cap);
            ctx.lineTo(pxLo, p.py + cap);
            ctx.moveTo(pxHi, p.py - cap);
            ctx.lineTo(pxHi, p.py + cap);
            ctx.stroke();
          }
        }
        ctx.restore();
      }

      // Symbols
      const sym = cType === 'scatter' && c.symbol === 'none' ? 'circle' : c.symbol;
      if (sym !== 'none' || cType === 'bubble') {
        const zMax = Math.max(...s.zs, 1);
        for (const p of mapped) {
          const radius = cType === 'bubble' ? 4 + (Math.abs(s.zs[p.origIndex] || 1) / zMax) * 14 : c.symbolSize;
          drawSymbol(ctx, sym === 'none' ? 'circle' : sym, p.px, p.py, radius, c.symbolFill || c.color, c.symbolBorder || '#ffffff');
        }
      }

      ctx.restore();
    }

    // Annotations inside plot clip
    for (const ann of graph.annotations) {
      const px = ann.normalized
        ? left + ann.x * width
        : mapValueToPixel(ann.x, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
      const py = ann.normalized
        ? top + ann.y * height
        : mapValueToPixel(ann.y, yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);
      ctx.save();
      ctx.strokeStyle = ann.color;
      ctx.fillStyle = ann.color;
      ctx.lineWidth = ann.lineWidth || 1.4;
      if (ann.type === 'hline') {
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(left, py);
        ctx.lineTo(right, py);
        ctx.stroke();
      } else if (ann.type === 'vline') {
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(px, top);
        ctx.lineTo(px, bottom);
        ctx.stroke();
      } else if (ann.type === 'text' && ann.text) {
        ctx.font = `600 ${ann.fontSize || graph.style.fontSize}px ${graph.style.fontFamily}`;
        ctx.fillText(ann.text, px, py);
      } else if (ann.type === 'arrow' && ann.x2 !== undefined && ann.y2 !== undefined) {
        const px2 = mapValueToPixel(ann.x2, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
        const py2 = mapValueToPixel(ann.y2, yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px2, py2);
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.restore(); // end clip

    // Axes & Ticks
    ctx.save();
    ctx.strokeStyle = '#1e293b';
    ctx.fillStyle = '#1e293b';
    ctx.lineWidth = 1.3;
    ctx.strokeRect(left, top, width, height);

    ctx.font = `${Math.max(10, graph.style.fontSize - 1)}px ${graph.style.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    for (const t of xDomain.ticks) {
      const px = mapValueToPixel(t, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
      if (px < left - 1 || px > right + 1) continue;
      ctx.beginPath();
      ctx.moveTo(px, bottom);
      ctx.lineTo(px, bottom + 5);
      ctx.stroke();
      ctx.fillText(formatTickValue(t, primaryXAxis.tickFormat, primaryXAxis.tickDecimals, primaryXAxis.scale), px, bottom + 8);
    }

    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const t of yDomain.ticks) {
      const py = mapValueToPixel(t, yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);
      if (py < top - 1 || py > bottom + 1) continue;
      ctx.beginPath();
      ctx.moveTo(left - 5, py);
      ctx.lineTo(left, py);
      ctx.stroke();
      ctx.fillText(formatTickValue(t, primaryYAxis.tickFormat, primaryYAxis.tickDecimals, primaryYAxis.scale), left - 8, py);
    }

    // Axis titles
    ctx.font = `600 ${graph.style.fontSize}px ${graph.style.fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    const xLabel = primaryXAxis.units ? `${primaryXAxis.title} (${primaryXAxis.units})` : primaryXAxis.title;
    ctx.fillText(xLabel, left + width / 2, size.height - 6);

    ctx.save();
    ctx.translate(16, top + height / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.textBaseline = 'top';
    const yLabel = primaryYAxis.units ? `${primaryYAxis.title} (${primaryYAxis.units})` : primaryYAxis.title;
    ctx.fillText(yLabel, 0, 0);
    ctx.restore();

    // Draggable Legend
    if (graph.style.showLegend && resolvedSeries.length > 0) {
      const lx = left + graph.style.legendX * width;
      const ly = top + graph.style.legendY * height;
      const rowH = 18;
      const boxW = Math.min(200, Math.max(120, Math.max(...resolvedSeries.map((s) => s.curve.name.length)) * 7 + 40));
      const boxH = resolvedSeries.length * rowH + 10;
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      ctx.fillRect(lx, ly, boxW, boxH);
      ctx.strokeRect(lx, ly, boxW, boxH);
      resolvedSeries.forEach((s, idx) => {
        const iy = ly + 13 + idx * rowH;
        ctx.strokeStyle = s.curve.color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(lx + 10, iy);
        ctx.lineTo(lx + 28, iy);
        ctx.stroke();
        ctx.fillStyle = '#0f172a';
        ctx.font = `500 ${graph.style.fontSize - 1}px ${graph.style.fontFamily}`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(s.curve.name.slice(0, 24), lx + 34, iy);
      });
    }
    ctx.restore();
  }, [graph, linkedMatrix, plotBox, primaryXAxis, primaryYAxis, resolvedSeries, selectedObject, size, xDomain, yDomain]);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (mode === 'add_text') {
      const ann: GraphAnnotation = {
        id: `ann-${crypto.randomUUID().slice(0, 6)}`,
        type: 'text',
        x: (mx - plotBox.left) / plotBox.width,
        y: (my - plotBox.top) / plotBox.height,
        text: 'Annotation',
        color: '#0f172a',
        fontSize: graph.style.fontSize,
        normalized: true,
      };
      mutateGraph((g) => ({ ...g, annotations: [...g.annotations, ann] }));
      setSelectedObject({ kind: 'annotation', graphId: graph.id, annotationId: ann.id });
      setMode('select');
      return;
    }

    if (graph.chartType === 'surface3d') {
      setDragState({
        kind: 'rotate3d',
        startX: mx,
        startY: my,
        origX: graph.view3d?.yaw ?? 38,
        origY: graph.view3d?.pitch ?? 28,
      });
      return;
    }

    // Check legend hit
    const lx = plotBox.left + graph.style.legendX * plotBox.width;
    const ly = plotBox.top + graph.style.legendY * plotBox.height;
    if (graph.style.showLegend && mx >= lx && mx <= lx + 160 && my >= ly && my <= ly + 80) {
      setDragState({
        kind: 'legend',
        startX: mx,
        startY: my,
        origX: graph.style.legendX,
        origY: graph.style.legendY,
      });
      return;
    }

    // Pan mode
    if (mode === 'pan' || e.shiftKey) {
      setDragState({
        kind: 'pan',
        startX: mx,
        startY: my,
        origX: xDomain.min,
        origY: yDomain.min,
        origXMax: xDomain.max,
        origYMax: yDomain.max,
      });
      return;
    }

    // Axis hit-test
    if (my > plotBox.bottom) {
      setSelectedObject({ kind: 'axis', graphId: graph.id, axisId: primaryXAxis.id });
      return;
    }
    if (mx < plotBox.left) {
      setSelectedObject({ kind: 'axis', graphId: graph.id, axisId: primaryYAxis.id });
      return;
    }

    setSelectedObject({ kind: 'graph', graphId: graph.id });
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (mx >= plotBox.left && mx <= plotBox.right && my >= plotBox.top && my <= plotBox.bottom) {
      let fx = (mx - plotBox.left) / plotBox.width;
      let fy = 1 - (my - plotBox.top) / plotBox.height;
      if (primaryXAxis.reversed) fx = 1 - fx;
      if (primaryYAxis.reversed) fy = 1 - fy;
      const dataX =
        primaryXAxis.scale === 'log' && xDomain.min > 0 && xDomain.max > 0
          ? Math.pow(10, Math.log10(xDomain.min) + fx * (Math.log10(xDomain.max) - Math.log10(xDomain.min)))
          : xDomain.min + fx * (xDomain.max - xDomain.min);
      const dataY =
        primaryYAxis.scale === 'log' && yDomain.min > 0 && yDomain.max > 0
          ? Math.pow(10, Math.log10(yDomain.min) + fy * (Math.log10(yDomain.max) - Math.log10(yDomain.min)))
          : yDomain.min + fy * (yDomain.max - yDomain.min);
      setHoverReadout(`X: ${dataX.toPrecision(5)}  |  Y: ${dataY.toPrecision(5)}`);
    } else {
      setHoverReadout('');
    }

    if (!dragState) return;
    if (dragState.kind === 'legend') {
      const nx = Math.max(0, Math.min(0.9, dragState.origX + (mx - dragState.startX) / plotBox.width));
      const ny = Math.max(0, Math.min(0.9, dragState.origY + (my - dragState.startY) / plotBox.height));
      mutateGraph(
        (g) => ({ ...g, style: { ...g.style, legendX: nx, legendY: ny } }),
        false,
      );
    } else if (dragState.kind === 'rotate3d') {
      const yaw = dragState.origX + (mx - dragState.startX) * 0.4;
      const pitch = Math.max(5, Math.min(85, dragState.origY + (my - dragState.startY) * 0.4));
      mutateGraph((g) => ({ ...g, view3d: { yaw, pitch, zoom: g.view3d?.zoom ?? 1 } }), false);
    } else if (dragState.kind === 'pan' && dragState.origXMax !== undefined && dragState.origYMax !== undefined) {
      const dxFrac = (mx - dragState.startX) / plotBox.width;
      const dyFrac = (my - dragState.startY) / plotBox.height;
      const xSpan = dragState.origXMax - dragState.origX;
      const ySpan = dragState.origYMax - dragState.origY;
      mutateGraph(
        (g) => ({
          ...g,
          axes: g.axes.map((a) => {
            if (a.id === primaryXAxis.id) {
              return { ...a, autoRange: false, min: dragState.origX - dxFrac * xSpan, max: dragState.origXMax! - dxFrac * xSpan };
            }
            if (a.id === primaryYAxis.id) {
              return { ...a, autoRange: false, min: dragState.origY + dyFrac * ySpan, max: dragState.origYMax! + dyFrac * ySpan };
            }
            return a;
          }),
        }),
        false,
      );
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (primaryXAxis.scale === 'log' || primaryYAxis.scale === 'log') return;
    const factor = e.deltaY > 0 ? 1.12 : 0.89;
    const xMid = (xDomain.min + xDomain.max) / 2;
    const yMid = (yDomain.min + yDomain.max) / 2;
    const xHalf = ((xDomain.max - xDomain.min) / 2) * factor;
    const yHalf = ((yDomain.max - yDomain.min) / 2) * factor;
    mutateGraph(
      (g) => ({
        ...g,
        axes: g.axes.map((a) => {
          if (a.id === primaryXAxis.id) return { ...a, autoRange: false, min: xMid - xHalf, max: xMid + xHalf };
          if (a.id === primaryYAxis.id) return { ...a, autoRange: false, min: yMid - yHalf, max: yMid + yHalf };
          return a;
        }),
      }),
      false,
    );
  };

  const allWarnings = [...xDomain.warnings, ...yDomain.warnings];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Graph Editor Toolbar */}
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
          className={`btn ${mode === 'select' ? 'btn-primary' : ''}`}
          onClick={() => setMode('select')}
        >
          <MousePointer size={13} /> Select
        </button>
        <button
          className={`btn ${mode === 'pan' ? 'btn-primary' : ''}`}
          onClick={() => setMode('pan')}
        >
          <Move size={13} /> Pan
        </button>
        <button
          className={`btn ${mode === 'add_text' ? 'btn-primary' : ''}`}
          onClick={() => setMode('add_text')}
        >
          <Type size={13} /> Add Text
        </button>
        <button
          className="btn"
          onClick={() =>
            mutateGraph((g) => ({
              ...g,
              axes: g.axes.map((a) => ({ ...a, autoRange: true, min: null, max: null })),
            }))
          }
          title="Reset axis auto-scaling"
        >
          <RotateCcw size={13} /> Auto-Fit
        </button>
        <button
          className="btn"
          onClick={() => {
            const ann: GraphAnnotation = {
              id: `ann-${crypto.randomUUID().slice(0, 6)}`,
              type: 'hline',
              x: 0,
              y: (yDomain.min + yDomain.max) / 2,
              color: '#dc2626',
            };
            mutateGraph((g) => ({ ...g, annotations: [...g.annotations, ann] }));
            setSelectedObject({ kind: 'annotation', graphId: graph.id, annotationId: ann.id });
          }}
        >
          <Plus size={13} /> Ref Line
        </button>
        {selectedObject?.kind === 'annotation' && selectedObject.graphId === graph.id && (
          <button
            className="btn btn-danger"
            onClick={() =>
              mutateGraph((g) => ({
                ...g,
                annotations: g.annotations.filter((a) => a.id !== selectedObject.annotationId),
              }))
            }
          >
            <Trash2 size={13} /> Delete Annotation
          </button>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto' }}>
          {onOpenFit && (
            <button className="btn" onClick={onOpenFit}>
              <Sliders size={13} /> Curve Fit
            </button>
          )}
          {onOpenPeaks && (
            <button className="btn" onClick={onOpenPeaks}>
              Peaks
            </button>
          )}
          {onOpenExport && (
            <button className="btn btn-primary" onClick={onOpenExport}>
              <Maximize2 size={13} /> Export Figure
            </button>
          )}
        </div>
      </div>

      {allWarnings.length > 0 && (
        <div className="alert alert-warn" style={{ margin: '6px 10px 0' }}>
          {allWarnings.join(' ')}
        </div>
      )}

      {/* Interactive Canvas */}
      <div ref={containerRef} style={{ flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden' }}>
        <canvas
          ref={canvasRef}
          onMouseDown={handleMouseDown}
          onMouseMove={handleMouseMove}
          onMouseUp={() => setDragState(null)}
          onMouseLeave={() => setDragState(null)}
          onWheel={handleWheel}
          style={{
            width: '100%',
            height: '100%',
            display: 'block',
            cursor: mode === 'pan' ? 'grab' : mode === 'add_text' ? 'crosshair' : 'default',
          }}
        />
        {hoverReadout && (
          <div
            className="mono"
            style={{
              position: 'absolute',
              right: 12,
              bottom: 8,
              background: 'rgba(15, 23, 42, 0.82)',
              color: '#f8fafc',
              padding: '3px 8px',
              borderRadius: 4,
              fontSize: 11,
              pointerEvents: 'none',
            }}
          >
            {hoverReadout}
          </div>
        )}
      </div>
    </div>
  );
};
