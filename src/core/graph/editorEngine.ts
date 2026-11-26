export type LengthUnit = 'px' | 'in' | 'cm' | 'mm';

export interface BoxBounds {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  locked?: boolean;
  zIndex: number;
}

export interface SnapLine {
  orientation: 'h' | 'v';
  pos: number;
  kind: 'grid' | 'guide' | 'object';
}

export interface RichTextRun {
  text: string;
  script?: 'normal' | 'super' | 'sub';
}

const GREEK_AND_SYMBOLS: Record<string, string> = {
  '\\alpha': 'α',
  '\\beta': 'β',
  '\\gamma': 'γ',
  '\\delta': 'δ',
  '\\epsilon': 'ε',
  '\\zeta': 'ζ',
  '\\eta': 'η',
  '\\theta': 'θ',
  '\\iota': 'ι',
  '\\kappa': 'κ',
  '\\lambda': 'λ',
  '\\mu': 'μ',
  '\\nu': 'ν',
  '\\xi': 'ξ',
  '\\pi': 'π',
  '\\rho': 'ρ',
  '\\sigma': 'σ',
  '\\tau': 'τ',
  '\\upsilon': 'υ',
  '\\phi': 'φ',
  '\\chi': 'χ',
  '\\psi': 'ψ',
  '\\omega': 'ω',
  '\\Gamma': 'Γ',
  '\\Delta': 'Δ',
  '\\Theta': 'Θ',
  '\\Lambda': 'Λ',
  '\\Sigma': 'Σ',
  '\\Phi': 'Φ',
  '\\Psi': 'Ψ',
  '\\Omega': 'Ω',
  '\\pm': '±',
  '\\mp': '∓',
  '\\times': '×',
  '\\cdot': '·',
  '\\div': '÷',
  '\\leq': '≤',
  '\\geq': '≥',
  '\\neq': '≠',
  '\\approx': '≈',
  '\\infty': '∞',
  '\\deg': '°',
  '\\circ': '°',
  '\\rightarrow': '→',
  '\\leftarrow': '←',
  '\\leftrightarrow': '↔',
  '\\partial': '∂',
  '\\nabla': '∇',
  '\\sum': '∑',
  '\\int': '∫',
  '\\sqrt': '√',
};

/** Convert between pixels and physical dimensions deterministically at a target DPI. */
export function convertLength(value: number, from: LengthUnit, to: LengthUnit, dpi = 96): number {
  if (!Number.isFinite(value)) return 0;
  const safeDpi = Math.max(1, dpi);
  let px: number;
  if (from === 'px') px = value;
  else if (from === 'in') px = value * safeDpi;
  else if (from === 'cm') px = (value / 2.54) * safeDpi;
  else px = (value / 25.4) * safeDpi;

  if (to === 'px') return px;
  if (to === 'in') return px / safeDpi;
  if (to === 'cm') return (px / safeDpi) * 2.54;
  return (px / safeDpi) * 25.4;
}

/** Expand TeX-style Greek macros & symbols into crisp Unicode runs cleanly separating ^super and _sub groups. */
export function parseRichSciText(input: string): RichTextRun[] {
  let normalized = input;
  for (const [macro, glyph] of Object.entries(GREEK_AND_SYMBOLS)) {
    normalized = normalized.split(macro).join(glyph);
  }
  const runs: RichTextRun[] = [];
  let buf = '';
  let i = 0;

  const flushNormal = () => {
    if (buf) {
      runs.push({ text: buf, script: 'normal' });
      buf = '';
    }
  };

  while (i < normalized.length) {
    const ch = normalized[i];
    if ((ch === '^' || ch === '_') && i + 1 < normalized.length) {
      flushNormal();
      const script = ch === '^' ? 'super' : 'sub';
      i += 1;
      if (normalized[i] === '{') {
        const close = normalized.indexOf('}', i + 1);
        if (close !== -1) {
          runs.push({ text: normalized.slice(i + 1, close), script });
          i = close + 1;
          continue;
        }
      }
      runs.push({ text: normalized[i], script });
      i += 1;
      continue;
    }
    buf += ch;
    i += 1;
  }
  flushNormal();
  return runs;
}

