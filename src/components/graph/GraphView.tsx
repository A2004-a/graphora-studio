import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Grid,
  Layers,
  Magnet,
  Maximize2,
  MousePointer,
  Move,
  PanelLeft,
  Plus,
  RotateCcw,
  Ruler,
  Sliders,
  Trash2,
  Type,
  ZoomIn,
} from 'lucide-react';
import type {
  AxisConfig,
  CurveSeries,
  GraphAnnotation,
  GraphDocument,
  GraphLayer,
  GraphoraProject,
  MatrixDocument,
} from '../../types/project';
import { coerceAxisValue, computeAxisDomain, formatTickValue, mapValueToPixel } from '../../core/graph/axisMath';
import {
  computeParetoData,
  computePPPlotData,
  computeRoseBins,
  computeStreamlineSegments,
} from '../../core/graph/advancedPlots';
import { downsampleLTTB } from '../../core/graph/lttb';
import {
  computeSnapPosition,
  drawRichSciText,
  reorderZOrder,
  type LengthUnit,
  type SnapLine,
} from '../../core/graph/editorEngine';
import { createDefaultAxis } from '../../core/project/projectManager';
import { useAppStore } from '../../store/useAppStore';
import { GraphObjectPanel, type LayerNode, type ObjectNode } from './GraphObjectPanel';
import { GuideLinesOverlay, HorizontalRuler, VerticalRuler } from './PrecisionRulers';
import { GraphContextMenu, type ContextMenuItem } from './GraphContextMenu';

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
  yErrLow: number[];
  xErr: number[];
}

function resolveCurveData(curve: CurveSeries, project: GraphoraProject, xScale: AxisConfig['scale'] = 'linear'): ResolvedSeries {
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
    return { curve, xs, ys, zs: [], xLabels: xs.map(String), yErr: [], yErrLow: [], xErr: [] };
  }

  const wb = project.workbooks.find((w) => w.id === curve.workbookId);
  const sh = wb?.sheets.find((s) => s.id === curve.sheetId);
  const xCol = sh?.columns.find((c) => c.id === curve.xColId);
  const yCol = sh?.columns.find((c) => c.id === curve.yColId);
  const zCol = curve.zColId ? sh?.columns.find((c) => c.id === curve.zColId) : undefined;
  const xErrCol = curve.xErrColId ? sh?.columns.find((c) => c.id === curve.xErrColId) : undefined;
  const yErrCol = curve.yErrColId ? sh?.columns.find((c) => c.id === curve.yErrColId) : undefined;
  const yErrLowCol = curve.yErrLowColId ? sh?.columns.find((c) => c.id === curve.yErrLowColId) : undefined;

  if (!sh || !yCol) {
    return { curve, xs: [], ys: [], zs: [], xLabels: [], yErr: [], yErrLow: [], xErr: [] };
  }

  const masked = new Set([...(xCol?.maskedRows ?? []), ...(yCol.maskedRows ?? [])]);
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  const xLabels: string[] = [];
  const yErr: number[] = [];
  const yErrLow: number[] = [];
  const xErr: number[] = [];

  for (let i = 0; i < sh.rowCount; i += 1) {
    if (masked.has(i)) continue;
    const rawY = yCol.values[i];
    const numY = typeof rawY === 'number' ? rawY : Number(rawY);
    if (!Number.isFinite(numY)) continue;

    const rawX = xCol ? xCol.values[i] : i + 1;
    const numX = xScale === 'date' || xScale === 'time' ? coerceAxisValue(rawX, xScale) : typeof rawX === 'number' ? rawX : Number(rawX);
    xs.push(Number.isFinite(numX) ? numX : i);
    xLabels.push(rawX === null || rawX === undefined ? String(i + 1) : String(rawX));
    ys.push(numY);

    if (zCol) {
      const zv = Number(zCol.values[i]);
      zs.push(Number.isFinite(zv) ? zv : 0);
    }
    if (yErrCol) {
      const ev = Number(yErrCol.values[i]);
      const absEv = Number.isFinite(ev) ? Math.abs(ev) : 0;
      yErr.push(absEv);
      if (yErrLowCol) {
        const el = Number(yErrLowCol.values[i]);
        yErrLow.push(Number.isFinite(el) ? Math.abs(el) : absEv);
      } else {
        yErrLow.push(absEv);
      }
    } else if (yErrLowCol) {
      const el = Number(yErrLowCol.values[i]);
      yErr.push(0);
      yErrLow.push(Number.isFinite(el) ? Math.abs(el) : 0);
    }
    if (xErrCol) {
      const ev = Number(xErrCol.values[i]);
      xErr.push(Number.isFinite(ev) ? Math.abs(ev) : 0);
    }
  }

  // Calculated uncertainty error-bar modes
  if (curve.errorBar.mode === 'percent' && ys.length) {
    const pct = (curve.errorBar.percentValue ?? 5) / 100;
    const errs = ys.map((v) => Math.abs(v * pct));
    yErr.splice(0, yErr.length, ...errs);
    yErrLow.splice(0, yErrLow.length, ...errs);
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
    const errs = ys.map(() => val);
    yErr.splice(0, yErr.length, ...errs);
    yErrLow.splice(0, yErrLow.length, ...errs);
  }

  return { curve, xs, ys, zs, xLabels, yErr, yErrLow, xErr };
}

