import type { AxisConfig, AxisScale } from '../../types/project';

export interface ScaleDomain {
  min: number;
  max: number;
  ticks: number[];
  minorTicks: number[];
  warnings: string[];
}

export function niceNum(range: number, round: boolean): number {
  if (!Number.isFinite(range) || range <= 0) return 1;
  const exponent = Math.floor(Math.log10(range));
  const fraction = range / Math.pow(10, exponent);
  let niceFraction: number;
  if (round) {
    if (fraction < 1.5) niceFraction = 1;
    else if (fraction < 3) niceFraction = 2;
    else if (fraction < 7) niceFraction = 5;
    else niceFraction = 10;
  } else {
    if (fraction <= 1) niceFraction = 1;
    else if (fraction <= 2) niceFraction = 2;
    else if (fraction <= 5) niceFraction = 5;
    else niceFraction = 10;
  }
  return niceFraction * Math.pow(10, exponent);
}

export function computeAxisDomain(
  axis: AxisConfig,
  rawValues: number[],
): ScaleDomain {
  const warnings: string[] = [];
  let finite = rawValues.filter((v) => Number.isFinite(v));

  if (axis.scale === 'log') {
    const nonPos = finite.filter((v) => v <= 0).length;
    if (nonPos > 0) {
      warnings.push(`Logarithmic axis '${axis.title || axis.id}' ignored ${nonPos} non-positive values (<= 0).`);
    }
    finite = finite.filter((v) => v > 0);
  }

  let dataMin = finite.length ? Math.min(...finite) : axis.scale === 'log' ? 1 : 0;
  let dataMax = finite.length ? Math.max(...finite) : axis.scale === 'log' ? 10 : 10;

  if (!axis.autoRange && axis.min !== null && axis.max !== null) {
    if (axis.scale === 'log' && (axis.min <= 0 || axis.max <= 0)) {
      warnings.push(`Manual log range [${axis.min}, ${axis.max}] must be > 0; reverting to auto bounds.`);
    } else if (axis.min < axis.max) {
      dataMin = axis.min;
      dataMax = axis.max;
    } else {
      warnings.push(`Invalid manual axis bounds (${axis.min} >= ${axis.max}); reverting to auto bounds.`);
    }
  } else {
    if (dataMin === dataMax) {
      const pad = axis.scale === 'log' ? dataMin * 0.5 : Math.abs(dataMin) * 0.1 || 1;
      dataMin = axis.scale === 'log' ? Math.max(dataMin / 2, 1e-12) : dataMin - pad;
      dataMax = axis.scale === 'log' ? dataMax * 2 : dataMax + pad;
    } else if (axis.scale !== 'log') {
      const span = dataMax - dataMin;
      dataMin -= span * 0.04;
      dataMax += span * 0.04;
    }
  }

  if (axis.scale === 'log') {
    const minExp = Math.floor(Math.log10(Math.max(dataMin, 1e-15)));
    const maxExp = Math.ceil(Math.log10(Math.max(dataMax, 1e-12)));
    const minVal = axis.autoRange ? Math.pow(10, minExp) : dataMin;
    const maxVal = axis.autoRange ? Math.pow(10, maxExp) : dataMax;
    const ticks: number[] = [];
    const minorTicks: number[] = [];
    for (let e = minExp; e <= maxExp; e += 1) {
      const base = Math.pow(10, e);
      if (base >= minVal * 0.999 && base <= maxVal * 1.001) ticks.push(base);
      for (let m = 2; m <= 9; m += 1) {
        const sub = m * base;
        if (sub > minVal && sub < maxVal) minorTicks.push(sub);
      }
    }
    return { min: minVal, max: maxVal, ticks, minorTicks, warnings };
  }

  const targetTicks = Math.max(2, Math.min(axis.majorTicks || 6, 20));
  const range = niceNum(dataMax - dataMin, false);
  const step = axis.tickStep && axis.tickStep > 0 ? axis.tickStep : niceNum(range / (targetTicks - 1), true);
  const niceMin = axis.autoRange ? Math.floor(dataMin / step) * step : dataMin;
  const niceMax = axis.autoRange ? Math.ceil(dataMax / step) * step : dataMax;

  const ticks: number[] = [];
  const startTick = Math.ceil((niceMin - step * 1e-9) / step) * step;
  for (let t = startTick; t <= niceMax + step * 1e-9 && ticks.length < 100; t += step) {
    const clean = Math.abs(t) < step * 1e-9 ? 0 : Number(t.toPrecision(12));
    ticks.push(clean);
  }

  const minorTicks: number[] = [];
  if (axis.minorTicks && ticks.length >= 1) {
    const subStep = step / 5;
    for (let t = niceMin; t <= niceMax + subStep * 1e-9 && minorTicks.length < 400; t += subStep) {
      const nearMajor = ticks.some((maj) => Math.abs(maj - t) < subStep * 0.1);
      if (!nearMajor) minorTicks.push(t);
    }
  }

  return { min: niceMin, max: niceMax, ticks, minorTicks, warnings };
}

export function mapValueToPixel(
  value: number,
  domainMin: number,
  domainMax: number,
  pxStart: number,
  pxEnd: number,
  scale: AxisScale,
  reversed: boolean,
): number {
  let norm: number;
  if (scale === 'log') {
    if (value <= 0 || domainMin <= 0 || domainMax <= 0) return NaN;
    const lMin = Math.log10(domainMin);
    const lMax = Math.log10(domainMax);
    norm = (Math.log10(value) - lMin) / Math.max(lMax - lMin, 1e-12);
  } else {
    norm = (value - domainMin) / Math.max(domainMax - domainMin, 1e-12);
  }
  if (reversed) norm = 1 - norm;
  return pxStart + norm * (pxEnd - pxStart);
}

export function formatTickValue(
  value: number,
  format: AxisConfig['tickFormat'],
  decimals: number,
  scale: AxisScale,
): string {
  if (!Number.isFinite(value)) return '';
  if (format === 'percent') return `${(value * 100).toFixed(decimals)}%`;
  if (format === 'fixed') return value.toFixed(decimals);
  if (format === 'scientific' || (scale === 'log' && (Math.abs(value) >= 1e4 || (Math.abs(value) > 0 && Math.abs(value) < 1e-2)))) {
    return value.toExponential(Math.min(decimals, 2));
  }
  if (Math.abs(value) >= 1e5 || (Math.abs(value) > 0 && Math.abs(value) < 1e-3)) {
    return value.toExponential(2);
  }
  return Number(value.toPrecision(6)).toString();
}