/** Render rich scientific text with native superscript/subscript scaling on Canvas 2D. */
export function drawRichSciText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fontSize: number,
  fontFamily: string,
  opts?: { bold?: boolean; italic?: boolean; underline?: boolean; align?: 'left' | 'center' | 'right'; color?: string },
): void {
  const runs = parseRichSciText(text);
  const weight = opts?.bold ? 'bold' : 'normal';
  const slant = opts?.italic ? 'italic' : 'normal';
  const subSize = Math.max(7, Math.round(fontSize * 0.72));

  const widths = runs.map((r) => {
    ctx.font = `${slant} ${weight} ${r.script === 'normal' ? fontSize : subSize}px ${fontFamily}`;
    return ctx.measureText(r.text).width;
  });
  const totalW = widths.reduce((a, b) => a + b, 0);

  let curX = x;
  if (opts?.align === 'center') curX -= totalW / 2;
  else if (opts?.align === 'right') curX -= totalW;

  ctx.save();
  if (opts?.color) ctx.fillStyle = opts.color;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  runs.forEach((run, idx) => {
    const sz = run.script === 'normal' ? fontSize : subSize;
    const dy = run.script === 'super' ? -fontSize * 0.3 : run.script === 'sub' ? fontSize * 0.28 : 0;
    ctx.font = `${slant} ${weight} ${sz}px ${fontFamily}`;
    ctx.fillText(run.text, curX, y + dy);
    curX += widths[idx];
  });

  if (opts?.underline && totalW > 0) {
    const lineX = opts?.align === 'center' ? x - totalW / 2 : opts?.align === 'right' ? x - totalW : x;
    ctx.strokeStyle = opts?.color ?? String(ctx.fillStyle);
    ctx.lineWidth = Math.max(1, fontSize * 0.08);
    ctx.beginPath();
    ctx.moveTo(lineX, y + fontSize * 0.52);
    ctx.lineTo(lineX + totalW, y + fontSize * 0.52);
    ctx.stroke();
  }
  ctx.restore();
}

export type AlignMode = 'left' | 'centerH' | 'right' | 'top' | 'centerV' | 'bottom';
export type DistributeMode = 'horizontal' | 'vertical' | 'equalW' | 'equalH';

