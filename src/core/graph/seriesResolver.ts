import type {
  AxisConfig,
  CurveSeries,
  GraphoraProject,
  GraphType,
} from '../../types/project';
import { coerceNumeric } from '../data/dataEngine';
import { coerceAxisValue } from './axisMath';

export interface ResolvedSeries {
  curve: CurveSeries;
  xs: number[];
  ys: number[];
  zs: number[];
  xLabels: string[];
  rowIndices: number[];
  yErr: number[];
  yErrLow: number[];
  xErr: number[];
}

const CATEGORY_CHART_TYPES = new Set<GraphType>([
  'bar',
  'column',
  'horizontal_bar',
  'stacked_bar',
  'grouped_bar',
  'pareto',
  'pie',
  'doughnut',
  'radar',
]);

function isBlankCell(val: unknown): boolean {
  return val === null || val === undefined || (typeof val === 'string' && val.trim() === '');
}

/** Resolve finite, mask-aware (X, Y, Z, error) series arrays from inline data or linked worksheets. */
export function resolveCurveSeriesData(
  curve: CurveSeries,
  project: GraphoraProject,
  xScale: AxisConfig['scale'] = 'linear',
  chartType?: GraphType,
): ResolvedSeries {
  if (curve.inlineX && curve.inlineY) {
    const xs: number[] = [];
    const ys: number[] = [];
    const rowIndices: number[] = [];
    for (let i = 0; i < Math.min(curve.inlineX.length, curve.inlineY.length); i += 1) {
      const xv = coerceNumeric(curve.inlineX[i]);
      const yv = coerceNumeric(curve.inlineY[i]);
      if (xv !== null && yv !== null) {
        xs.push(xv);
        ys.push(yv);
        rowIndices.push(i);
      }
    }
    return { curve, xs, ys, zs: [], xLabels: xs.map(String), rowIndices, yErr: [], yErrLow: [], xErr: [] };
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
    return { curve, xs: [], ys: [], zs: [], xLabels: [], rowIndices: [], yErr: [], yErrLow: [], xErr: [] };
  }

  const resolvedType = curve.chartType || chartType;
  const isCategorical =
    xScale === 'category' ||
    (resolvedType ? CATEGORY_CHART_TYPES.has(resolvedType) : false) ||
    xCol?.role === 'Category' ||
    xCol?.role === 'Label';

  const masked = new Set([...(xCol?.maskedRows ?? []), ...(yCol.maskedRows ?? [])]);
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  const xLabels: string[] = [];
  const rowIndices: number[] = [];
  const yErr: number[] = [];
  const yErrLow: number[] = [];
  const xErr: number[] = [];

  for (let i = 0; i < sh.rowCount; i += 1) {
    if (masked.has(i)) continue;
    const numY = coerceNumeric(yCol.values[i]);
    if (numY === null) continue;

    let numX: number;
    let xLabel: string;

    if (!xCol) {
      numX = i + 1;
      xLabel = String(i + 1);
    } else {
      const rawX = xCol.values[i];
      if (xScale === 'date' || xScale === 'time') {
        const coerced = coerceAxisValue(rawX, xScale);
        if (!Number.isFinite(coerced)) continue;
        numX = coerced;
        xLabel = String(rawX);
      } else {
        const parsedX = coerceNumeric(rawX);
        if (parsedX !== null) {
          numX = parsedX;
          xLabel = String(rawX);
        } else if (isBlankCell(rawX)) {
          if (!isCategorical) continue;
          numX = xs.length;
          xLabel = String(i + 1);
        } else if (typeof rawX === 'string') {
          numX = xs.length;
          xLabel = rawX.trim();
        } else {
          continue;
        }
      }
    }

    xs.push(numX);
    xLabels.push(xLabel);
    ys.push(numY);
    rowIndices.push(i);

    if (zCol) {
      zs.push(coerceNumeric(zCol.values[i]) ?? 0);
    }
    if (yErrCol) {
      const ev = Math.abs(coerceNumeric(yErrCol.values[i]) ?? 0);
      yErr.push(ev);
      if (yErrLowCol) {
        const el = Math.abs(coerceNumeric(yErrLowCol.values[i]) ?? ev);
        yErrLow.push(el);
      } else {
        yErrLow.push(ev);
      }
    } else if (yErrLowCol) {
      yErr.push(0);
      yErrLow.push(Math.abs(coerceNumeric(yErrLowCol.values[i]) ?? 0));
    }
    if (xErrCol) {
      xErr.push(Math.abs(coerceNumeric(xErrCol.values[i]) ?? 0));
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

  return { curve, xs, ys, zs, xLabels, rowIndices, yErr, yErrLow, xErr };
}
