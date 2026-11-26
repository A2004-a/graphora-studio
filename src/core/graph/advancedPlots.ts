export interface StreamlinePath {
  points: { x: number; y: number }[];
}

export interface ParetoItem {
  label: string;
  value: number;
  cumPercent: number;
}

export interface RoseSector {
  angleCenterRad: number;
  angleWidthRad: number;
  radius: number;
}

function erfApprox(x: number): number {
  const sign = x >= 0 ? 1 : -1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t) *
      Math.exp(-ax * ax);
  return sign * y;
}

export function normalCdf(z: number): number {
  return 0.5 * (1 + erfApprox(z / Math.SQRT2));
}

/** Build a Pareto breakdown sorted descending by magnitude with cumulative percentage (0..100). */
export function computeParetoData(labels: string[], values: number[]): ParetoItem[] {
  const paired = values
    .map((v, idx) => ({
      label: labels[idx] ?? `Item ${idx + 1}`,
      value: Math.max(0, Number.isFinite(v) ? v : 0),
    }))
    .filter((item) => Number.isFinite(item.value));
  paired.sort((a, b) => b.value - a.value);
  const total = paired.reduce((s, p) => s + p.value, 0) || 1;
  let running = 0;
  return paired.map((p) => {
    running += p.value;
    return {
      label: p.label,
      value: p.value,
      cumPercent: (running / total) * 100,
    };
  });
}

/** Compute empirical vs theoretical Normal P-P coordinates in [0, 1]. */
export function computePPPlotData(values: number[]): { theo: number; emp: number }[] {
  const finite = values.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  const n = finite.length;
  if (n < 2) return [];
  const mean = finite.reduce((a, b) => a + b, 0) / n;
  const std = Math.sqrt(finite.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1)) || 1;
  return finite.map((v, i) => ({
    theo: normalCdf((v - mean) / std),
    emp: (i + 0.5) / n,
  }));
}

/** Group angular measurements into radial frequency/magnitude rose sectors. */
export function computeRoseBins(angles: number[], weights: number[], numBins = 16): RoseSector[] {
  const bins = new Array<number>(numBins).fill(0);
  const finiteAngles = angles.filter((a) => Number.isFinite(a));
  if (!finiteAngles.length) return [];
  const maxAbs = Math.max(...finiteAngles.map((a) => Math.abs(a)));
  const isRadians = maxAbs <= Math.PI * 2 + 0.15;

  for (let i = 0; i < angles.length; i += 1) {
    const a = angles[i];
    if (!Number.isFinite(a)) continue;
    const deg = isRadians ? (a * 180) / Math.PI : a;
    const normDeg = ((deg % 360) + 360) % 360;
    const bin = Math.min(numBins - 1, Math.floor((normDeg / 360) * numBins));
    const w = i < weights.length && Number.isFinite(weights[i]) ? Math.max(0, weights[i]) : 1;
    bins[bin] += w;
  }

  const width = (2 * Math.PI) / numBins;
  return bins.map((radius, b) => ({
    angleCenterRad: (b + 0.5) * width - Math.PI / 2,
    angleWidthRad: width * 0.9,
    radius,
  }));
}