export function computeGroupBounds(items: BoxBounds[]): { x: number; y: number; width: number; height: number } | null {
  if (!items.length) return null;
  const x0 = Math.min(...items.map((it) => it.x));
  const y0 = Math.min(...items.map((it) => it.y));
  const x1 = Math.max(...items.map((it) => it.x + it.width));
  const y1 = Math.max(...items.map((it) => it.y + it.height));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/** Align unlocked target objects either to each other or to a parent container (Figure / Plot box). */
export function alignBoxes<T extends BoxBounds>(
  items: T[],
  selectedIds: string[],
  mode: AlignMode,
  containerBounds?: { x: number; y: number; width: number; height: number },
): T[] {
  const targets = items.filter((it) => selectedIds.includes(it.id) && !it.locked);
  if (!targets.length) return items;
  if (!containerBounds && targets.length < 2) return items;

  const ref = containerBounds ?? computeGroupBounds(targets)!;
  const idSet = new Set(targets.map((t) => t.id));

  return items.map((it) => {
    if (!idSet.has(it.id)) return it;
    if (mode === 'left') return { ...it, x: ref.x };
    if (mode === 'right') return { ...it, x: ref.x + ref.width - it.width };
    if (mode === 'centerH') return { ...it, x: Math.round(ref.x + (ref.width - it.width) / 2) };
    if (mode === 'top') return { ...it, y: ref.y };
    if (mode === 'bottom') return { ...it, y: ref.y + ref.height - it.height };
    return { ...it, y: Math.round(ref.y + (ref.height - it.height) / 2) };
  });
}

/** Distribute centers/gaps evenly or normalize dimensions across multi-selected objects. */
export function distributeBoxes<T extends BoxBounds>(
  items: T[],
  selectedIds: string[],
  mode: DistributeMode,
): T[] {
  const targets = items.filter((it) => selectedIds.includes(it.id) && !it.locked);
  if (targets.length < 2) return items;

  if (mode === 'equalW') {
    const targetW = targets[0].width;
    const idSet = new Set(targets.map((t) => t.id));
    return items.map((it) => (idSet.has(it.id) ? { ...it, width: targetW } : it));
  }
  if (mode === 'equalH') {
    const targetH = targets[0].height;
    const idSet = new Set(targets.map((t) => t.id));
    return items.map((it) => (idSet.has(it.id) ? { ...it, height: targetH } : it));
  }
  if (targets.length < 3) return items;

  const sorted = [...targets].sort((a, b) => (mode === 'horizontal' ? a.x - b.x : a.y - b.y));
  const updates = new Map<string, { x?: number; y?: number }>();

  if (mode === 'horizontal') {
    const minX = sorted[0].x;
    const maxRight = sorted[sorted.length - 1].x + sorted[sorted.length - 1].width;
    const totalBoxW = sorted.reduce((s, it) => s + it.width, 0);
    const gap = (maxRight - minX - totalBoxW) / (sorted.length - 1);
    let cursor = minX;
    for (const s of sorted) {
      updates.set(s.id, { x: Math.round(cursor) });
      cursor += s.width + gap;
    }
  } else {
    const minY = sorted[0].y;
    const maxBottom = sorted[sorted.length - 1].y + sorted[sorted.length - 1].height;
    const totalBoxH = sorted.reduce((s, it) => s + it.height, 0);
    const gap = (maxBottom - minY - totalBoxH) / (sorted.length - 1);
    let cursor = minY;
    for (const s of sorted) {
      updates.set(s.id, { y: Math.round(cursor) });
      cursor += s.height + gap;
    }
  }

  return items.map((it) => {
    const patch = updates.get(it.id);
    return patch ? { ...it, ...patch } : it;
  });
}

/** Snap moving rect to grid lines, explicit user guides, and other object edges/centers. */
export function computeSnapPosition(
  moving: { x: number; y: number; width: number; height: number },
  others: { x: number; y: number; width: number; height: number }[],
  guides: { orientation: 'h' | 'v'; position: number }[],
  gridSpacing: number,
  opts: { snapGrid: boolean; snapGuides: boolean; snapObjects: boolean; threshold?: number },
): { x: number; y: number; activeLines: SnapLine[] } {
  const thresh = opts.threshold ?? 6;
  let bestDx: { dist: number; delta: number; line?: SnapLine } = { dist: thresh + 1, delta: 0 };
  let bestDy: { dist: number; delta: number; line?: SnapLine } = { dist: thresh + 1, delta: 0 };

  const xAnchors = [moving.x, moving.x + moving.width / 2, moving.x + moving.width];
  const yAnchors = [moving.y, moving.y + moving.height / 2, moving.y + moving.height];

  if (opts.snapGuides) {
    for (const g of guides) {
      if (g.orientation === 'v') {
        for (const xa of xAnchors) {
          const d = Math.abs(xa - g.position);
          if (d < bestDx.dist) {
            bestDx = { dist: d, delta: g.position - xa, line: { orientation: 'v', pos: g.position, kind: 'guide' } };
          }
        }
      } else {
        for (const ya of yAnchors) {
          const d = Math.abs(ya - g.position);
          if (d < bestDy.dist) {
            bestDy = { dist: d, delta: g.position - ya, line: { orientation: 'h', pos: g.position, kind: 'guide' } };
          }
        }
      }
    }
  }

  if (opts.snapObjects) {
    for (const o of others) {
      const oXs = [o.x, o.x + o.width / 2, o.x + o.width];
      const oYs = [o.y, o.y + o.height / 2, o.y + o.height];
      for (const xa of xAnchors) {
        for (const ox of oXs) {
          const d = Math.abs(xa - ox);
          if (d < bestDx.dist) {
            bestDx = { dist: d, delta: ox - xa, line: { orientation: 'v', pos: ox, kind: 'object' } };
          }
        }
      }
      for (const ya of yAnchors) {
        for (const oy of oYs) {
          const d = Math.abs(ya - oy);
          if (d < bestDy.dist) {
            bestDy = { dist: d, delta: oy - ya, line: { orientation: 'h', pos: oy, kind: 'object' } };
          }
        }
      }
    }
  }

  if (opts.snapGrid && gridSpacing > 1) {
    const gx = Math.round(moving.x / gridSpacing) * gridSpacing;
    const gy = Math.round(moving.y / gridSpacing) * gridSpacing;
    if (bestDx.dist > thresh && Math.abs(gx - moving.x) <= thresh) {
      bestDx = { dist: Math.abs(gx - moving.x), delta: gx - moving.x, line: { orientation: 'v', pos: gx, kind: 'grid' } };
    }
    if (bestDy.dist > thresh && Math.abs(gy - moving.y) <= thresh) {
      bestDy = { dist: Math.abs(gy - moving.y), delta: gy - moving.y, line: { orientation: 'h', pos: gy, kind: 'grid' } };
    }
  }

  const activeLines: SnapLine[] = [];
  if (bestDx.line && bestDx.dist <= thresh) activeLines.push(bestDx.line);
  if (bestDy.line && bestDy.dist <= thresh) activeLines.push(bestDy.line);

  return {
    x: Math.round(moving.x + (bestDx.dist <= thresh ? bestDx.delta : 0)),
    y: Math.round(moving.y + (bestDy.dist <= thresh ? bestDy.delta : 0)),
    activeLines,
  };
}

/** Deterministic z-index normalization across layers/items. */
export function reorderZOrder<T extends { id: string; zIndex: number }>(
  items: T[],
  selectedIds: string[],
  action: 'front' | 'back' | 'forward' | 'backward',
): T[] {
  const idSet = new Set(selectedIds);
  const sorted = [...items].sort((a, b) => a.zIndex - b.zIndex);
  const sel = sorted.filter((it) => idSet.has(it.id));
  const rest = sorted.filter((it) => !idSet.has(it.id));
  let reordered: T[];

  if (action === 'front') {
    reordered = [...rest, ...sel];
  } else if (action === 'back') {
    reordered = [...sel, ...rest];
  } else if (action === 'forward') {
    reordered = [...sorted];
    for (let i = reordered.length - 2; i >= 0; i -= 1) {
      if (idSet.has(reordered[i].id) && !idSet.has(reordered[i + 1].id)) {
        const tmp = reordered[i];
        reordered[i] = reordered[i + 1];
        reordered[i + 1] = tmp;
      }
    }
  } else {
    reordered = [...sorted];
    for (let i = 1; i < reordered.length; i += 1) {
      if (idSet.has(reordered[i].id) && !idSet.has(reordered[i - 1].id)) {
        const tmp = reordered[i];
        reordered[i] = reordered[i - 1];
        reordered[i - 1] = tmp;
      }
    }
  }

  const nextZ = new Map<string, number>();
  reordered.forEach((it, idx) => nextZ.set(it.id, idx + 1));
  return items.map((it) => ({ ...it, zIndex: nextZ.get(it.id) ?? it.zIndex }));
}
