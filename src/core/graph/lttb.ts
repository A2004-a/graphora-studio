export interface Point2D {
  x: number;
  y: number;
  origIndex: number;
}

/** Largest-Triangle-Three-Buckets (LTTB) downsampling preserving visual extrema for 100k+ point plots. */
export function downsampleLTTB(points: Point2D[], threshold: number): Point2D[] {
  const len = points.length;
  if (threshold >= len || threshold < 3) return points;

  const sampled: Point2D[] = [points[0]];
  const every = (len - 2) / (threshold - 2);
  let a = 0;

  for (let i = 0; i < threshold - 2; i += 1) {
    let avgX = 0;
    let avgY = 0;
    const avgStart = Math.floor((i + 1) * every) + 1;
    let avgEnd = Math.floor((i + 2) * every) + 1;
    if (avgEnd >= len) avgEnd = len;
    const avgLen = Math.max(avgEnd - avgStart, 1);

    for (let j = avgStart; j < avgEnd; j += 1) {
      avgX += points[j].x;
      avgY += points[j].y;
    }
    avgX /= avgLen;
    avgY /= avgLen;

    const rangeOffs = Math.floor(i * every) + 1;
    const rangeTo = Math.floor((i + 1) * every) + 1;
    const pointAX = points[a].x;
    const pointAY = points[a].y;

    let maxArea = -1;
    let nextA = rangeOffs;
    for (let j = rangeOffs; j < rangeTo && j < len; j += 1) {
      const area = Math.abs(
        (pointAX - avgX) * (points[j].y - pointAY) -
          (pointAX - points[j].x) * (avgY - pointAY),
      ) * 0.5;
      if (area > maxArea) {
        maxArea = area;
        nextA = j;
      }
    }
    sampled.push(points[nextA]);
    a = nextA;
  }

  sampled.push(points[len - 1]);
  return sampled;
}