/** Integrate 2D streamlines using RK2 midpoint stepping over scattered or gridded (x, y, u, v) samples. */
export function computeStreamlineSegments(
  xs: number[],
  ys: number[],
  us: number[],
  vs: number[],
  gridResolution = 16,
): StreamlinePath[] {
  const pts: { x: number; y: number; u: number; v: number }[] = [];
  const n = Math.min(xs.length, ys.length, us.length, vs.length);
  for (let i = 0; i < n; i += 1) {
    if (Number.isFinite(xs[i]) && Number.isFinite(ys[i]) && Number.isFinite(us[i]) && Number.isFinite(vs[i])) {
      pts.push({ x: xs[i], y: ys[i], u: us[i], v: vs[i] });
    }
  }
  if (pts.length < 4) return [];

  const xMin = Math.min(...pts.map((p) => p.x));
  const xMax = Math.max(...pts.map((p) => p.x));
  const yMin = Math.min(...pts.map((p) => p.y));
  const yMax = Math.max(...pts.map((p) => p.y));
  const dxSpan = Math.max(xMax - xMin, 1e-9);
  const dySpan = Math.max(yMax - yMin, 1e-9);

  // Sample velocity onto regular coarse grid via inverse-distance weighting
  const gN = gridResolution;
  const uGrid: number[][] = Array.from({ length: gN }, () => new Array<number>(gN).fill(0));
  const vGrid: number[][] = Array.from({ length: gN }, () => new Array<number>(gN).fill(0));
  for (let gy = 0; gy < gN; gy += 1) {
    const py = yMin + (gy / (gN - 1)) * dySpan;
    for (let gx = 0; gx < gN; gx += 1) {
      const px = xMin + (gx / (gN - 1)) * dxSpan;
      let wSum = 0;
      let uSum = 0;
      let vSum = 0;
      for (const p of pts) {
        const nx = (p.x - px) / dxSpan;
        const ny = (p.y - py) / dySpan;
        const d2 = nx * nx + ny * ny;
        if (d2 < 1e-10) {
          uSum = p.u;
          vSum = p.v;
          wSum = 1;
          break;
        }
        const w = 1 / (d2 * d2 + 1e-6);
        wSum += w;
        uSum += w * p.u;
        vSum += w * p.v;
      }
      uGrid[gy][gx] = uSum / (wSum || 1);
      vGrid[gy][gx] = vSum / (wSum || 1);
    }
  }

  const sampleVel = (px: number, py: number): [number, number] | null => {
    if (px < xMin || px > xMax || py < yMin || py > yMax) return null;
    const fx = ((px - xMin) / dxSpan) * (gN - 1);
    const fy = ((py - yMin) / dySpan) * (gN - 1);
    const x0 = Math.max(0, Math.min(gN - 2, Math.floor(fx)));
    const y0 = Math.max(0, Math.min(gN - 2, Math.floor(fy)));
    const tx = fx - x0;
    const ty = fy - y0;
    const u =
      (1 - tx) * (1 - ty) * uGrid[y0][x0] +
      tx * (1 - ty) * uGrid[y0][x0 + 1] +
      (1 - tx) * ty * uGrid[y0 + 1][x0] +
      tx * ty * uGrid[y0 + 1][x0 + 1];
    const v =
      (1 - tx) * (1 - ty) * vGrid[y0][x0] +
      tx * (1 - ty) * vGrid[y0][x0 + 1] +
      (1 - tx) * ty * vGrid[y0 + 1][x0] +
      tx * ty * vGrid[y0 + 1][x0 + 1];
    return [u, v];
  };

  const stepDist = 0.03 * Math.max(dxSpan, dySpan);
  const paths: StreamlinePath[] = [];
  const seedsPerAxis = 6;
  for (let sy = 0; sy < seedsPerAxis; sy += 1) {
    for (let sx = 0; sx < seedsPerAxis; sx += 1) {
      let cx = xMin + ((sx + 0.5) / seedsPerAxis) * dxSpan;
      let cy = yMin + ((sy + 0.5) / seedsPerAxis) * dySpan;
      const line: { x: number; y: number }[] = [{ x: cx, y: cy }];
      for (let step = 0; step < 32; step += 1) {
        const k1 = sampleVel(cx, cy);
        if (!k1) break;
        const speed1 = Math.hypot(k1[0], k1[1]);
        if (speed1 < 1e-12) break;
        const mx = cx + 0.5 * stepDist * (k1[0] / speed1) * (dxSpan / Math.max(dxSpan, dySpan));
        const my = cy + 0.5 * stepDist * (k1[1] / speed1) * (dySpan / Math.max(dxSpan, dySpan));
        const k2 = sampleVel(mx, my) ?? k1;
        const speed2 = Math.hypot(k2[0], k2[1]);
        if (speed2 < 1e-12) break;
        cx += stepDist * (k2[0] / speed2) * (dxSpan / Math.max(dxSpan, dySpan));
        cy += stepDist * (k2[1] / speed2) * (dySpan / Math.max(dxSpan, dySpan));
        if (cx < xMin || cx > xMax || cy < yMin || cy > yMax) break;
        line.push({ x: cx, y: cy });
      }
      if (line.length >= 2) paths.push({ points: line });
    }
  }
  return paths;
}