function drawSymbol(
  ctx: CanvasRenderingContext2D,
  shape: CurveSeries['symbol'],
  x: number,
  y: number,
  r: number,
  fill: string,
  stroke: string,
  strokeWidth = 1.1,
) {
  if (shape === 'none') return;
  ctx.save();
  ctx.fillStyle = fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = strokeWidth;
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
    ctx.lineWidth = Math.max(1.4, strokeWidth);
    ctx.moveTo(x - r, y);
    ctx.lineTo(x + r, y);
    ctx.moveTo(x, y - r);
    ctx.lineTo(x, y + r);
    ctx.stroke();
  } else if (shape === 'star') {
    const inner = r * 0.48;
    for (let i = 0; i < 10; i += 1) {
      const ang = -Math.PI / 2 + (i * Math.PI) / 5;
      const rad = i % 2 === 0 ? r * 1.15 : inner;
      const px = x + Math.cos(ang) * rad;
      const py = y + Math.sin(ang) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (shape === 'hexagon') {
    for (let i = 0; i < 6; i += 1) {
      const ang = -Math.PI / 6 + (i * Math.PI) / 3;
      const px = x + Math.cos(ang) * (r * 1.08);
      const py = y + Math.sin(ang) * (r * 1.08);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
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

interface RenderedPoint {
  px: number;
  py: number;
  x: number;
  y: number;
  index: number;
  curveId: string;
  seriesName: string;
  color: string;
}

/** Acklam inverse standard normal CDF approximation (~1e-9 accuracy). */
function normInv(p: number): number {
  const clamped = Math.max(1e-7, Math.min(1 - 1e-7, p));
  const a = [
    -3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2,
    1.383577518672690e2, -3.066479806614716e1, 2.506628277459239e0,
  ];
  const b = [
    -5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1,
  ];
  const c = [
    -7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838e0,
    -2.549732539343734e0, 4.374664141464968e0, 2.938163982698783e0,
  ];
  const d = [
    7.784695709041462e-3, 3.224671290700398e-1,
    2.445134137142996e0, 3.754408661907416e0,
  ];
  const plow = 0.02425;
  const phigh = 1 - plow;
  if (clamped < plow) {
    const q = Math.sqrt(-2 * Math.log(clamped));
    return (
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  if (phigh < clamped) {
    const q = Math.sqrt(-2 * Math.log(1 - clamped));
    return -(
      (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) /
      ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
    );
  }
  const q = clamped - 0.5;
  const r = q * q;
  return (
    ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) /
    (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
  );
}

/** Inverts pixel coordinates back to data units matching mapValueToPixel. */
function invertPixelToValue(
  px: number,
  minVal: number,
  maxVal: number,
  startPx: number,
  endPx: number,
  scale: AxisConfig['scale'],
  reversed: boolean,
): number {
  const denom = endPx - startPx || 1;
  let t = (px - startPx) / denom;
  if (reversed) t = 1 - t;
  if (scale === 'log' && minVal > 0 && maxVal > 0) {
    const lMin = Math.log10(minVal);
    const lMax = Math.log10(maxVal);
    return Math.pow(10, lMin + t * (lMax - lMin));
  }
  return minVal + t * (maxVal - minVal);
}

function computeGaussianKde(vals: number[]): { xs: number[]; ys: number[] } {
  if (vals.length === 0) return { xs: [], ys: [] };
  const sorted = [...vals].sort((a, b) => a - b);
  const n = sorted.length;
  const mean = sorted.reduce((a, b) => a + b, 0) / n;
  const std = n > 1 ? Math.sqrt(sorted.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 1;
  const span = Math.max(sorted[n - 1] - sorted[0], 1e-6);
  const bw = Math.max(1.06 * (std || span / 4) * Math.pow(n, -0.2), span * 0.04, 1e-5);
  const lo = sorted[0] - 2 * bw;
  const hi = sorted[n - 1] + 2 * bw;
  const steps = 120;
  const xs: number[] = [];
  const ys: number[] = [];
  const norm = 1 / (n * bw * Math.sqrt(2 * Math.PI));
  for (let i = 0; i < steps; i += 1) {
    const x = lo + (i / (steps - 1)) * (hi - lo);
    let acc = 0;
    for (let j = 0; j < n; j += 1) {
      const u = (x - sorted[j]) / bw;
      acc += Math.exp(-0.5 * u * u);
    }
    xs.push(x);
    ys.push(norm * acc);
  }
  return { xs, ys };
}

function computeShortTimeSpectrum(vals: number[]): number[][] {
  const win = Math.min(32, Math.max(8, Math.pow(2, Math.floor(Math.log2(Math.max(vals.length / 2, 8))))));
  const hop = Math.max(2, Math.floor(win / 4));
  const frames: number[][] = [];
  const bins = Math.floor(win / 2);
  for (let start = 0; start + win <= vals.length; start += hop) {
    const mags: number[] = [];
    for (let k = 0; k < bins; k += 1) {
      let re = 0;
      let im = 0;
      for (let t = 0; t < win; t += 1) {
        const hann = 0.5 * (1 - Math.cos((2 * Math.PI * t) / (win - 1)));
        const angle = (-2 * Math.PI * k * t) / win;
        const sample = vals[start + t] * hann;
        re += sample * Math.cos(angle);
        im += sample * Math.sin(angle);
      }
      mags.push(Math.hypot(re, im) / win);
    }
    frames.push(mags);
  }
  if (frames.length === 0) return [];
  // Transpose to [freqBin][timeFrame] for horizontal time rendering
  return Array.from({ length: bins }, (_, b) => frames.map((f) => f[b]));
}

function drawArrowHead(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, len = 8): void {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - len * Math.cos(angle - Math.PI / 6), y2 - len * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(x2 - len * Math.cos(angle + Math.PI / 6), y2 - len * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();
}

export const GraphView: React.FC<Props> = ({ graph, onOpenFit, onOpenPeaks, onOpenExport }) => {
  const { project, updateProject, selectedObject, setSelectedObject } = useAppStore();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const renderedPointsRef = useRef<RenderedPoint[]>([]);
  const [size, setSize] = useState({ width: 820, height: 520 });
  const [mode, setMode] = useState<
    | 'select'
    | 'pan'
    | 'zoom_box'
    | 'add_text'
    | 'add_arrow'
    | 'add_line'
    | 'add_rect'
    | 'add_ellipse'
    | 'add_bracket'
    | 'add_band'
    | 'add_callout'
  >('select');
  const [showObjectsPanel, setShowObjectsPanel] = useState(false);
  const [selectedAnnotationIds, setSelectedAnnotationIds] = useState<string[]>([]);
  const [snapLines, setSnapLines] = useState<SnapLine[]>([]);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [zoomHistory, setZoomHistory] = useState<{
    xMin: number | null;
    xMax: number | null;
    xAuto: boolean;
    yMin: number | null;
    yMax: number | null;
    yAuto: boolean;
  }[]>([]);
  const [hoverReadout, setHoverReadout] = useState<string>('');
  const [selectedPoint, setSelectedPoint] = useState<RenderedPoint | null>(null);
  const [zoomBox, setZoomBox] = useState<{ startX: number; startY: number; curX: number; curY: number } | null>(null);
  const [drawBox, setDrawBox] = useState<{ startX: number; startY: number; curX: number; curY: number } | null>(null);
  const [dragState, setDragState] = useState<{
    kind: 'legend' | 'annotation' | 'pan' | 'rotate3d' | 'zoom_box';
    id?: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origX2?: number;
    origY2?: number;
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

  const primaryXAxis: AxisConfig =
    graph.axes.find((a) => a.position === 'bottom') ?? graph.axes[0];
  const primaryYAxis: AxisConfig =
    graph.axes.find((a) => a.position === 'left') ?? graph.axes[1] ?? graph.axes[0];
  const rightAxis = graph.axes.find((a) => a.position === 'right');
  const topAxis = graph.axes.find((a) => a.position === 'top');

  const resolvedSeries = useMemo(
    () => graph.curves.filter((c) => c.visible).map((c) => resolveCurveData(c, project, primaryXAxis.scale)),
    [graph.curves, primaryXAxis.scale, project],
  );

  const precomputedDistributions = useMemo(() => {
    const map = new Map<string, { xs: number[]; ys: number[]; slope?: number; intercept?: number }>();
    for (const s of resolvedSeries) {
      const ct = s.curve.chartType || graph.chartType;
      if (ct === 'ecdf') {
        const sorted = [...s.ys].sort((a, b) => a - b);
        const xs: number[] = [];
        const ys: number[] = [];
        const n = sorted.length;
        for (let i = 0; i < n; i += 1) {
          xs.push(sorted[i], sorted[i]);
          ys.push(i / n, (i + 1) / n);
        }
        map.set(s.curve.id, { xs, ys });
      } else if (ct === 'density') {
        map.set(s.curve.id, computeGaussianKde(s.ys));
      } else if (ct === 'qq_plot') {
        const sorted = [...s.ys].sort((a, b) => a - b);
        const n = sorted.length;
        const xs = sorted.map((_, k) => normInv((k + 0.5) / Math.max(n, 1)));
        let slope = 1;
        let intercept = 0;
        if (n >= 2) {
          const z25 = normInv(0.25);
          const z75 = normInv(0.75);
          const y25 = sorted[Math.floor((n - 1) * 0.25)];
          const y75 = sorted[Math.floor((n - 1) * 0.75)];
          slope = (y75 - y25) / Math.max(z75 - z25, 1e-9);
          intercept = y25 - slope * z25;
        }
        map.set(s.curve.id, { xs, ys: sorted, slope, intercept });
      }
    }
    return map;
  }, [graph.chartType, resolvedSeries]);

  const primaryYSeries = useMemo(() => {
    if (!rightAxis) return resolvedSeries;
    const filtered = resolvedSeries.filter((s) => s.curve.yAxisId !== rightAxis.id);
    return filtered.length ? filtered : resolvedSeries;
  }, [resolvedSeries, rightAxis]);

  const rightYSeries = useMemo(
    () => (rightAxis ? resolvedSeries.filter((s) => s.curve.yAxisId === rightAxis.id) : []),
    [resolvedSeries, rightAxis],
  );

  const collectYValues = useCallback(
    (seriesList: ResolvedSeries[], includeStacks: boolean): number[] => {
      if (graph.chartType === 'ecdf' || graph.chartType === 'pp_plot') return [0, 1];
      if (graph.chartType === 'pareto' && seriesList.length > 0) {
        const vals = seriesList[0].ys.filter((v) => Number.isFinite(v));
        return [0, Math.max(...vals, 1) * 1.1];
      }
      if (graph.chartType === 'density' || graph.chartType === 'qq_plot') {
        return seriesList.flatMap((s) => precomputedDistributions.get(s.curve.id)?.ys ?? s.ys);
      }
      if (includeStacks && (graph.chartType === 'stacked_bar' || graph.chartType === 'stacked_area') && seriesList.length > 0) {
        const maxLen = Math.max(...seriesList.map((s) => s.ys.length), 0);
        const posSums = Array(maxLen).fill(0);
        const negSums = Array(maxLen).fill(0);
        for (const s of seriesList) {
          for (let i = 0; i < s.ys.length; i += 1) {
            if (s.ys[i] >= 0) posSums[i] += s.ys[i];
            else negSums[i] += s.ys[i];
          }
        }
        return [0, ...posSums, ...negSums];
      }
      if (graph.chartType === 'waterfall' && seriesList.length > 1) {
        const flat = seriesList.flatMap((s) => s.ys);
        const minV = flat.length ? Math.min(...flat) : 0;
        const maxV = flat.length ? Math.max(...flat) : 1;
        const step = Math.max((maxV - minV) * 0.45, 1e-6);
        return [minV, maxV + (seriesList.length - 1) * step];
      }
      if (graph.chartType === 'waterfall' && seriesList.length === 1) {
        const cum: number[] = [0];
        let acc = 0;
        for (const v of seriesList[0].ys) {
          acc += v;
          cum.push(acc);
        }
        return cum;
      }
      return seriesList.flatMap((s) => {
        const base = [...s.ys];
        if (s.yErr.length === s.ys.length) {
          for (let i = 0; i < s.ys.length; i += 1) {
            base.push(s.ys[i] + s.yErr[i], s.ys[i] - s.yErr[i]);
          }
        }
        return base;
      });
    },
    [graph.chartType, precomputedDistributions],
  );

  const xDomain = useMemo(() => {
    if (graph.chartType === 'pp_plot') return computeAxisDomain(primaryXAxis, [0, 1]);
    if (graph.chartType === 'pareto' && resolvedSeries.length > 0) {
      return computeAxisDomain(primaryXAxis, [-0.5, Math.max(resolvedSeries[0].ys.length - 0.5, 0.5)]);
    }
    if (graph.chartType === 'strip' && resolvedSeries.length > 0) {
      return computeAxisDomain(primaryXAxis, [0.4, resolvedSeries.length + 0.6]);
    }
    const allX =
      graph.chartType === 'ecdf' || graph.chartType === 'density' || graph.chartType === 'qq_plot'
        ? resolvedSeries.flatMap((s) => precomputedDistributions.get(s.curve.id)?.xs ?? s.xs)
        : resolvedSeries.flatMap((s) => s.xs);
    return computeAxisDomain(primaryXAxis, allX);
  }, [graph.chartType, precomputedDistributions, primaryXAxis, resolvedSeries]);

  const yDomain = useMemo(
    () => computeAxisDomain(primaryYAxis, collectYValues(primaryYSeries, true)),
    [collectYValues, primaryYAxis, primaryYSeries],
  );

  const rightYDomain = useMemo(
    () => (rightAxis ? computeAxisDomain(rightAxis, collectYValues(rightYSeries.length ? rightYSeries : primaryYSeries, false)) : null),
    [collectYValues, primaryYSeries, rightAxis, rightYSeries],
  );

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
    renderedPointsRef.current = [];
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

    if (graph.showGrid) {
      const sp = Math.max(8, graph.gridSpacing ?? 24);
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      for (let gx = sp; gx < size.width; gx += sp) {
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, size.height);
      }
      for (let gy = sp; gy < size.height; gy += sp) {
        ctx.moveTo(0, gy);
        ctx.lineTo(size.width, gy);
      }
      ctx.stroke();
      ctx.restore();
    }

    ctx.font = `${graph.style.fontWeight} ${graph.style.fontSize}px ${graph.style.fontFamily}`;

    // Title (supports TeX-style Greek symbols & ^super/_sub)
    if (graph.title) {
      drawRichSciText(
        ctx,
        graph.title,
        left + width / 2,
        Math.max(20, top - 16),
        graph.style.titleFontSize || graph.style.fontSize + 3,
        graph.style.fontFamily,
        { bold: true, align: 'center', color: graph.style.titleColor || '#0f172a' },
      );
    }

    const specialType = graph.chartType;

    // Matrix Heatmap / Contour / Spectrogram / Surface3D rendering
    if (
      linkedMatrix &&
      (specialType === 'heatmap' || specialType === 'contour' || specialType === 'surface3d' || specialType === 'spectrogram')
    ) {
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

    if (specialType === 'polar' || specialType === 'radar' || specialType === 'rose') {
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
      if (specialType === 'rose') {
        const maxRad = Math.max(
          1e-6,
          ...resolvedSeries.flatMap((s) => computeRoseBins(s.xs, s.ys).map((b) => b.radius)),
        );
        for (const s of resolvedSeries) {
          const bins = computeRoseBins(s.xs, s.ys);
          ctx.fillStyle = `${s.curve.color}77`;
          ctx.strokeStyle = s.curve.color;
          ctx.lineWidth = 1.3;
          for (const b of bins) {
            if (b.radius <= 0) continue;
            const r = (b.radius / maxRad) * rad;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.arc(cx, cy, r, b.angleCenterRad - b.angleWidthRad / 2, b.angleCenterRad + b.angleWidthRad / 2);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          }
        }
        return;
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

    // 3D Scatter & 3D Trajectory Plot
    if (specialType === 'scatter3d' || specialType === 'line3d') {
      const allX3 = resolvedSeries.flatMap((s) => s.xs);
      const allY3 = resolvedSeries.flatMap((s) => s.ys);
      const allZ3 = resolvedSeries.flatMap((s) => (s.zs.length === s.ys.length ? s.zs : s.ys.map((_, i) => i)));
      const xMin3 = allX3.length ? Math.min(...allX3) : 0;
      const xMax3 = allX3.length ? Math.max(...allX3) : 1;
      const yMin3 = allY3.length ? Math.min(...allY3) : 0;
      const yMax3 = allY3.length ? Math.max(...allY3) : 1;
      const zMin3 = allZ3.length ? Math.min(...allZ3) : 0;
      const zMax3 = allZ3.length ? Math.max(...allZ3) : 1;
      const norm = (v: number, lo: number, hi: number) => ((v - lo) / Math.max(hi - lo, 1e-12)) * 1.8 - 0.9;
      const yaw = ((graph.view3d?.yaw ?? 38) * Math.PI) / 180;
      const pitch = ((graph.view3d?.pitch ?? 28) * Math.PI) / 180;
      const cx = left + width / 2;
      const cy = top + height / 2 + 12;
      const scale3 = Math.min(width, height) * 0.4 * (graph.view3d?.zoom ?? 1);
      const proj = (nx: number, ny: number, nz: number) => {
        const rx = nx * Math.cos(yaw) - ny * Math.sin(yaw);
        const ry = nx * Math.sin(yaw) + ny * Math.cos(yaw);
        const py = ry * Math.sin(pitch) - nz * Math.cos(pitch);
        const depth = ry * Math.cos(pitch) + nz * Math.sin(pitch);
        return { x: cx + rx * scale3, y: cy + py * scale3, depth };
      };

      // Wireframe axes cube
      ctx.save();
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 1;
      const corners = [
        proj(-0.9, -0.9, -0.9), proj(0.9, -0.9, -0.9), proj(0.9, 0.9, -0.9), proj(-0.9, 0.9, -0.9),
        proj(-0.9, -0.9, 0.9), proj(0.9, -0.9, 0.9), proj(0.9, 0.9, 0.9), proj(-0.9, 0.9, 0.9),
      ];
      const edges = [
        [0, 1], [1, 2], [2, 3], [3, 0],
        [4, 5], [5, 6], [6, 7], [7, 4],
        [0, 4], [1, 5], [2, 6], [3, 7],
      ];
      for (const [a, b] of edges) {
        ctx.beginPath();
        ctx.moveTo(corners[a].x, corners[a].y);
        ctx.lineTo(corners[b].x, corners[b].y);
        ctx.stroke();
      }
      const depthPts: Array<{ x: number; y: number; depth: number; r: number; fill: string; pt: RenderedPoint }> = [];
      for (const s of resolvedSeries) {
        const zs3 = s.zs.length === s.ys.length ? s.zs : s.ys.map((_, i) => i);
        const projected = s.ys.map((yv, i) => {
          const p = proj(norm(s.xs[i], xMin3, xMax3), norm(yv, yMin3, yMax3), norm(zs3[i], zMin3, zMax3));
          return { ...p, i, xVal: s.xs[i], yVal: yv };
        });
        if (specialType === 'line3d' && projected.length > 1) {
          ctx.strokeStyle = s.curve.color;
          ctx.lineWidth = s.curve.lineWidth;
          ctx.beginPath();
          projected.forEach((p, idx) => {
            if (idx === 0) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          });
          ctx.stroke();
        }
        projected.forEach((p) => {
          const pt: RenderedPoint = {
            px: p.x,
            py: p.y,
            x: p.xVal,
            y: p.yVal,
            index: p.i,
            curveId: s.curve.id,
            seriesName: s.curve.name,
            color: s.curve.color,
          };
          renderedPointsRef.current.push(pt);
          depthPts.push({ x: p.x, y: p.y, depth: p.depth, r: Math.max(3.5, s.curve.symbolSize), fill: s.curve.color, pt });
        });
      }
      depthPts.sort((a, b) => a.depth - b.depth);
      if (specialType === 'scatter3d' || depthPts.length < 300) {
        for (const dp of depthPts) {
          drawSymbol(ctx, 'circle', dp.x, dp.y, dp.r, dp.fill, '#ffffff');
        }
      }
      ctx.restore();
      return;
    }

    // Curve-backed fallback Spectrogram (when not linked to MatrixDocument)
    if (specialType === 'spectrogram' && !linkedMatrix && resolvedSeries[0]?.ys.length) {
      const spec = computeShortTimeSpectrum(resolvedSeries[0].ys);
      if (spec.length > 0 && spec[0].length > 0) {
        const rows = spec.length;
        const cols = spec[0].length;
        const flat = spec.flat();
        const zMin = Math.min(...flat);
        const span = Math.max(Math.max(...flat) - zMin, 1e-12);
        const cw = width / cols;
        const ch = height / rows;
        for (let r = 0; r < rows; r += 1) {
          for (let c = 0; c < cols; c += 1) {
            ctx.fillStyle = colormapColor((spec[r][c] - zMin) / span, 'viridis');
            ctx.fillRect(left + c * cw, bottom - (r + 1) * ch, Math.ceil(cw), Math.ceil(ch));
          }
        }
        ctx.strokeStyle = '#334155';
        ctx.strokeRect(left, top, width, height);
        return;
      }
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
    if (primaryXAxis.minorGridlines && xDomain.minorTicks.length) {
      ctx.strokeStyle = '#cbd5e1';
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 0.6;
      ctx.setLineDash([2, 3]);
      for (const mt of xDomain.minorTicks) {
        const px = mapValueToPixel(mt, xDomain.min, xDomain.max, left, left + width, primaryXAxis.scale, primaryXAxis.reversed);
        if (Number.isFinite(px)) {
          ctx.beginPath();
          ctx.moveTo(px, top);
          ctx.lineTo(px, top + height);
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    if (primaryYAxis.minorGridlines && yDomain.minorTicks.length) {
      ctx.strokeStyle = '#cbd5e1';
      ctx.globalAlpha = 0.45;
      ctx.lineWidth = 0.6;
      ctx.setLineDash([2, 3]);
      for (const mt of yDomain.minorTicks) {
        const py = mapValueToPixel(mt, yDomain.min, yDomain.max, top + height, top, primaryYAxis.scale, primaryYAxis.reversed);
        if (Number.isFinite(py)) {
          ctx.beginPath();
          ctx.moveTo(left, py);
          ctx.lineTo(left + width, py);
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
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

    const posBarStack: number[] = [];
    const negBarStack: number[] = [];
    const areaStack: number[] = [];
    const groupedBarSeries = resolvedSeries.filter((rs) => (rs.curve.chartType || graph.chartType) === 'grouped_bar');

    for (let sIdx = 0; sIdx < resolvedSeries.length; sIdx += 1) {
      const s = resolvedSeries[sIdx];
      const c = s.curve;
      const cType = c.chartType || graph.chartType;
      const isSelectedCurve =
        selectedObject?.kind === 'curve' && selectedObject.curveId === c.id;
      const useRightY = Boolean(rightAxis && c.yAxisId === rightAxis.id);
      const yAx = useRightY && rightAxis ? rightAxis : primaryYAxis;
      const yDom = useRightY && rightYDomain ? rightYDomain : yDomain;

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

      if (cType === 'stacked_bar') {
        const nBars = s.ys.length;
        const barW = Math.max(4, (width / Math.max(nBars, 1)) * 0.65);
        for (let i = 0; i < nBars; i += 1) {
          const val = s.ys[i];
          const base = val >= 0 ? (posBarStack[i] ?? 0) : (negBarStack[i] ?? 0);
          const next = base + val;
          if (val >= 0) posBarStack[i] = next;
          else negBarStack[i] = next;
          const bx = left + ((i + 0.5) / Math.max(nBars, 1)) * width - barW / 2;
          const pBase = mapValueToPixel(base, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
          const pNext = mapValueToPixel(next, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
          ctx.fillRect(bx, Math.min(pBase, pNext), barW, Math.max(1, Math.abs(pBase - pNext)));
          ctx.strokeStyle = 'rgba(255,255,255,0.6)';
          ctx.lineWidth = 0.8;
          ctx.strokeRect(bx, Math.min(pBase, pNext), barW, Math.max(1, Math.abs(pBase - pNext)));
          renderedPointsRef.current.push({ px: bx + barW / 2, py: pNext, x: s.xs[i], y: val, index: i, curveId: c.id, seriesName: c.name, color: c.color });
        }
        ctx.restore();
        continue;
      }

      if (cType === 'grouped_bar') {
        const nBars = s.ys.length;
        const nGroups = Math.max(groupedBarSeries.length, 1);
        const gIdx = Math.max(0, groupedBarSeries.indexOf(s));
        const slotW = (width / Math.max(nBars, 1)) * 0.72;
        const subW = Math.max(3, slotW / nGroups - 1);
        for (let i = 0; i < nBars; i += 1) {
          const cxSlot = left + ((i + 0.5) / Math.max(nBars, 1)) * width;
          const bx = cxSlot - slotW / 2 + gIdx * (slotW / nGroups);
          const py = mapValueToPixel(s.ys[i], yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
          const p0 = mapValueToPixel(Math.max(0, yDom.min), yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
          ctx.fillRect(bx, Math.min(py, p0), subW, Math.max(1, Math.abs(p0 - py)));
          renderedPointsRef.current.push({ px: bx + subW / 2, py, x: s.xs[i], y: s.ys[i], index: i, curveId: c.id, seriesName: c.name, color: c.color });
        }
        ctx.restore();
        continue;
      }

      if (cType === 'bar' || cType === 'column' || cType === 'horizontal_bar') {
        const nBars = s.ys.length;
        const barW = Math.max(4, (width / Math.max(nBars, 1)) * 0.65);
        for (let i = 0; i < nBars; i += 1) {
          if (cType === 'horizontal_bar') {
            const by = top + ((i + 0.5) / Math.max(nBars, 1)) * height - barW / 2;
            const bw = mapValueToPixel(s.ys[i], yDom.min, yDom.max, left, right, 'linear', false) - left;
            ctx.fillRect(left, by, Math.max(2, bw), barW * 0.7);
            renderedPointsRef.current.push({ px: left + Math.max(2, bw), py: by + barW * 0.35, x: s.xs[i], y: s.ys[i], index: i, curveId: c.id, seriesName: c.name, color: c.color });
          } else {
            const bx = left + ((i + 0.5) / Math.max(nBars, 1)) * width - barW / 2;
            const py = mapValueToPixel(s.ys[i], yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
            const p0 = mapValueToPixel(Math.max(0, yDom.min), yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
            ctx.fillRect(bx, Math.min(py, p0), barW, Math.max(1, Math.abs(p0 - py)));
            renderedPointsRef.current.push({ px: bx + barW / 2, py, x: s.xs[i], y: s.ys[i], index: i, curveId: c.id, seriesName: c.name, color: c.color });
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

      if (cType === 'stacked_area') {
        const mappedTop: { px: number; py: number; origIndex: number }[] = [];
        const mappedBot: { px: number; py: number }[] = [];
        for (let i = 0; i < s.xs.length; i += 1) {
          const base = areaStack[i] ?? 0;
          const topVal = base + s.ys[i];
          areaStack[i] = topVal;
          const px = mapValueToPixel(s.xs[i], xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
          const pyTop = mapValueToPixel(topVal, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
          const pyBot = mapValueToPixel(base, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
          if (Number.isFinite(px) && Number.isFinite(pyTop) && Number.isFinite(pyBot)) {
            mappedTop.push({ px, py: pyTop, origIndex: i });
            mappedBot.push({ px, py: pyBot });
            renderedPointsRef.current.push({ px, py: pyTop, x: s.xs[i], y: s.ys[i], index: i, curveId: c.id, seriesName: c.name, color: c.color });
          }
        }
        if (mappedTop.length > 1) {
          ctx.save();
          ctx.beginPath();
          mappedTop.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.px, p.py) : ctx.lineTo(p.px, p.py)));
          for (let j = mappedBot.length - 1; j >= 0; j -= 1) ctx.lineTo(mappedBot[j].px, mappedBot[j].py);
          ctx.closePath();
          ctx.globalAlpha = 0.28;
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.beginPath();
          mappedTop.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.px, p.py) : ctx.lineTo(p.px, p.py)));
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
        continue;
      }

      if (cType === 'ecdf' || cType === 'density') {
        const dist = precomputedDistributions.get(c.id);
        if (dist && dist.xs.length > 1) {
          const mappedD = dist.xs
            .map((xv, i) => ({
              px: mapValueToPixel(xv, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed),
              py: mapValueToPixel(dist.ys[i], yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed),
              x: xv,
              y: dist.ys[i],
              i,
            }))
            .filter((p) => Number.isFinite(p.px) && Number.isFinite(p.py));
          if (mappedD.length > 1) {
            if (cType === 'density') {
              ctx.save();
              ctx.beginPath();
              ctx.moveTo(mappedD[0].px, bottom);
              mappedD.forEach((p) => ctx.lineTo(p.px, p.py));
              ctx.lineTo(mappedD[mappedD.length - 1].px, bottom);
              ctx.closePath();
              ctx.globalAlpha = 0.22;
              ctx.fill();
              ctx.restore();
            }
            ctx.beginPath();
            mappedD.forEach((p, idx) => {
              if (idx === 0) ctx.moveTo(p.px, p.py);
              else ctx.lineTo(p.px, p.py);
              if (idx % 4 === 0) {
                renderedPointsRef.current.push({ px: p.px, py: p.py, x: p.x, y: p.y, index: p.i, curveId: c.id, seriesName: c.name, color: c.color });
              }
            });
            ctx.stroke();
          }
        }
        ctx.restore();
        continue;
      }

      if (cType === 'qq_plot') {
        const dist = precomputedDistributions.get(c.id);
        if (dist && dist.xs.length > 0) {
          const zLo = dist.xs[0];
          const zHi = dist.xs[dist.xs.length - 1];
          const slope = dist.slope ?? 1;
          const intercept = dist.intercept ?? 0;
          ctx.save();
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(
            mapValueToPixel(zLo, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed),
            mapValueToPixel(slope * zLo + intercept, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed),
          );
          ctx.lineTo(
            mapValueToPixel(zHi, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed),
            mapValueToPixel(slope * zHi + intercept, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed),
          );
          ctx.stroke();
          ctx.restore();

          dist.xs.forEach((zx, i) => {
            const px = mapValueToPixel(zx, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
            const py = mapValueToPixel(dist.ys[i], yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
            if (Number.isFinite(px) && Number.isFinite(py)) {
              drawSymbol(ctx, c.symbol === 'none' ? 'circle' : c.symbol, px, py, Math.max(3.5, c.symbolSize), c.color, '#ffffff');
              renderedPointsRef.current.push({ px, py, x: zx, y: dist.ys[i], index: i, curveId: c.id, seriesName: c.name, color: c.color });
            }
          });
        }
        ctx.restore();
        continue;
      }

      if (cType === 'waterfall') {
        if (resolvedSeries.length > 1) {
          const flatAll = resolvedSeries.flatMap((rs) => rs.ys);
          const span = Math.max(Math.max(...flatAll) - Math.min(...flatAll), 1e-6);
          const ridgeOffset = resolvedSeries.indexOf(s) * span * 0.45;
          const ridgePts = s.xs.map((xv, i) => ({
            px: mapValueToPixel(xv, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed),
            py: mapValueToPixel(s.ys[i] + ridgeOffset, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed),
            origIndex: i,
          }));
          if (ridgePts.length > 1) {
            const basePy = mapValueToPixel(yDom.min + ridgeOffset, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(ridgePts[0].px, basePy);
            ridgePts.forEach((p) => ctx.lineTo(p.px, p.py));
            ctx.lineTo(ridgePts[ridgePts.length - 1].px, basePy);
            ctx.closePath();
            ctx.fillStyle = graph.style.plotBackground;
            ctx.fill();
            ctx.globalAlpha = 0.22;
            ctx.fillStyle = c.color;
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.beginPath();
            ridgePts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.px, p.py) : ctx.lineTo(p.px, p.py)));
            ctx.stroke();
            ctx.restore();
          }
        } else {
          const nBars = s.ys.length;
          const barW = Math.max(6, (width / Math.max(nBars, 1)) * 0.62);
          let running = 0;
          let prevRight = 0;
          let prevEndPy = 0;
          for (let i = 0; i < nBars; i += 1) {
            const next = running + s.ys[i];
            const bx = left + ((i + 0.5) / Math.max(nBars, 1)) * width - barW / 2;
            const pStart = mapValueToPixel(running, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
            const pEnd = mapValueToPixel(next, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
            ctx.fillStyle = s.ys[i] >= 0 ? '#059669' : '#dc2626';
            ctx.fillRect(bx, Math.min(pStart, pEnd), barW, Math.max(2, Math.abs(pEnd - pStart)));
            if (i > 0) {
              ctx.save();
              ctx.setLineDash([3, 3]);
              ctx.strokeStyle = '#64748b';
              ctx.beginPath();
              ctx.moveTo(prevRight, prevEndPy);
              ctx.lineTo(bx, pStart);
              ctx.stroke();
              ctx.restore();
            }
            renderedPointsRef.current.push({ px: bx + barW / 2, py: pEnd, x: s.xs[i], y: next, index: i, curveId: c.id, seriesName: c.name, color: c.color });
            running = next;
            prevRight = bx + barW;
            prevEndPy = pEnd;
          }
        }
        ctx.restore();
        continue;
      }

      if (cType === 'vector') {
        const hasErrVec = s.xErr.length === s.xs.length && s.yErr.length === s.ys.length;
        for (let i = 0; i < s.xs.length; i += 1) {
          const px = mapValueToPixel(s.xs[i], xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
          const py = mapValueToPixel(s.ys[i], yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
          let vx = 1;
          let vy = 0;
          if (hasErrVec) {
            vx = s.xErr[i];
            vy = s.yErr[i];
          } else if (s.zs.length === s.xs.length) {
            vx = Math.cos(s.zs[i]);
            vy = Math.sin(s.zs[i]);
          } else if (s.xs.length > 1) {
            const ni = Math.min(i + 1, s.xs.length - 1);
            const pi = Math.max(i - 1, 0);
            vx = s.xs[ni] - s.xs[pi];
            vy = s.ys[ni] - s.ys[pi];
          }
          const mag = Math.hypot(vx, vy) || 1;
          const px2 = px + (vx / mag) * 26;
          const py2 = py - (vy / mag) * 26;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.lineTo(px2, py2);
          ctx.stroke();
          drawArrowHead(ctx, px, py, px2, py2, 7);
          renderedPointsRef.current.push({ px, py, x: s.xs[i], y: s.ys[i], index: i, curveId: c.id, seriesName: c.name, color: c.color });
        }
        ctx.restore();
        continue;
      }

      if (cType === 'streamline') {
        const hasErrVec = s.xErr.length === s.xs.length && s.yErr.length === s.ys.length;
        const uArr = hasErrVec
          ? s.xErr
          : s.zs.length === s.xs.length
            ? s.zs.map((a) => Math.cos(a))
            : s.xs.map((_, i) => s.xs[Math.min(i + 1, s.xs.length - 1)] - s.xs[Math.max(i - 1, 0)]);
        const vArr = hasErrVec
          ? s.yErr
          : s.zs.length === s.xs.length
            ? s.zs.map((a) => Math.sin(a))
            : s.ys.map((_, i) => s.ys[Math.min(i + 1, s.ys.length - 1)] - s.ys[Math.max(i - 1, 0)]);
        const paths = computeStreamlineSegments(s.xs, s.ys, uArr, vArr, 16);
        for (const path of paths) {
          ctx.beginPath();
          path.points.forEach((pt, idx) => {
            const px = mapValueToPixel(pt.x, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
            const py = mapValueToPixel(pt.y, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.stroke();
          if (path.points.length >= 2) {
            const mid = Math.floor(path.points.length / 2);
            const p0 = path.points[mid - 1];
            const p1 = path.points[mid];
            drawArrowHead(
              ctx,
              mapValueToPixel(p0.x, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed),
              mapValueToPixel(p0.y, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed),
              mapValueToPixel(p1.x, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed),
              mapValueToPixel(p1.y, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed),
              6,
            );
          }
        }
        ctx.restore();
        continue;
      }

      if (cType === 'pareto') {
        const items = computeParetoData(s.xLabels, s.ys);
        const bw = Math.max(8, (width / Math.max(items.length, 1)) * 0.56);
        const baseY = mapValueToPixel(0, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
        const cumPts: { px: number; py: number }[] = [];
        items.forEach((it, idx) => {
          const px = mapValueToPixel(idx, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
          const py = mapValueToPixel(it.value, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
          ctx.fillStyle = `${c.color}cc`;
          ctx.fillRect(px - bw / 2, Math.min(py, baseY), bw, Math.abs(baseY - py));
          const pctPy = bottom - (it.cumPercent / 100) * height;
          cumPts.push({ px, py: pctPy });
          renderedPointsRef.current.push({ px, py, x: idx, y: it.value, index: idx, curveId: c.id, seriesName: it.label, color: c.color });
        });
        if (cumPts.length > 1) {
          ctx.strokeStyle = '#ea580c';
          ctx.lineWidth = 2;
          ctx.beginPath();
          cumPts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.px, p.py) : ctx.lineTo(p.px, p.py)));
          ctx.stroke();
          cumPts.forEach((p) => drawSymbol(ctx, 'circle', p.px, p.py, 3.5, '#ea580c', '#ffffff'));
        }
        ctx.restore();
        continue;
      }

      if (cType === 'strip') {
        const groupX = sIdx + 1;
        const sortedY = [...s.ys].sort((a, b) => a - b);
        const med = sortedY.length ? sortedY[Math.floor(sortedY.length / 2)] : 0;
        const pxCenter = mapValueToPixel(groupX, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
        const pyMed = mapValueToPixel(med, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
        s.ys.forEach((v, i) => {
          const jitter = (((i * 73 + sIdx * 19) % 100) / 100 - 0.5) * 28;
          const px = pxCenter + jitter;
          const py = mapValueToPixel(v, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
          drawSymbol(ctx, 'circle', px, py, Math.max(3.5, c.symbolSize), c.color, c.symbolBorder);
          renderedPointsRef.current.push({ px, py, x: groupX, y: v, index: i, curveId: c.id, seriesName: c.name, color: c.color });
        });
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(pxCenter - 18, pyMed);
        ctx.lineTo(pxCenter + 18, pyMed);
        ctx.stroke();
        ctx.restore();
        continue;
      }

      if (cType === 'pp_plot') {
        const pts = computePPPlotData(s.ys);
        const px0 = mapValueToPixel(0, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
        const py0 = mapValueToPixel(0, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
        const px1 = mapValueToPixel(1, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
        const py1 = mapValueToPixel(1, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
        ctx.save();
        ctx.strokeStyle = '#ef4444';
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(px0, py0);
        ctx.lineTo(px1, py1);
        ctx.stroke();
        ctx.restore();
        pts.forEach((pt, idx) => {
          const px = mapValueToPixel(pt.theo, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
          const py = mapValueToPixel(pt.emp, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
          drawSymbol(ctx, 'circle', px, py, Math.max(3.5, c.symbolSize), c.color, c.symbolBorder);
          renderedPointsRef.current.push({ px, py, x: pt.theo, y: pt.emp, index: idx, curveId: c.id, seriesName: c.name, color: c.color });
        });
        ctx.restore();
        continue;
      }

      if (cType === 'residuals') {
        const yZero = mapValueToPixel(0, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
        const meanY = s.ys.reduce((a, b) => a + b, 0) / Math.max(s.ys.length, 1);
        const sd = Math.sqrt(s.ys.reduce((acc, v) => acc + (v - meanY) ** 2, 0) / Math.max(s.ys.length - 1, 1));
        ctx.save();
        ctx.strokeStyle = '#64748b';
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(left, yZero);
        ctx.lineTo(right, yZero);
        ctx.stroke();
        if (sd > 0) {
          ctx.strokeStyle = '#94a3b8';
          ctx.setLineDash([2, 3]);
          for (const g of [sd, -sd]) {
            const yg = mapValueToPixel(g, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
            ctx.beginPath();
            ctx.moveTo(left, yg);
            ctx.lineTo(right, yg);
            ctx.stroke();
          }
        }
        ctx.restore();
        s.xs.forEach((xv, idx) => {
          const px = mapValueToPixel(xv, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
          const py = mapValueToPixel(s.ys[idx], yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
          if (!Number.isFinite(px) || !Number.isFinite(py)) return;
          ctx.beginPath();
          ctx.moveTo(px, yZero);
          ctx.lineTo(px, py);
          ctx.stroke();
          drawSymbol(ctx, 'circle', px, py, Math.max(3.5, c.symbolSize), c.color, c.symbolBorder);
          renderedPointsRef.current.push({ px, py, x: xv, y: s.ys[idx], index: idx, curveId: c.id, seriesName: c.name, color: c.color });
        });
        ctx.restore();
        continue;
      }

      if (cType === 'nyquist') {
        const yZero = mapValueToPixel(0, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
        const xZero = mapValueToPixel(0, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
        ctx.save();
        ctx.strokeStyle = '#94a3b8';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(left, yZero);
        ctx.lineTo(right, yZero);
        ctx.moveTo(xZero, top);
        ctx.lineTo(xZero, bottom);
        ctx.stroke();
        ctx.restore();
        const mappedN = s.xs
          .map((xv, i) => ({
            px: mapValueToPixel(xv, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed),
            py: mapValueToPixel(s.ys[i], yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed),
            idx: i,
          }))
          .filter((p) => Number.isFinite(p.px) && Number.isFinite(p.py));
        if (mappedN.length > 1) {
          ctx.beginPath();
          mappedN.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.px, p.py) : ctx.lineTo(p.px, p.py)));
          ctx.stroke();
          const mid = Math.floor(mappedN.length / 2);
          if (mid >= 1) drawArrowHead(ctx, mappedN[mid - 1].px, mappedN[mid - 1].py, mappedN[mid].px, mappedN[mid].py, 7);
        }
        mappedN.forEach((p) => {
          drawSymbol(ctx, 'circle', p.px, p.py, Math.max(3, c.symbolSize), c.color, c.symbolBorder);
          renderedPointsRef.current.push({ px: p.px, py: p.py, x: s.xs[p.idx], y: s.ys[p.idx], index: p.idx, curveId: c.id, seriesName: c.name, color: c.color });
        });
        ctx.restore();
        continue;
      }

      if (cType === 'bode') {
        const mappedB = s.xs
          .map((xv, i) => ({
            px: mapValueToPixel(xv, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed),
            py: mapValueToPixel(s.ys[i], yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed),
            phase: s.zs[i],
            idx: i,
          }))
          .filter((p) => Number.isFinite(p.px) && Number.isFinite(p.py));
        if (mappedB.length > 1) {
          ctx.beginPath();
          mappedB.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.px, p.py) : ctx.lineTo(p.px, p.py)));
          ctx.stroke();
          if (s.zs.length === s.xs.length) {
            ctx.save();
            ctx.strokeStyle = '#ea580c';
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            mappedB.forEach((p, idx) => {
              const pyPh = bottom - ((p.phase + 180) / 360) * height;
              if (idx === 0) ctx.moveTo(p.px, pyPh);
              else ctx.lineTo(p.px, pyPh);
            });
            ctx.stroke();
            ctx.restore();
          }
        }
        mappedB.forEach((p) =>
          renderedPointsRef.current.push({ px: p.px, py: p.py, x: s.xs[p.idx], y: s.ys[p.idx], index: p.idx, curveId: c.id, seriesName: c.name, color: c.color }),
        );
        ctx.restore();
        continue;
      }

      // Standard XY / Line / Scatter / Area / Stem / Step / Bubble / Error bars
      const rawPts = s.xs.map((xv, i) => ({ x: xv, y: s.ys[i], origIndex: i }));
      const pts = rawPts.length > 4000 ? downsampleLTTB(rawPts, 2500) : rawPts;

      const mapped = pts
        .map((pt) => ({
          px: mapValueToPixel(pt.x, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed),
          py: mapValueToPixel(pt.y, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed),
          origIndex: pt.origIndex,
        }))
        .filter((p) => Number.isFinite(p.px) && Number.isFinite(p.py));

      if (c.lineCap) ctx.lineCap = c.lineCap;
      if (c.lineJoin) ctx.lineJoin = c.lineJoin;
      if (c.customDash) {
        const dashArr = c.customDash
          .split(',')
          .map((d) => Number(d.trim()))
          .filter((d) => Number.isFinite(d) && d > 0);
        if (dashArr.length > 0) ctx.setLineDash(dashArr);
      }

      if ((cType === 'area' || (c.fillTo && c.fillTo !== 'none')) && mapped.length > 1) {
        const yBase =
          c.fillTo === 'top'
            ? top
            : c.fillTo === 'zero'
              ? mapValueToPixel(0, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed)
              : c.fillTo === 'value'
                ? mapValueToPixel(c.fillValue ?? 0, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed)
                : bottom;
        const clampedBase = Number.isFinite(yBase) ? Math.max(top, Math.min(bottom, yBase)) : bottom;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(mapped[0].px, clampedBase);
        mapped.forEach((p) => ctx.lineTo(p.px, p.py));
        ctx.lineTo(mapped[mapped.length - 1].px, clampedBase);
        ctx.closePath();
        ctx.fillStyle = c.fillColor || c.color;
        ctx.globalAlpha = c.fillOpacity ?? 0.22;
        ctx.fill();
        ctx.restore();
      }

      if (cType === 'stem') {
        const yZero = mapValueToPixel(0, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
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
          if (s.yErr[i] > 0 || (s.yErrLow[i] ?? 0) > 0) {
            const errHi = s.yErr[i] ?? 0;
            const errLo = s.yErrLow[i] ?? errHi;
            const pyHi = mapValueToPixel(s.ys[i] + errHi, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
            const pyLo = mapValueToPixel(s.ys[i] - errLo, yDom.min, yDom.max, bottom, top, yAx.scale, yAx.reversed);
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

      // Symbols & Hit-Test Cache
      const sym = cType === 'scatter' && c.symbol === 'none' ? 'circle' : c.symbol;
      const zMax = Math.max(...s.zs, 1);
      const symStep = Math.max(1, c.symbolSpacing ?? 1);
      mapped.forEach((p, idx) => {
        if ((sym !== 'none' || cType === 'bubble') && idx % symStep === 0) {
          const radius = cType === 'bubble' ? 4 + (Math.abs(s.zs[p.origIndex] || 1) / zMax) * 14 : c.symbolSize;
          drawSymbol(
            ctx,
            sym === 'none' ? 'circle' : sym,
            p.px,
            p.py,
            radius,
            c.symbolFill || c.color,
            c.symbolBorder || '#ffffff',
            c.symbolBorderWidth ?? 1.1,
          );
        }
        renderedPointsRef.current.push({
          px: p.px,
          py: p.py,
          x: s.xs[p.origIndex],
          y: s.ys[p.origIndex],
          index: p.origIndex,
          curveId: c.id,
          seriesName: c.name,
          color: c.color,
        });
      });

      ctx.restore();
    }

    // Annotations inside plot clip (respecting layer visibility, isolation, opacity & rich text)
    const isolatedLayer = graph.layers.find((l) => l.isolated);
    const layerMap = new Map(graph.layers.map((l) => [l.id, l]));

    for (const ann of graph.annotations) {
      if (ann.visible === false) continue;
      const layer = ann.layerId ? layerMap.get(ann.layerId) : undefined;
      if (isolatedLayer && layer?.id !== isolatedLayer.id) continue;
      if (layer && !layer.visible) continue;

      const px = ann.normalized
        ? left + ann.x * width
        : mapValueToPixel(ann.x, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
      const py = ann.normalized
        ? top + ann.y * height
        : mapValueToPixel(ann.y, yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);
      const px2 =
        ann.x2 !== undefined
          ? ann.normalized
            ? left + ann.x2 * width
            : mapValueToPixel(ann.x2, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed)
          : undefined;
      const py2 =
        ann.y2 !== undefined
          ? ann.normalized
            ? top + ann.y2 * height
            : mapValueToPixel(ann.y2, yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed)
          : undefined;

      ctx.save();
      ctx.globalAlpha = (ann.opacity ?? 1) * (layer?.opacity ?? 1);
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
        ctx.save();
        if (ann.rotation) {
          ctx.translate(px, py);
          ctx.rotate((ann.rotation * Math.PI) / 180);
          drawRichSciText(ctx, ann.text, 0, 0, ann.fontSize || graph.style.fontSize, graph.style.fontFamily, {
            bold: ann.bold ?? true,
            italic: ann.italic,
            underline: ann.underline,
            align: ann.textAlign ?? 'left',
            color: ann.color,
          });
        } else {
          drawRichSciText(ctx, ann.text, px, py, ann.fontSize || graph.style.fontSize, graph.style.fontFamily, {
            bold: ann.bold ?? true,
            italic: ann.italic,
            underline: ann.underline,
            align: ann.textAlign ?? 'left',
            color: ann.color,
          });
        }
        ctx.restore();
      } else if (ann.type === 'callout' && ann.text) {
        const fs = ann.fontSize || graph.style.fontSize;
        const bw = Math.max(64, ann.text.length * fs * 0.62 + 16);
        const bh = fs + 12;
        ctx.save();
        ctx.fillStyle = ann.fillColor || '#fef9c3';
        ctx.strokeStyle = ann.color || '#0f172a';
        ctx.fillRect(px - 6, py - bh / 2, bw, bh);
        ctx.strokeRect(px - 6, py - bh / 2, bw, bh);
        drawRichSciText(ctx, ann.text, px + 2, py, fs, graph.style.fontFamily, {
          bold: ann.bold ?? true,
          italic: ann.italic,
          underline: ann.underline,
          align: 'left',
          color: ann.color || '#0f172a',
        });
        ctx.restore();
      } else if (ann.type === 'line' && px2 !== undefined && py2 !== undefined) {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px2, py2);
        ctx.stroke();
      } else if (ann.type === 'arrow' && px2 !== undefined && py2 !== undefined) {
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px2, py2);
        ctx.stroke();
        drawArrowHead(ctx, px, py, px2, py2, 8);
      } else if (ann.type === 'bracket' && px2 !== undefined && py2 !== undefined) {
        const bx0 = Math.min(px, px2);
        const bx1 = Math.max(px, px2);
        const byTop = Math.min(py, py2);
        const tickH = Math.max(8, Math.abs(py2 - py));
        ctx.beginPath();
        ctx.moveTo(bx0, byTop + tickH);
        ctx.lineTo(bx0, byTop);
        ctx.lineTo(bx1, byTop);
        ctx.lineTo(bx1, byTop + tickH);
        ctx.stroke();
        if (ann.text) {
          drawRichSciText(ctx, ann.text, (bx0 + bx1) / 2, byTop - 10, ann.fontSize || graph.style.fontSize, graph.style.fontFamily, {
            bold: true,
            align: 'center',
            color: ann.color,
          });
        }
      } else if (ann.type === 'rect' && px2 !== undefined && py2 !== undefined) {
        if (ann.fillColor) {
          ctx.save();
          ctx.globalAlpha = 0.2 * (ann.opacity ?? 1);
          ctx.fillStyle = ann.fillColor;
          ctx.fillRect(Math.min(px, px2), Math.min(py, py2), Math.abs(px2 - px), Math.abs(py2 - py));
          ctx.restore();
        }
        ctx.strokeRect(Math.min(px, px2), Math.min(py, py2), Math.abs(px2 - px), Math.abs(py2 - py));
      } else if (ann.type === 'ellipse' && px2 !== undefined && py2 !== undefined) {
        const cxE = (px + px2) / 2;
        const cyE = (py + py2) / 2;
        const rx = Math.max(4, Math.abs(px2 - px) / 2);
        const ry = Math.max(4, Math.abs(py2 - py) / 2);
        ctx.beginPath();
        ctx.ellipse(cxE, cyE, rx, ry, ((ann.rotation ?? 0) * Math.PI) / 180, 0, Math.PI * 2);
        if (ann.fillColor) {
          ctx.save();
          ctx.globalAlpha = 0.2 * (ann.opacity ?? 1);
          ctx.fillStyle = ann.fillColor;
          ctx.fill();
          ctx.restore();
        }
        ctx.stroke();
      } else if (ann.type === 'polygon' && ann.points && ann.points.length >= 2) {
        ctx.beginPath();
        ann.points.forEach(([ptx, pty], idx) => {
          const sx = ann.normalized
            ? left + ptx * width
            : mapValueToPixel(ptx, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
          const sy = ann.normalized
            ? top + pty * height
            : mapValueToPixel(pty, yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);
          if (idx === 0) ctx.moveTo(sx, sy);
          else ctx.lineTo(sx, sy);
        });
        ctx.closePath();
        if (ann.fillColor) {
          ctx.save();
          ctx.globalAlpha = 0.2 * (ann.opacity ?? 1);
          ctx.fillStyle = ann.fillColor;
          ctx.fill();
          ctx.restore();
        }
        ctx.stroke();
      } else if (ann.type === 'circle' && px2 !== undefined) {
        const rPx = Math.abs(px2 - px);
        ctx.beginPath();
        ctx.arc(px, py, Math.max(4, rPx), 0, Math.PI * 2);
        if (ann.fillColor) {
          ctx.save();
          ctx.globalAlpha = 0.2 * (ann.opacity ?? 1);
          ctx.fillStyle = ann.fillColor;
          ctx.fill();
          ctx.restore();
        }
        ctx.stroke();
      } else if (ann.type === 'band') {
        ctx.globalAlpha = 0.16 * (ann.opacity ?? 1);
        ctx.fillStyle = ann.fillColor || ann.color;
        if (px2 !== undefined && py2 === undefined) {
          ctx.fillRect(Math.min(px, px2), top, Math.abs(px2 - px), height);
        } else if (py2 !== undefined) {
          ctx.fillRect(left, Math.min(py, py2), width, Math.abs(py2 - py));
        }
      }

      if (
        selectedObject?.kind === 'annotation' &&
        selectedObject.graphId === graph.id &&
        selectedObject.annotationId === ann.id &&
        ann.type !== 'hline' &&
        ann.type !== 'vline'
      ) {
        ctx.setLineDash([4, 3]);
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1;
        const bx = Math.min(px, px2 ?? px + 60) - 4;
        const by = Math.min(py, py2 ?? py - 10) - 6;
        const bw = Math.max(24, Math.abs((px2 ?? px + 60) - px) + 8);
        const bh = Math.max(22, Math.abs((py2 ?? py + 12) - py) + 12);
        ctx.strokeRect(bx, by, bw, bh);
      }
      ctx.restore();
    }

    ctx.restore(); // end clip

    // Axes & Ticks
    ctx.save();
    const xStroke = primaryXAxis.axisColor ?? '#1e293b';
    const yStroke = primaryYAxis.axisColor ?? '#1e293b';
    const xLineW = primaryXAxis.axisWidth ?? 1.3;
    const yLineW = primaryYAxis.axisWidth ?? 1.3;
    ctx.strokeStyle = xStroke;
    ctx.lineWidth = Math.max(xLineW, yLineW);
    ctx.strokeRect(left, top, width, height);

    const drawTickSegment = (x1: number, y1: number, x2: number, y2: number, col: string) => {
      ctx.save();
      ctx.strokeStyle = col;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      ctx.restore();
    };

    const xTickLen = primaryXAxis.tickLength ?? 5;
    const xTickDir = primaryXAxis.tickDirection ?? 'out';
    const xTickCol = primaryXAxis.tickColor ?? xStroke;
    ctx.fillStyle = primaryXAxis.tickLabelColor ?? '#1e293b';
    ctx.font = `${primaryXAxis.tickFontSize ?? Math.max(10, graph.style.fontSize - 1)}px ${graph.style.fontFamily}`;
    const rotRad = -((primaryXAxis.tickRotation || 0) * Math.PI) / 180;
    ctx.textAlign = rotRad !== 0 ? 'right' : 'center';
    ctx.textBaseline = 'top';
    for (const t of xDomain.ticks) {
      const px = mapValueToPixel(t, xDomain.min, xDomain.max, left, right, primaryXAxis.scale, primaryXAxis.reversed);
      if (px < left - 1 || px > right + 1) continue;
      const yIn = xTickDir === 'in' || xTickDir === 'both' ? bottom - xTickLen : bottom;
      const yOut = xTickDir === 'out' || xTickDir === 'both' ? bottom + xTickLen : bottom;
      drawTickSegment(px, yIn, px, yOut, xTickCol);
      const label = formatTickValue(t, primaryXAxis.tickFormat, primaryXAxis.tickDecimals, primaryXAxis.scale, {
        prefix: primaryXAxis.prefix,
        suffix: primaryXAxis.suffix,
        thousandsSep: primaryXAxis.thousandsSep,
      });
      if (Math.abs(rotRad) > 0.01) {
        ctx.save();
        ctx.translate(px, bottom + xTickLen + 3);
        ctx.rotate(rotRad);
        ctx.fillText(label, 0, 0);
        ctx.restore();
      } else {
        ctx.fillText(label, px, bottom + xTickLen + 3);
      }
    }

    if (primaryXAxis.axisBreak?.enabled) {
      const bx = left + width * 0.28;
      ctx.fillStyle = graph.style.plotBackground;
      ctx.fillRect(bx - 5, bottom - 4, 10, 8);
      ctx.beginPath();
      ctx.moveTo(bx - 4, bottom + 5);
      ctx.lineTo(bx - 1, bottom - 5);
      ctx.moveTo(bx + 1, bottom + 5);
      ctx.lineTo(bx + 4, bottom - 5);
      ctx.stroke();
      ctx.fillStyle = '#1e293b';
    }

    const yTickLen = primaryYAxis.tickLength ?? 5;
    const yTickDir = primaryYAxis.tickDirection ?? 'out';
    const yTickCol = primaryYAxis.tickColor ?? yStroke;
    ctx.fillStyle = primaryYAxis.tickLabelColor ?? '#1e293b';
    ctx.font = `${primaryYAxis.tickFontSize ?? Math.max(10, graph.style.fontSize - 1)}px ${graph.style.fontFamily}`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const t of yDomain.ticks) {
      const py = mapValueToPixel(t, yDomain.min, yDomain.max, bottom, top, primaryYAxis.scale, primaryYAxis.reversed);
      if (py < top - 1 || py > bottom + 1) continue;
      const xOut = yTickDir === 'out' || yTickDir === 'both' ? left - yTickLen : left;
      const xIn = yTickDir === 'in' || yTickDir === 'both' ? left + yTickLen : left;
      drawTickSegment(xOut, py, xIn, py, yTickCol);
      ctx.fillText(
        formatTickValue(t, primaryYAxis.tickFormat, primaryYAxis.tickDecimals, primaryYAxis.scale, {
          prefix: primaryYAxis.prefix,
          suffix: primaryYAxis.suffix,
          thousandsSep: primaryYAxis.thousandsSep,
        }),
        left - yTickLen - 3,
        py,
      );
    }

    if (primaryYAxis.axisBreak?.enabled) {
      const by = bottom - height * 0.28;
      ctx.fillStyle = graph.style.plotBackground;
      ctx.fillRect(left - 4, by - 5, 8, 10);
      ctx.beginPath();
      ctx.moveTo(left - 5, by + 4);
      ctx.lineTo(left + 5, by + 1);
      ctx.moveTo(left - 5, by - 1);
      ctx.lineTo(left + 5, by - 4);
      ctx.stroke();
      ctx.fillStyle = '#1e293b';
    }

    // Secondary Right Y & Top X Axes
    if (rightAxis && rightAxis.visible && rightYDomain) {
      const rTickLen = rightAxis.tickLength ?? 5;
      const rTickCol = rightAxis.tickColor ?? rightAxis.axisColor ?? '#1e293b';
      ctx.fillStyle = rightAxis.tickLabelColor ?? '#1e293b';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      for (const t of rightYDomain.ticks) {
        const py = mapValueToPixel(t, rightYDomain.min, rightYDomain.max, bottom, top, rightAxis.scale, rightAxis.reversed);
        if (py < top - 1 || py > bottom + 1) continue;
        drawTickSegment(right, py, right + rTickLen, py, rTickCol);
        ctx.fillText(
          formatTickValue(t, rightAxis.tickFormat, rightAxis.tickDecimals, rightAxis.scale, {
            prefix: rightAxis.prefix,
            suffix: rightAxis.suffix,
            thousandsSep: rightAxis.thousandsSep,
          }),
          right + rTickLen + 3,
          py,
        );
      }
      if (rightAxis.title) {
        ctx.save();
        ctx.translate(size.width - 14, top + height / 2);
        ctx.rotate(Math.PI / 2);
        const rLabel = rightAxis.units ? `${rightAxis.title} (${rightAxis.units})` : rightAxis.title;
        drawRichSciText(ctx, rLabel, 0, 0, rightAxis.titleFontSize ?? graph.style.fontSize, graph.style.fontFamily, {
          bold: true,
          align: 'center',
          color: rightAxis.titleColor ?? '#1e293b',
        });
        ctx.restore();
      }
    }

    if (topAxis && topAxis.visible) {
      ctx.fillStyle = topAxis.tickLabelColor ?? '#1e293b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      for (const t of xDomain.ticks) {
        const px = mapValueToPixel(t, xDomain.min, xDomain.max, left, right, topAxis.scale, topAxis.reversed);
        if (px < left - 1 || px > right + 1) continue;
        drawTickSegment(px, top - (topAxis.tickLength ?? 5), px, top, topAxis.tickColor ?? topAxis.axisColor ?? '#1e293b');
        ctx.fillText(
          formatTickValue(t, topAxis.tickFormat, topAxis.tickDecimals, topAxis.scale, {
            prefix: topAxis.prefix,
            suffix: topAxis.suffix,
            thousandsSep: topAxis.thousandsSep,
          }),
          px,
          top - 7,
        );
      }
    }

    // Axis titles (with rich TeX superscripts/subscripts & Greek glyph rendering)
    const xLabel = primaryXAxis.units ? `${primaryXAxis.title} (${primaryXAxis.units})` : primaryXAxis.title;
    if (xLabel) {
      drawRichSciText(
        ctx,
        xLabel,
        left + width / 2,
        size.height - 12,
        primaryXAxis.titleFontSize ?? graph.style.fontSize,
        graph.style.fontFamily,
        { bold: true, align: 'center', color: primaryXAxis.titleColor ?? '#0f172a' },
      );
    }

    const yLabel = primaryYAxis.units ? `${primaryYAxis.title} (${primaryYAxis.units})` : primaryYAxis.title;
    if (yLabel) {
      ctx.save();
      ctx.translate(16, top + height / 2);
      ctx.rotate(-Math.PI / 2);
      drawRichSciText(ctx, yLabel, 0, 0, primaryYAxis.titleFontSize ?? graph.style.fontSize, graph.style.fontFamily, {
        bold: true,
        align: 'center',
        color: primaryYAxis.titleColor ?? '#0f172a',
      });
      ctx.restore();
    }

    // Draggable Legend
    if (graph.style.showLegend && resolvedSeries.length > 0) {
      const lx = left + graph.style.legendX * width;
      const ly = top + graph.style.legendY * height;
      const cfg = graph.style.legendConfig;
      const visibleLegendSeries = resolvedSeries.filter((s) => s.curve.showInLegend !== false);
      const cols = Math.max(1, cfg?.columns ?? 1);
      const legFs = cfg?.fontSize || Math.max(9, graph.style.fontSize - 1);
      const rowH = legFs + 6;
      const hasLegTitle = Boolean(cfg?.title);
      const rowsCount = Math.ceil(visibleLegendSeries.length / cols);
      const colW = 148;
      const boxW = Math.max(145, cols * colW + 14);
      const boxH = Math.max(24, rowsCount * rowH + (hasLegTitle ? rowH + 6 : 12));
      ctx.save();
      ctx.globalAlpha = cfg?.opacity ?? 0.94;
      ctx.fillStyle = cfg?.backgroundColor || '#ffffff';
      ctx.fillRect(lx, ly, boxW, boxH);
      ctx.globalAlpha = 1;
      if ((cfg?.borderWidth ?? 1) > 0) {
        ctx.strokeStyle = cfg?.borderColor || '#cbd5e1';
        ctx.lineWidth = cfg?.borderWidth ?? 1;
        ctx.strokeRect(lx, ly, boxW, boxH);
      }
      let startY = ly + 12;
      if (cfg?.title) {
        drawRichSciText(ctx, cfg.title, lx + 10, startY, legFs, graph.style.fontFamily, {
          bold: true,
          color: '#0f172a',
        });
        startY += rowH;
      }
      visibleLegendSeries.forEach((s, idx) => {
        const colIdx = idx % cols;
        const rowIdx = Math.floor(idx / cols);
        const ix = lx + 10 + colIdx * colW;
        const iy = startY + rowIdx * rowH;
        ctx.strokeStyle = s.curve.color;
        ctx.lineWidth = Math.max(1.5, s.curve.lineWidth);
        ctx.beginPath();
        ctx.moveTo(ix, iy);
        ctx.lineTo(ix + 18, iy);
        ctx.stroke();
        if (s.curve.symbol !== 'none') {
          drawSymbol(ctx, s.curve.symbol, ix + 9, iy, 3.2, s.curve.color, s.curve.symbolBorder, 1);
        }
        const label = (s.curve.legendLabel || s.curve.name).slice(0, cols > 1 ? 16 : 24);
        drawRichSciText(ctx, label, ix + 24, iy, legFs, graph.style.fontFamily, {
          color: '#0f172a',
        });
      });
      ctx.restore();
    }

    // Colorbar rendering (explicitly toggled or paired with heatmap/contour/spectrogram)
    const cbCfg = graph.style.colorbar;
    if (cbCfg?.enabled) {
      const cbW = cbCfg.width || 14;
      const cbH = Math.min(height, 210);
      const cbX = right + 14 + cbW < size.width - 36 ? right + 14 : right - 54;
      const cbY = top + (height - cbH) / 2;
      const zMin = cbCfg.vmin ?? 0;
      const zMax = cbCfg.vmax ?? 1;
      ctx.save();
      for (let py = 0; py < cbH; py += 1) {
        const rawT = 1 - py / Math.max(1, cbH - 1);
        const t = cbCfg.reversed ? 1 - rawT : rawT;
        ctx.fillStyle = colormapColor(t, cbCfg.cmap || 'viridis');
        ctx.fillRect(cbX, cbY + py, cbW, 1.5);
      }
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1;
      ctx.strokeRect(cbX, cbY, cbW, cbH);
      ctx.fillStyle = '#0f172a';
      ctx.font = `500 10px ${graph.style.fontFamily}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      [0, 0.5, 1].forEach((f) => {
        const ty = cbY + (1 - f) * cbH;
        const val = zMin + f * (zMax - zMin);
        ctx.fillText(val.toFixed(Math.min(cbCfg.tickDecimals ?? 2, 4)), cbX + cbW + 5, ty);
      });
      if (cbCfg.title) {
        drawRichSciText(ctx, cbCfg.title, cbX + cbW / 2, cbY - 12, 10.5, graph.style.fontFamily, {
          bold: true,
          align: 'center',
          color: '#0f172a',
        });
      }
      ctx.restore();
    }

    ctx.restore();
  }, [
    graph,
    linkedMatrix,
    plotBox,
    precomputedDistributions,
    primaryXAxis,
    primaryYAxis,
    resolvedSeries,
    rightAxis,
    rightYDomain,
    selectedObject,
    size,
    topAxis,
    xDomain,
    yDomain,
  ]);

  const annotationPixelBox = useCallback(
    (ann: GraphAnnotation) => {
      const toPxX = (v: number) =>
        ann.normalized
          ? plotBox.left + v * plotBox.width
          : mapValueToPixel(v, xDomain.min, xDomain.max, plotBox.left, plotBox.right, primaryXAxis.scale, primaryXAxis.reversed);
      const toPxY = (v: number) =>
        ann.normalized
          ? plotBox.top + v * plotBox.height
          : mapValueToPixel(v, yDomain.min, yDomain.max, plotBox.bottom, plotBox.top, primaryYAxis.scale, primaryYAxis.reversed);
      const x1 = toPxX(ann.x);
      const y1 = toPxY(ann.y);
      const x2 = ann.x2 !== undefined ? toPxX(ann.x2) : x1 + (ann.text ? Math.max(50, ann.text.length * 7) : 28);
      const y2 = ann.y2 !== undefined ? toPxY(ann.y2) : y1 + 22;
      return {
        left: Math.min(x1, x2),
        top: Math.min(y1, y2),
        width: Math.max(18, Math.abs(x2 - x1)),
        height: Math.max(18, Math.abs(y2 - y1)),
      };
    },
    [plotBox, primaryXAxis.reversed, primaryXAxis.scale, primaryYAxis.reversed, primaryYAxis.scale, xDomain.max, xDomain.min, yDomain.max, yDomain.min],
  );

  // Keyboard arrow micro-nudge & Delete for selected annotation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Escape') {
        setMode('select');
        setContextMenu(null);
        return;
      }
      if (selectedObject?.kind !== 'annotation' || selectedObject.graphId !== graph.id) return;
      const ann = graph.annotations.find((a) => a.id === selectedObject.annotationId);
      if (!ann || ann.locked) return;

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        const delIds = new Set(selectedAnnotationIds.length ? selectedAnnotationIds : [ann.id]);
        mutateGraph((g) => ({
          ...g,
          annotations: g.annotations.filter((a) => !delIds.has(a.id) || a.locked),
        }));
        setSelectedAnnotationIds([]);
        setSelectedObject({ kind: 'graph', graphId: graph.id });
        return;
      }

      const stepPx = e.shiftKey ? 10 : 1;
      let dxPx = 0;
      let dyPx = 0;
      if (e.key === 'ArrowLeft') dxPx = -stepPx;
      else if (e.key === 'ArrowRight') dxPx = stepPx;
      else if (e.key === 'ArrowUp') dyPx = -stepPx;
      else if (e.key === 'ArrowDown') dyPx = stepPx;
      if (dxPx === 0 && dyPx === 0) return;

      e.preventDefault();
      mutateGraph((g) => ({
        ...g,
        annotations: g.annotations.map((a) => {
          if (a.id !== ann.id || a.locked) return a;
          if (a.normalized) {
            return {
              ...a,
              x: a.x + dxPx / plotBox.width,
              y: a.y + dyPx / plotBox.height,
              x2: a.x2 !== undefined ? a.x2 + dxPx / plotBox.width : undefined,
              y2: a.y2 !== undefined ? a.y2 + dyPx / plotBox.height : undefined,
            };
          }
          const curX = mapValueToPixel(a.x, xDomain.min, xDomain.max, plotBox.left, plotBox.right, primaryXAxis.scale, primaryXAxis.reversed);
          const curY = mapValueToPixel(a.y, yDomain.min, yDomain.max, plotBox.bottom, plotBox.top, primaryYAxis.scale, primaryYAxis.reversed);
          const nx = invertPixelToValue(curX + dxPx, xDomain.min, xDomain.max, plotBox.left, plotBox.right, primaryXAxis.scale, primaryXAxis.reversed);
          const ny = invertPixelToValue(curY + dyPx, yDomain.min, yDomain.max, plotBox.bottom, plotBox.top, primaryYAxis.scale, primaryYAxis.reversed);
          const dxData = nx - a.x;
          const dyData = ny - a.y;
          return {
            ...a,
            x: nx,
            y: ny,
            x2: a.x2 !== undefined ? a.x2 + dxData : undefined,
            y2: a.y2 !== undefined ? a.y2 + dyData : undefined,
          };
        }),
      }));
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    graph.annotations,
    graph.id,
    mutateGraph,
    plotBox.bottom,
    plotBox.height,
    plotBox.left,
    plotBox.right,
    plotBox.top,
    plotBox.width,
    primaryXAxis.reversed,
    primaryXAxis.scale,
    primaryYAxis.reversed,
    primaryYAxis.scale,
    selectedAnnotationIds,
    selectedObject,
    setSelectedObject,
    xDomain.max,
    xDomain.min,
    yDomain.max,
    yDomain.min,
  ]);

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    setContextMenu(null);
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (mode === 'add_text' || mode === 'add_callout') {
      const ann: GraphAnnotation = {
        id: `ann-${crypto.randomUUID().slice(0, 6)}`,
        type: mode === 'add_callout' ? 'callout' : 'text',
        name: mode === 'add_callout' ? 'Callout Label' : 'Annotation',
        x: (mx - plotBox.left) / plotBox.width,
        y: (my - plotBox.top) / plotBox.height,
        text: mode === 'add_callout' ? 'Peak α' : 'Annotation',
        color: '#0f172a',
        fillColor: mode === 'add_callout' ? '#fef9c3' : undefined,
        fontSize: graph.style.fontSize,
        normalized: true,
        visible: true,
      };
      mutateGraph((g) => ({ ...g, annotations: [...g.annotations, ann] }));
      setSelectedAnnotationIds([ann.id]);
      setSelectedObject({ kind: 'annotation', graphId: graph.id, annotationId: ann.id });
      setMode('select');
      return;
    }

    if (
      mode === 'add_arrow' ||
      mode === 'add_line' ||
      mode === 'add_rect' ||
      mode === 'add_ellipse' ||
      mode === 'add_bracket' ||
      mode === 'add_band'
    ) {
      setDrawBox({ startX: mx, startY: my, curX: mx, curY: my });
      setDragState({ kind: 'zoom_box', startX: mx, startY: my, origX: mx, origY: my });
      return;
    }

    if (mode === 'zoom_box') {
      setZoomBox({ startX: mx, startY: my, curX: mx, curY: my });
      setDragState({ kind: 'zoom_box', startX: mx, startY: my, origX: mx, origY: my });
      return;
    }

    if (graph.chartType === 'surface3d' || graph.chartType === 'scatter3d' || graph.chartType === 'line3d') {
      setDragState({
        kind: 'rotate3d',
        startX: mx,
        startY: my,
        origX: graph.view3d?.yaw ?? 38,
        origY: graph.view3d?.pitch ?? 28,
      });
      return;
    }

    // Check annotation hit in select mode (top-most first)
    if (mode === 'select') {
      for (let i = graph.annotations.length - 1; i >= 0; i -= 1) {
        const ann = graph.annotations[i];
        if (ann.visible === false || ann.type === 'hline' || ann.type === 'vline') continue;
        const box = annotationPixelBox(ann);
        if (mx >= box.left - 6 && mx <= box.left + box.width + 6 && my >= box.top - 6 && my <= box.top + box.height + 6) {
          setSelectedObject({ kind: 'annotation', graphId: graph.id, annotationId: ann.id });
          if (e.shiftKey) {
            setSelectedAnnotationIds((prev) => (prev.includes(ann.id) ? prev.filter((id) => id !== ann.id) : [...prev, ann.id]));
          } else {
            setSelectedAnnotationIds([ann.id]);
          }
          if (!ann.locked) {
            setDragState({
              kind: 'annotation',
              id: ann.id,
              startX: mx,
              startY: my,
              origX: ann.x,
              origY: ann.y,
              origX2: ann.x2,
              origY2: ann.y2,
            });
          }
          return;
        }
      }
    }

    // Check legend hit
    const lx = plotBox.left + graph.style.legendX * plotBox.width;
    const ly = plotBox.top + graph.style.legendY * plotBox.height;
    if (graph.style.showLegend && !graph.style.legendConfig?.locked && mx >= lx && mx <= lx + 170 && my >= ly && my <= ly + 90) {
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

    // Data point hit-test tooltip in select mode
    if (mode === 'select' && mx >= plotBox.left && mx <= plotBox.right && my >= plotBox.top && my <= plotBox.bottom) {
      let best: RenderedPoint | null = null;
      let bestDist = 12;
      for (const pt of renderedPointsRef.current) {
        const d = Math.hypot(pt.px - mx, pt.py - my);
        if (d < bestDist) {
          bestDist = d;
          best = pt;
        }
      }
      if (best) {
        setSelectedPoint(best);
        setSelectedObject({ kind: 'curve', graphId: graph.id, curveId: best.curveId });
        return;
      }
      setSelectedPoint(null);
    }

    // Axis hit-test
    if (rightAxis && mx > plotBox.right) {
      setSelectedObject({ kind: 'axis', graphId: graph.id, axisId: rightAxis.id });
      return;
    }
    if (topAxis && my < plotBox.top) {
      setSelectedObject({ kind: 'axis', graphId: graph.id, axisId: topAxis.id });
      return;
    }
    if (my > plotBox.bottom) {
      setSelectedObject({ kind: 'axis', graphId: graph.id, axisId: primaryXAxis.id });
      return;
    }
    if (mx < plotBox.left) {
      setSelectedObject({ kind: 'axis', graphId: graph.id, axisId: primaryYAxis.id });
      return;
    }

    setSelectedPoint(null);
    setSelectedAnnotationIds([]);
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
    if (dragState.kind === 'zoom_box') {
      if (drawBox) {
        setDrawBox((db) => (db ? { ...db, curX: mx, curY: my } : null));
      } else {
        setZoomBox((zb) => (zb ? { ...zb, curX: mx, curY: my } : null));
      }
    } else if (dragState.kind === 'annotation' && dragState.id) {
      const target = graph.annotations.find((a) => a.id === dragState.id);
      if (!target) return;
      const box = annotationPixelBox({ ...target, x: dragState.origX, y: dragState.origY, x2: dragState.origX2, y2: dragState.origY2 });
      const rawLeft = box.left + (mx - dragState.startX);
      const rawTop = box.top + (my - dragState.startY);
      const others = graph.annotations
        .filter((a) => a.id !== target.id && a.visible !== false)
        .map((a) => {
          const ab = annotationPixelBox(a);
          return { x: ab.left, y: ab.top, width: ab.width, height: ab.height };
        });
      const snapped = computeSnapPosition(
        { x: rawLeft, y: rawTop, width: box.width, height: box.height },
        others,
        (graph.guides ?? []).map((g) => ({ orientation: g.orientation, position: g.position })),
        graph.gridSpacing ?? 24,
        {
          snapGrid: Boolean(graph.snapToGrid),
          snapGuides: Boolean(graph.guides?.length),
          snapObjects: Boolean(graph.snapToObjects),
        },
      );
      setSnapLines(snapped.activeLines);
      const dxPx = snapped.x - box.left;
      const dyPx = snapped.y - box.top;
      mutateGraph(
        (g) => ({
          ...g,
          annotations: g.annotations.map((a) => {
            if (a.id !== target.id) return a;
            if (a.normalized) {
              return {
                ...a,
                x: dragState.origX + dxPx / plotBox.width,
                y: dragState.origY + dyPx / plotBox.height,
                x2: dragState.origX2 !== undefined ? dragState.origX2 + dxPx / plotBox.width : undefined,
                y2: dragState.origY2 !== undefined ? dragState.origY2 + dyPx / plotBox.height : undefined,
              };
            }
            const opx = mapValueToPixel(dragState.origX, xDomain.min, xDomain.max, plotBox.left, plotBox.right, primaryXAxis.scale, primaryXAxis.reversed);
            const opy = mapValueToPixel(dragState.origY, yDomain.min, yDomain.max, plotBox.bottom, plotBox.top, primaryYAxis.scale, primaryYAxis.reversed);
            const nx = invertPixelToValue(opx + dxPx, xDomain.min, xDomain.max, plotBox.left, plotBox.right, primaryXAxis.scale, primaryXAxis.reversed);
            const ny = invertPixelToValue(opy + dyPx, yDomain.min, yDomain.max, plotBox.bottom, plotBox.top, primaryYAxis.scale, primaryYAxis.reversed);
            const dxD = nx - dragState.origX;
            const dyD = ny - dragState.origY;
            return {
              ...a,
              x: nx,
              y: ny,
              x2: dragState.origX2 !== undefined ? dragState.origX2 + dxD : undefined,
              y2: dragState.origY2 !== undefined ? dragState.origY2 + dyD : undefined,
            };
          }),
        }),
        false,
      );
    } else if (dragState.kind === 'legend') {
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

  const pushZoomHistory = () => {
    setZoomHistory((prev) => [
      ...prev.slice(-14),
      {
        xMin: primaryXAxis.min,
        xMax: primaryXAxis.max,
        xAuto: primaryXAxis.autoRange,
        yMin: primaryYAxis.min,
        yMax: primaryYAxis.max,
        yAuto: primaryYAxis.autoRange,
      },
    ]);
  };

  const handleMouseUp = () => {
    setSnapLines([]);
    if (dragState?.kind === 'zoom_box' && drawBox) {
      const x1 = invertPixelToValue(drawBox.startX, xDomain.min, xDomain.max, plotBox.left, plotBox.right, primaryXAxis.scale, primaryXAxis.reversed);
      const y1 = invertPixelToValue(drawBox.startY, yDomain.min, yDomain.max, plotBox.bottom, plotBox.top, primaryYAxis.scale, primaryYAxis.reversed);
      const x2 = invertPixelToValue(drawBox.curX, xDomain.min, xDomain.max, plotBox.left, plotBox.right, primaryXAxis.scale, primaryXAxis.reversed);
      const y2 = invertPixelToValue(drawBox.curY, yDomain.min, yDomain.max, plotBox.bottom, plotBox.top, primaryYAxis.scale, primaryYAxis.reversed);
      if (Math.hypot(drawBox.curX - drawBox.startX, drawBox.curY - drawBox.startY) > 6) {
        const type: GraphAnnotation['type'] =
          mode === 'add_arrow'
            ? 'arrow'
            : mode === 'add_line'
              ? 'line'
              : mode === 'add_ellipse'
                ? 'ellipse'
                : mode === 'add_bracket'
                  ? 'bracket'
                  : mode === 'add_band'
                    ? 'band'
                    : 'rect';
        const ann: GraphAnnotation = {
          id: `ann-${crypto.randomUUID().slice(0, 6)}`,
          type,
          name: `${type.charAt(0).toUpperCase() + type.slice(1)}`,
          x: x1,
          y: y1,
          x2,
          y2,
          color: type === 'band' ? '#2563eb' : '#0f172a',
          fillColor: type === 'band' ? 'rgba(37,99,235,0.14)' : 'rgba(15,23,42,0.08)',
          lineWidth: 1.6,
          visible: true,
        };
        mutateGraph((g) => ({ ...g, annotations: [...g.annotations, ann] }));
        setSelectedAnnotationIds([ann.id]);
        setSelectedObject({ kind: 'annotation', graphId: graph.id, annotationId: ann.id });
        setMode('select');
      }
      setDrawBox(null);
      setDragState(null);
      return;
    }

    if (dragState?.kind === 'zoom_box' && zoomBox) {
      const xPx0 = Math.max(plotBox.left, Math.min(zoomBox.startX, zoomBox.curX));
      const xPx1 = Math.min(plotBox.right, Math.max(zoomBox.startX, zoomBox.curX));
      const yPx0 = Math.max(plotBox.top, Math.min(zoomBox.startY, zoomBox.curY));
      const yPx1 = Math.min(plotBox.bottom, Math.max(zoomBox.startY, zoomBox.curY));
      if (xPx1 - xPx0 > 8 && yPx1 - yPx0 > 8) {
        pushZoomHistory();
        const xA = invertPixelToValue(xPx0, xDomain.min, xDomain.max, plotBox.left, plotBox.right, primaryXAxis.scale, primaryXAxis.reversed);
        const xB = invertPixelToValue(xPx1, xDomain.min, xDomain.max, plotBox.left, plotBox.right, primaryXAxis.scale, primaryXAxis.reversed);
        const yA = invertPixelToValue(yPx1, yDomain.min, yDomain.max, plotBox.bottom, plotBox.top, primaryYAxis.scale, primaryYAxis.reversed);
        const yB = invertPixelToValue(yPx0, yDomain.min, yDomain.max, plotBox.bottom, plotBox.top, primaryYAxis.scale, primaryYAxis.reversed);
        mutateGraph((g) => ({
          ...g,
          axes: g.axes.map((a) => {
            if (a.id === primaryXAxis.id) return { ...a, autoRange: false, min: Math.min(xA, xB), max: Math.max(xA, xB) };
            if (a.id === primaryYAxis.id) return { ...a, autoRange: false, min: Math.min(yA, yB), max: Math.max(yA, yB) };
            return a;
          }),
        }));
      }
      setZoomBox(null);
    }
    setDragState(null);
  };

  const toggleSecondaryYAxis = () => {
    if (rightAxis) {
      mutateGraph((g) => ({
        ...g,
        axes: g.axes.filter((a) => a.id !== rightAxis.id),
        curves: g.curves.map((c) => (c.yAxisId === rightAxis.id ? { ...c, yAxisId: undefined } : c)),
      }));
    } else {
      const sec = createDefaultAxis('right', 'Secondary Y', '');
      mutateGraph((g) => ({
        ...g,
        style: { ...g.style, marginRight: Math.max(g.style.marginRight, 66) },
        axes: [...g.axes, sec],
        curves: g.curves.map((c, idx) =>
          idx === g.curves.length - 1 && g.curves.length >= 2 && !c.yAxisId ? { ...c, yAxisId: sec.id } : c,
        ),
      }));
      setSelectedObject({ kind: 'axis', graphId: graph.id, axisId: sec.id });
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

  const objectNodes: ObjectNode[] = useMemo(() => {
    const nodes: ObjectNode[] = [
      ...graph.axes.map((a) => ({
        id: `axis:${a.id}`,
        name: a.title || `${a.position.toUpperCase()} Axis`,
        category: 'Axis',
        visible: true,
        locked: Boolean(a.locked),
      })),
      ...graph.curves.map((c) => ({
        id: `curve:${c.id}`,
        name: c.name,
        category: 'Curve',
        visible: c.visible,
        locked: Boolean(c.locked),
      })),
      ...graph.annotations.map((ann, idx) => ({
        id: `ann:${ann.id}`,
        name: ann.name || ann.text || `${ann.type} #${idx + 1}`,
        category: ann.type,
        visible: ann.visible !== false,
        locked: Boolean(ann.locked),
        layerId: ann.layerId,
        groupId: ann.groupId,
        zIndex: idx + 1,
      })),
    ];
    return nodes;
  }, [graph.annotations, graph.axes, graph.curves]);

  const layerNodes: LayerNode[] = useMemo(() => {
    if (graph.layers.length) {
      return graph.layers.map((l) => ({
        id: l.id,
        name: l.name,
        visible: l.visible,
        locked: Boolean(l.locked),
        isolated: l.isolated,
        opacity: l.opacity ?? 1,
        order: l.order,
      }));
    }
    return [{ id: 'layer-1', name: 'Layer 1', visible: true, locked: false, opacity: 1, order: 1 }];
  }, [graph.layers]);

  const panelSelectedIds = useMemo(() => {
    const ids = [...selectedAnnotationIds.map((id) => `ann:${id}`)];
    if (selectedObject?.kind === 'axis' && selectedObject.graphId === graph.id) ids.push(`axis:${selectedObject.axisId}`);
    if (selectedObject?.kind === 'curve' && selectedObject.graphId === graph.id) ids.push(`curve:${selectedObject.curveId}`);
    if (selectedObject?.kind === 'annotation' && selectedObject.graphId === graph.id && !ids.includes(`ann:${selectedObject.annotationId}`)) {
      ids.push(`ann:${selectedObject.annotationId}`);
    }
    return ids;
  }, [graph.id, selectedAnnotationIds, selectedObject]);

  const contextMenuItems: ContextMenuItem[] = useMemo(() => {
    const annSel = selectedObject?.kind === 'annotation' && selectedObject.graphId === graph.id ? selectedObject.annotationId : null;
    const base: ContextMenuItem[] = [
      {
        id: 'autofit',
        label: 'Auto-Fit All Axes',
        onSelect: () => {
          mutateGraph((g) => ({ ...g, axes: g.axes.map((a) => ({ ...a, autoRange: true, min: null, max: null })) }));
          setContextMenu(null);
        },
      },
      {
        id: 'toggle-rulers',
        label: graph.showRulers ? 'Hide Rulers' : 'Show Rulers & Guides',
        onSelect: () => {
          mutateGraph((g) => ({ ...g, showRulers: !g.showRulers }));
          setContextMenu(null);
        },
      },
      {
        id: 'toggle-grid',
        label: graph.showGrid ? 'Hide Workspace Grid' : 'Show Workspace Grid',
        onSelect: () => {
          mutateGraph((g) => ({ ...g, showGrid: !g.showGrid }));
          setContextMenu(null);
        },
      },
      {
        id: 'toggle-snap',
        label: graph.snapToGrid ? 'Disable Snap' : 'Enable Smart Snap',
        onSelect: () => {
          mutateGraph((g) => ({ ...g, snapToGrid: !g.snapToGrid, snapToObjects: !g.snapToGrid }));
          setContextMenu(null);
        },
      },
    ];
    if (annSel) {
      base.unshift(
        {
          id: 'dup-ann',
          label: 'Duplicate Annotation',
          onSelect: () => {
            mutateGraph((g) => {
              const orig = g.annotations.find((a) => a.id === annSel);
              if (!orig) return g;
              const copy: GraphAnnotation = {
                ...orig,
                id: `ann-${crypto.randomUUID().slice(0, 6)}`,
                name: `${orig.name || orig.type} Copy`,
                x: orig.normalized ? orig.x + 0.04 : orig.x + (xDomain.max - xDomain.min) * 0.05,
                y: orig.normalized ? orig.y + 0.04 : orig.y - (yDomain.max - yDomain.min) * 0.05,
              };
              return { ...g, annotations: [...g.annotations, copy] };
            });
            setContextMenu(null);
          },
        },
        {
          id: 'front-ann',
          label: 'Bring Annotation to Front',
          onSelect: () => {
            mutateGraph((g) => {
              const idx = g.annotations.findIndex((a) => a.id === annSel);
              if (idx < 0) return g;
              const next = [...g.annotations];
              const [moved] = next.splice(idx, 1);
              next.push(moved);
              return { ...g, annotations: next };
            });
            setContextMenu(null);
          },
        },
        {
          id: 'del-ann',
          label: 'Delete Annotation',
          danger: true,
          onSelect: () => {
            mutateGraph((g) => ({ ...g, annotations: g.annotations.filter((a) => a.id !== annSel) }));
            setSelectedObject({ kind: 'graph', graphId: graph.id });
            setContextMenu(null);
          },
        },
      );
    }
    if (onOpenExport) {
      base.push({
        id: 'export',
        label: 'Export Vector / Print...',
        onSelect: () => {
          setContextMenu(null);
          onOpenExport();
        },
      });
    }
    return base;
  }, [graph.id, graph.showGrid, graph.showRulers, graph.snapToGrid, mutateGraph, onOpenExport, selectedObject, setSelectedObject, xDomain.max, xDomain.min, yDomain.max, yDomain.min]);

  const allWarnings = [...xDomain.warnings, ...yDomain.warnings];
  const rulerUnit: LengthUnit = graph.rulerUnit ?? 'in';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Graph Editor Toolbar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          padding: '5px 10px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-panel)',
          flexWrap: 'wrap',
        }}
      >
        <button
          className={`btn ${showObjectsPanel ? 'btn-primary' : ''}`}
          onClick={() => setShowObjectsPanel((v) => !v)}
          title="Toggle Object Explorer & Layers Drawer"
        >
          <PanelLeft size={13} /> Objects
        </button>
        <button className={`btn ${mode === 'select' ? 'btn-primary' : ''}`} onClick={() => setMode('select')}>
          <MousePointer size={13} /> Select
        </button>
        <button className={`btn ${mode === 'pan' ? 'btn-primary' : ''}`} onClick={() => setMode('pan')}>
          <Move size={13} /> Pan
        </button>
        <button
          className={`btn ${mode === 'zoom_box' ? 'btn-primary' : ''}`}
          onClick={() => setMode('zoom_box')}
          title="Drag box to zoom region"
        >
          <ZoomIn size={13} /> Box Zoom
        </button>
        <button className={`btn ${mode === 'add_text' ? 'btn-primary' : ''}`} onClick={() => setMode('add_text')}>
          <Type size={13} /> Text
        </button>
        <button className={`btn ${mode === 'add_callout' ? 'btn-primary' : ''}`} onClick={() => setMode('add_callout')}>
          Callout
        </button>
        <button
          className={`btn ${mode === 'add_arrow' ? 'btn-primary' : ''}`}
          onClick={() => setMode('add_arrow')}
          title="Drag on canvas to draw arrow callout"
        >
          Arrow
        </button>
        <button
          className={`btn ${mode === 'add_line' ? 'btn-primary' : ''}`}
          onClick={() => setMode('add_line')}
          title="Drag on canvas to draw precision line"
        >
          Line
        </button>
        <button
          className={`btn ${mode === 'add_rect' ? 'btn-primary' : ''}`}
          onClick={() => setMode('add_rect')}
          title="Drag on canvas to draw rectangle"
        >
          Rect
        </button>
        <button
          className={`btn ${mode === 'add_ellipse' ? 'btn-primary' : ''}`}
          onClick={() => setMode('add_ellipse')}
          title="Drag on canvas to draw ellipse/circle"
        >
          Ellipse
        </button>
        <button
          className={`btn ${mode === 'add_bracket' ? 'btn-primary' : ''}`}
          onClick={() => setMode('add_bracket')}
          title="Drag on canvas to draw significance bracket"
        >
          Bracket
        </button>
        <button
          className={`btn ${mode === 'add_band' ? 'btn-primary' : ''}`}
          onClick={() => setMode('add_band')}
          title="Drag on canvas to highlight X band"
        >
          Band
        </button>
        <button className="btn" onClick={toggleSecondaryYAxis} title="Add or remove right secondary Y axis">
          <Layers size={13} /> {rightAxis ? '- Sec Y' : '+ Sec Y'}
        </button>
        <button
          className={`btn ${graph.showRulers ? 'btn-primary' : ''}`}
          onClick={() => mutateGraph((g) => ({ ...g, showRulers: !g.showRulers }))}
          title="Show/Hide precision rulers and guide lines"
        >
          <Ruler size={13} /> Rulers
        </button>
        {graph.showRulers && (
          <select
            className="select"
            style={{ width: 62, height: 26, fontSize: 11 }}
            value={rulerUnit}
            onChange={(e) => mutateGraph((g) => ({ ...g, rulerUnit: e.target.value as LengthUnit }))}
            title="Ruler unit"
          >
            <option value="px">px</option>
            <option value="in">in</option>
            <option value="cm">cm</option>
            <option value="mm">mm</option>
          </select>
        )}
        <button
          className={`btn ${graph.showGrid ? 'btn-primary' : ''}`}
          onClick={() => mutateGraph((g) => ({ ...g, showGrid: !g.showGrid }))}
          title="Toggle workspace alignment grid"
        >
          <Grid size={13} /> Grid
        </button>
        <button
          className={`btn ${graph.snapToGrid ? 'btn-primary' : ''}`}
          onClick={() => mutateGraph((g) => ({ ...g, snapToGrid: !g.snapToGrid, snapToObjects: !g.snapToGrid }))}
          title="Toggle smart snap to grid, guides & annotations"
        >
          <Magnet size={13} /> Snap
        </button>
        {zoomHistory.length > 0 && (
          <button
            className="btn"
            onClick={() => {
              const prev = zoomHistory[zoomHistory.length - 1];
              setZoomHistory((h) => h.slice(0, -1));
              mutateGraph((g) => ({
                ...g,
                axes: g.axes.map((a) => {
                  if (a.id === primaryXAxis.id) return { ...a, autoRange: prev.xAuto, min: prev.xMin, max: prev.xMax };
                  if (a.id === primaryYAxis.id) return { ...a, autoRange: prev.yAuto, min: prev.yMin, max: prev.yMax };
                  return a;
                }),
              }));
            }}
            title="Restore previous zoom view"
          >
            Zoom Back
          </button>
        )}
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
              name: 'Ref H-Line',
              x: 0,
              y: (yDomain.min + yDomain.max) / 2,
              color: '#dc2626',
              visible: true,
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

      {/* Workspace Body: Optional Object Explorer + Rulers + Interactive Canvas */}
      <div style={{ display: 'flex', flex: 1, minHeight: 0, overflow: 'hidden' }}>
        {showObjectsPanel && (
          <GraphObjectPanel
            title="Graph Objects & Layers"
            objects={objectNodes}
            layers={layerNodes}
            selectedIds={panelSelectedIds}
            width={226}
            onSelectObject={(id, additive) => {
              if (id.startsWith('axis:')) {
                setSelectedObject({ kind: 'axis', graphId: graph.id, axisId: id.slice(5) });
              } else if (id.startsWith('curve:')) {
                setSelectedObject({ kind: 'curve', graphId: graph.id, curveId: id.slice(6) });
              } else if (id.startsWith('ann:')) {
                const annId = id.slice(4);
                setSelectedObject({ kind: 'annotation', graphId: graph.id, annotationId: annId });
                setSelectedAnnotationIds((prev) =>
                  additive ? (prev.includes(annId) ? prev.filter((x) => x !== annId) : [...prev, annId]) : [annId],
                );
              }
            }}
            onToggleVisible={(id) => {
              if (id.startsWith('curve:')) {
                const cid = id.slice(6);
                mutateGraph((g) => ({
                  ...g,
                  curves: g.curves.map((c) => (c.id === cid ? { ...c, visible: !c.visible } : c)),
                }));
              } else if (id.startsWith('ann:')) {
                const aid = id.slice(4);
                mutateGraph((g) => ({
                  ...g,
                  annotations: g.annotations.map((a) => (a.id === aid ? { ...a, visible: a.visible === false } : a)),
                }));
              }
            }}
            onToggleLock={(id) => {
              if (id.startsWith('axis:')) {
                const axId = id.slice(5);
                mutateGraph((g) => ({
                  ...g,
                  axes: g.axes.map((a) => (a.id === axId ? { ...a, locked: !a.locked } : a)),
                }));
              } else if (id.startsWith('curve:')) {
                const cid = id.slice(6);
                mutateGraph((g) => ({
                  ...g,
                  curves: g.curves.map((c) => (c.id === cid ? { ...c, locked: !c.locked } : c)),
                }));
              } else if (id.startsWith('ann:')) {
                const aid = id.slice(4);
                mutateGraph((g) => ({
                  ...g,
                  annotations: g.annotations.map((a) => (a.id === aid ? { ...a, locked: !a.locked } : a)),
                }));
              }
            }}
            onRenameObject={(id, name) => {
              if (id.startsWith('curve:')) {
                const cid = id.slice(6);
                mutateGraph((g) => ({
                  ...g,
                  curves: g.curves.map((c) => (c.id === cid ? { ...c, name } : c)),
                }));
              } else if (id.startsWith('ann:')) {
                const aid = id.slice(4);
                mutateGraph((g) => ({
                  ...g,
                  annotations: g.annotations.map((a) => (a.id === aid ? { ...a, name } : a)),
                }));
              }
            }}
            onDeleteObject={(id) => {
              if (id.startsWith('ann:')) {
                const aid = id.slice(4);
                mutateGraph((g) => ({
                  ...g,
                  annotations: g.annotations.filter((a) => a.id !== aid),
                }));
              }
            }}
            onZOrder={(action) => {
              if (!selectedAnnotationIds.length) return;
              mutateGraph((g) => {
                const withZ = g.annotations.map((a, idx) => ({ ...a, zIndex: idx + 1 }));
                const reordered = reorderZOrder(withZ, selectedAnnotationIds, action).sort((a, b) => a.zIndex - b.zIndex);
                return {
                  ...g,
                  annotations: reordered.map(({ zIndex: _z, ...rest }) => rest),
                };
              });
            }}
            onAddLayer={() =>
              mutateGraph((g) => {
                const mkDefault = (): GraphLayer => ({
                  id: 'layer-1',
                  name: 'Layer 1',
                  order: 1,
                  visible: true,
                  opacity: 1,
                  bounds: { left: 0, top: 0, width: 1, height: 1 },
                  xAxisId: primaryXAxis.id,
                  yAxisId: primaryYAxis.id,
                });
                const base: GraphLayer[] = g.layers.length ? g.layers : [mkDefault()];
                const newL: GraphLayer = {
                  id: `layer-${crypto.randomUUID().slice(0, 5)}`,
                  name: `Layer ${base.length + 1}`,
                  order: base.length + 1,
                  visible: true,
                  opacity: 1,
                  bounds: { left: 0, top: 0, width: 1, height: 1 },
                  xAxisId: primaryXAxis.id,
                  yAxisId: primaryYAxis.id,
                };
                return { ...g, layers: [...base, newL] };
              })
            }
            onToggleLayerVisible={(lid) =>
              mutateGraph((g) => {
                const base: GraphLayer[] = g.layers.length
                  ? g.layers
                  : [
                      {
                        id: 'layer-1',
                        name: 'Layer 1',
                        order: 1,
                        visible: true,
                        bounds: { left: 0, top: 0, width: 1, height: 1 },
                        xAxisId: primaryXAxis.id,
                        yAxisId: primaryYAxis.id,
                      },
                    ];
                return { ...g, layers: base.map((l) => (l.id === lid ? { ...l, visible: !l.visible } : l)) };
              })
            }
            onToggleLayerLock={(lid) =>
              mutateGraph((g) => {
                const base: GraphLayer[] = g.layers.length
                  ? g.layers
                  : [
                      {
                        id: 'layer-1',
                        name: 'Layer 1',
                        order: 1,
                        visible: true,
                        bounds: { left: 0, top: 0, width: 1, height: 1 },
                        xAxisId: primaryXAxis.id,
                        yAxisId: primaryYAxis.id,
                      },
                    ];
                return { ...g, layers: base.map((l) => (l.id === lid ? { ...l, locked: !l.locked } : l)) };
              })
            }
            onToggleLayerIsolate={(lid) =>
              mutateGraph((g) => {
                const base: GraphLayer[] = g.layers.length
                  ? g.layers
                  : [
                      {
                        id: 'layer-1',
                        name: 'Layer 1',
                        order: 1,
                        visible: true,
                        bounds: { left: 0, top: 0, width: 1, height: 1 },
                        xAxisId: primaryXAxis.id,
                        yAxisId: primaryYAxis.id,
                      },
                    ];
                return {
                  ...g,
                  layers: base.map((l) => (l.id === lid ? { ...l, isolated: !l.isolated } : { ...l, isolated: false })),
                };
              })
            }
          />
        )}

        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          {graph.showRulers && (
            <div style={{ display: 'flex', height: 20, flexShrink: 0 }}>
              <div style={{ width: 22, background: 'var(--bg-panel)', borderRight: '1px solid var(--border-subtle)', borderBottom: '1px solid var(--border-subtle)' }} />
              <div style={{ flex: 1 }}>
                <HorizontalRuler
                  widthPx={size.width}
                  unit={rulerUnit}
                  dpi={graph.dpi ?? 96}
                  offsetPx={plotBox.left}
                  onAddGuide={(posPx) =>
                    mutateGraph((g) => ({
                      ...g,
                      guides: [...(g.guides ?? []), { id: `g-${crypto.randomUUID().slice(0, 5)}`, orientation: 'v', position: Math.max(0, plotBox.left + posPx) }],
                    }))
                  }
                />
              </div>
            </div>
          )}

          <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
            {graph.showRulers && (
              <VerticalRuler
                heightPx={size.height}
                unit={rulerUnit}
                dpi={graph.dpi ?? 96}
                offsetPx={plotBox.top}
                onAddGuide={(posPx) =>
                  mutateGraph((g) => ({
                    ...g,
                    guides: [...(g.guides ?? []), { id: `g-${crypto.randomUUID().slice(0, 5)}`, orientation: 'h', position: Math.max(0, plotBox.top + posPx) }],
                  }))
                }
              />
            )}

            <div
              ref={containerRef}
              style={{ flex: 1, minHeight: 0, position: 'relative', overflow: 'hidden' }}
              onContextMenu={(e) => {
                e.preventDefault();
                setContextMenu({ x: e.clientX, y: e.clientY });
              }}
            >
              <canvas
                ref={canvasRef}
                onMouseDown={handleMouseDown}
                onMouseMove={handleMouseMove}
                onMouseUp={handleMouseUp}
                onMouseLeave={() => {
                  setZoomBox(null);
                  setDragState(null);
                  setSnapLines([]);
                }}
                onWheel={handleWheel}
                style={{
                  width: '100%',
                  height: '100%',
                  display: 'block',
                  cursor:
                    mode === 'pan'
                      ? 'grab'
                      : mode !== 'select'
                        ? 'crosshair'
                        : 'default',
                }}
              />

              {graph.showRulers && (graph.guides?.length ?? 0) > 0 && (
                <GuideLinesOverlay
                  guides={graph.guides ?? []}
                  widthPx={size.width}
                  heightPx={size.height}
                  onRemoveGuide={(gid) =>
                    mutateGraph((g) => ({
                      ...g,
                      guides: (g.guides ?? []).filter((gd) => gd.id !== gid),
                    }))
                  }
                />
              )}

              {snapLines.map((ln, idx) =>
                ln.orientation === 'v' ? (
                  <div
                    key={`snap-v-${idx}`}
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
                    key={`snap-h-${idx}`}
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

              {(zoomBox || drawBox) && (() => {
                const box = zoomBox ?? drawBox!;
                return (
                  <div
                    style={{
                      position: 'absolute',
                      left: Math.min(box.startX, box.curX),
                      top: Math.min(box.startY, box.curY),
                      width: Math.abs(box.curX - box.startX),
                      height: Math.abs(box.curY - box.startY),
                      border: zoomBox ? '1.5px dashed #2563eb' : '1.5px solid #0f172a',
                      background: zoomBox ? 'rgba(37, 99, 235, 0.14)' : 'rgba(15, 23, 42, 0.08)',
                      pointerEvents: 'none',
                    }}
                  />
                );
              })()}

              {selectedPoint && (
                <div
                  className="mono"
                  style={{
                    position: 'absolute',
                    left: Math.min(size.width - 230, Math.max(8, selectedPoint.px + 10)),
                    top: Math.max(8, selectedPoint.py - 46),
                    background: 'rgba(15, 23, 42, 0.92)',
                    color: '#f8fafc',
                    padding: '5px 8px',
                    borderRadius: 4,
                    fontSize: 11,
                    borderLeft: `3px solid ${selectedPoint.color}`,
                  }}
                >
                  <div>
                    <strong>{selectedPoint.seriesName}</strong> (Row #{selectedPoint.index + 1})
                  </div>
                  <div>
                    X: {selectedPoint.x.toPrecision(5)}, Y: {selectedPoint.y.toPrecision(5)}
                  </div>
                  <button
                    style={{
                      marginTop: 3,
                      fontSize: 10,
                      padding: '1px 6px',
                      borderRadius: 3,
                      border: '1px solid #64748b',
                      background: 'rgba(255,255,255,0.12)',
                      color: '#f8fafc',
                      cursor: 'pointer',
                    }}
                    onClick={() => {
                      const c = graph.curves.find((cv) => cv.id === selectedPoint.curveId);
                      if (c?.workbookId && c?.sheetId && c?.yColId) {
                        setSelectedObject({
                          kind: 'column',
                          workbookId: c.workbookId,
                          sheetId: c.sheetId,
                          columnId: c.yColId,
                        });
                      }
                    }}
                  >
                    Sync Source Column
                  </button>
                </div>
              )}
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
        </div>
      </div>

      {contextMenu && (
        <GraphContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          header={graph.title || 'Graph Canvas'}
          items={contextMenuItems}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
};
