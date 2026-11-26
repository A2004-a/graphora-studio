import type {
  CellValue,
  ColumnRole,
  FilterSpec,
  SortSpec,
  WorkbookColumn,
  Worksheet,
} from '../../types/project';

export interface QuickSummary {
  count: number;
  missing: number;
  sum: number;
  mean: number;
  stdDev: number;
  min: number;
  max: number;
}

const INVALID_NUMERIC_TOKENS = new Set(['', 'na', 'nan', 'null', 'none', '-', '--', 'infinity', '-infinity', '+infinity']);

export function coerceNumeric(val: CellValue | unknown): number | null {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (INVALID_NUMERIC_TOKENS.has(trimmed.toLowerCase())) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

const X_LIKE_ROLES = new Set<ColumnRole>(['X', 'Time', 'Date', 'Category', 'Frequency']);

/** Resolve default X and Y columns honoring explicit column roles and avoiding self-plotting. */
export function resolveDefaultXYColumns(
  columns: WorkbookColumn[],
  selectedColIds?: string[],
): { xCol?: WorkbookColumn; yCols: WorkbookColumn[] } {
  if (!columns.length) return { xCol: undefined, yCols: [] };
  const xCol = columns.find((c) => X_LIKE_ROLES.has(c.role)) ?? columns[0];
  const explicitSelectedYs = selectedColIds?.length
    ? columns.filter((c) => selectedColIds.includes(c.id) && c.id !== xCol.id)
    : [];
  if (explicitSelectedYs.length) {
    return { xCol, yCols: explicitSelectedYs };
  }
  const roleYs = columns.filter((c) => c.role === 'Y' && c.id !== xCol.id);
  if (roleYs.length) {
    return { xCol, yCols: roleYs };
  }
  const fallbackY = columns.find((c) => c.id !== xCol.id);
  return { xCol, yCols: fallbackY ? [fallbackY] : [] };
}

export function extractNumericValues(values: CellValue[], maskedRows?: number[]): number[] {
  const maskSet = maskedRows ? new Set(maskedRows) : null;
  const out: number[] = [];
  for (let i = 0; i < values.length; i += 1) {
    if (maskSet?.has(i)) continue;
    const n = coerceNumeric(values[i]);
    if (n !== null) out.push(n);
  }
  return out;
}

export function computeQuickSummary(values: CellValue[], maskedRows?: number[]): QuickSummary | null {
  const nums = extractNumericValues(values, maskedRows);
  const count = nums.length;
  if (count === 0) return null;
  const sum = nums.reduce((a, b) => a + b, 0);
  const mean = sum / count;
  let min = nums[0];
  let max = nums[0];
  let sqDiff = 0;
  for (let i = 0; i < count; i += 1) {
    const v = nums[i];
    if (v < min) min = v;
    if (v > max) max = v;
    sqDiff += (v - mean) ** 2;
  }
  const stdDev = count > 1 ? Math.sqrt(sqDiff / (count - 1)) : 0;
  return {
    count,
    missing: values.length - count,
    sum,
    mean,
    stdDev,
    min,
    max,
  };
}

export function sortWorksheetRows(sheet: Worksheet, sort: SortSpec): Worksheet {
  const colIdx = sheet.columns.findIndex((c) => c.id === sort.columnId);
  if (colIdx === -1) return sheet;
  const col = sheet.columns[colIdx];
  const indices = Array.from({ length: sheet.rowCount }, (_, i) => i);

  indices.sort((a, b) => {
    const va = col.values[a];
    const vb = col.values[b];
    if (va === null || va === undefined || va === '') return 1;
    if (vb === null || vb === undefined || vb === '') return -1;
    let cmp = 0;
    if (typeof va === 'number' && typeof vb === 'number') {
      cmp = va - vb;
    } else {
      cmp = String(va).localeCompare(String(vb), undefined, { numeric: true });
    }
    return sort.direction === 'asc' ? cmp : -cmp;
  });

  const nextColumns = sheet.columns.map((c) => {
    const nextVals = indices.map((idx) => c.values[idx] ?? null);
    const nextMasked = c.maskedRows
      ? c.maskedRows.map((oldRow) => indices.indexOf(oldRow)).filter((r) => r >= 0)
      : undefined;
    return {
      ...c,
      values: nextVals,
      formulas: undefined, // row order changed; freeze calculated values safely
      maskedRows: nextMasked,
    };
  });

  return { ...sheet, columns: nextColumns, sortSpec: sort };
}

export function getFilteredRowIndices(sheet: Worksheet, filters: FilterSpec[]): number[] {
  if (!filters.length) {
    return Array.from({ length: sheet.rowCount }, (_, i) => i);
  }
  const out: number[] = [];
  for (let r = 0; r < sheet.rowCount; r += 1) {
    let matches = true;
    for (const f of filters) {
      const col = sheet.columns.find((c) => c.id === f.columnId);
      if (!col) continue;
      const cell = col.values[r];
      const str = cell === null || cell === undefined ? '' : String(cell);
      const num = typeof cell === 'number' ? cell : Number(str);
      const targetNum = Number(f.value);
      if (f.operator === 'not_empty') {
        if (str.trim() === '') matches = false;
      } else if (f.operator === 'contains') {
        if (!str.toLowerCase().includes(f.value.toLowerCase())) matches = false;
      } else if (f.operator === 'eq') {
        if (str !== f.value) matches = false;
      } else if (f.operator === 'neq') {
        if (str === f.value) matches = false;
      } else if (f.operator === 'gt') {
        if (!Number.isFinite(num) || !Number.isFinite(targetNum) || !(num > targetNum)) matches = false;
      } else if (f.operator === 'lt') {
        if (!Number.isFinite(num) || !Number.isFinite(targetNum) || !(num < targetNum)) matches = false;
      }
      if (!matches) break;
    }
    if (matches) out.push(r);
  }
  return out;
}

export function createDerivedColumn(
  sourceCol: WorkbookColumn,
  name: string,
  values: CellValue[],
  role: ColumnRole = 'Y',
  units?: string,
): WorkbookColumn {
  return {
    id: `col-${crypto.randomUUID().slice(0, 8)}`,
    name,
    description: `Derived from ${sourceCol.name}`,
    units: units ?? sourceCol.units,
    role,
    dataType: 'float',
    width: Math.max(sourceCol.width, 110),
    values,
  };
}

export function fillSeriesValues(
  start: number,
  step: number,
  count: number,
): number[] {
  const out: number[] = [];
  for (let i = 0; i < count; i += 1) {
    out.push(Number((start + i * step).toPrecision(12)));
  }
  return out;
}

function isMissingCell(val: CellValue): boolean {
  return val === null || val === undefined || (typeof val === 'string' && val.trim() === '');
}

/** Find and replace cell text or numbers across a single column or entire worksheet. */
export function findAndReplaceInSheet(
  sheet: Worksheet,
  query: string,
  replacement: string,
  options?: { colId?: string; matchCase?: boolean; exactCell?: boolean },
): { sheet: Worksheet; count: number } {
  if (!query) return { sheet, count: 0 };
  const matchCase = Boolean(options?.matchCase);
  const exactCell = Boolean(options?.exactCell);
  const needle = matchCase ? query : query.toLowerCase();
  let count = 0;

  const nextColumns = sheet.columns.map((col) => {
    if (options?.colId && col.id !== options.colId) return col;
    const nextFormulas = col.formulas ? { ...col.formulas } : undefined;
    const nextValues = col.values.map((val, rowIdx) => {
      if (val === null || val === undefined) return val;
      const text = String(val);
      const hay = matchCase ? text : text.toLowerCase();
      let replacedText: string | null = null;
      if (exactCell) {
        if (hay === needle) replacedText = replacement;
      } else if (hay.includes(needle)) {
        if (matchCase) {
          replacedText = text.split(query).join(replacement);
        } else {
          const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          replacedText = text.replace(new RegExp(escaped, 'gi'), replacement);
        }
      }
      if (replacedText === null || replacedText === text) return val;
      count += 1;
      if (nextFormulas) delete nextFormulas[rowIdx];
      if (replacedText === '') return null;
      const asNum = Number(replacedText);
      if (col.dataType !== 'text' && replacedText.trim() !== '' && Number.isFinite(asNum)) {
        return col.dataType === 'integer' && Number.isInteger(asNum) ? Math.trunc(asNum) : asNum;
      }
      return replacedText;
    });
    return {
      ...col,
      values: nextValues,
      formulas: nextFormulas && Object.keys(nextFormulas).length ? nextFormulas : undefined,
    };
  });

  return { sheet: { ...sheet, columns: nextColumns }, count };
}

/** Identify 0-based duplicate row indices based on all columns or chosen key columns. */
export function detectDuplicateRows(
  sheet: Worksheet,
  keyColIds?: string[],
): { duplicateIndices: number[]; uniqueIndices: number[] } {
  const cols = keyColIds && keyColIds.length
    ? sheet.columns.filter((c) => keyColIds.includes(c.id))
    : sheet.columns;
  const seen = new Set<string>();
  const duplicateIndices: number[] = [];
  const uniqueIndices: number[] = [];

  for (let r = 0; r < sheet.rowCount; r += 1) {
    const key = cols.map((c) => JSON.stringify(c.values[r] ?? null)).join('|');
    if (seen.has(key)) {
      duplicateIndices.push(r);
    } else {
      seen.add(key);
      uniqueIndices.push(r);
    }
  }
  return { duplicateIndices, uniqueIndices };
}

/** Remove duplicate rows cleanly while remapping masked row indices. */
export function removeDuplicateRows(
  sheet: Worksheet,
  keyColIds?: string[],
): { sheet: Worksheet; removedCount: number } {
  const { duplicateIndices, uniqueIndices } = detectDuplicateRows(sheet, keyColIds);
  if (!duplicateIndices.length) return { sheet, removedCount: 0 };
  const oldToNew = new Map<number, number>();
  uniqueIndices.forEach((oldIdx, newIdx) => oldToNew.set(oldIdx, newIdx));

  const nextColumns = sheet.columns.map((c) => ({
    ...c,
    values: uniqueIndices.map((r) => c.values[r] ?? null),
    formulas: undefined,
    maskedRows: c.maskedRows
      ? c.maskedRows.map((oldR) => oldToNew.get(oldR)).filter((r): r is number => r !== undefined)
      : undefined,
  }));

  return {
    sheet: { ...sheet, rowCount: uniqueIndices.length, columns: nextColumns },
    removedCount: duplicateIndices.length,
  };
}

export type ImputationMethod = 'mean' | 'median' | 'linear' | 'ffill' | 'bfill' | 'constant';

/** Fill missing values across selected numeric/general columns cleanly. */
export function imputeMissingValues(
  sheet: Worksheet,
  colIds: string[],
  method: ImputationMethod,
  constantValue = 0,
): { sheet: Worksheet; filledCount: number } {
  let filledCount = 0;
  const targetSet = new Set(colIds);

  const nextColumns = sheet.columns.map((col) => {
    if (!targetSet.has(col.id)) return col;
    const vals = [...col.values];
    const nums = vals.map(coerceNumeric);

    if (method === 'mean' || method === 'median') {
      const valid = nums.filter((n): n is number => n !== null);
      if (!valid.length) return col;
      let fillVal: number;
      if (method === 'mean') {
        fillVal = valid.reduce((a, b) => a + b, 0) / valid.length;
      } else {
        const sorted = [...valid].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        fillVal = sorted.length % 2 === 1 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid]);
      }
      const rounded = Number(fillVal.toPrecision(10));
      for (let i = 0; i < vals.length; i += 1) {
        if (isMissingCell(vals[i])) {
          vals[i] = rounded;
          filledCount += 1;
        }
      }
    } else if (method === 'constant') {
      for (let i = 0; i < vals.length; i += 1) {
        if (isMissingCell(vals[i])) {
          vals[i] = constantValue;
          filledCount += 1;
        }
      }
    } else if (method === 'ffill') {
      let last: CellValue = null;
      for (let i = 0; i < vals.length; i += 1) {
        if (isMissingCell(vals[i])) {
          if (last !== null) {
            vals[i] = last;
            filledCount += 1;
          }
        } else {
          last = vals[i];
        }
      }
    } else if (method === 'bfill') {
      let nextVal: CellValue = null;
      for (let i = vals.length - 1; i >= 0; i -= 1) {
        if (isMissingCell(vals[i])) {
          if (nextVal !== null) {
            vals[i] = nextVal;
            filledCount += 1;
          }
        } else {
          nextVal = vals[i];
        }
      }
    } else if (method === 'linear') {
      const knownIdx = nums.map((v, idx) => (v !== null ? idx : -1)).filter((i) => i >= 0);
      if (knownIdx.length >= 2) {
        for (let i = 0; i < vals.length; i += 1) {
          if (!isMissingCell(vals[i])) continue;
          const prev = [...knownIdx].reverse().find((k) => k < i);
          const next = knownIdx.find((k) => k > i);
          if (prev !== undefined && next !== undefined) {
            const pVal = nums[prev]!;
            const nVal = nums[next]!;
            const t = (i - prev) / (next - prev);
            vals[i] = Number((pVal + t * (nVal - pVal)).toPrecision(10));
            filledCount += 1;
          }
        }
      }
    }

    return { ...col, values: vals };
  });

  return { sheet: { ...sheet, columns: nextColumns }, filledCount };
}

export type DomainTransformOp = 'ln' | 'log10' | 'exp' | 'sqrt' | 'reciprocal' | 'zscore' | 'minmax';

/** Compute domain-safe derived numeric column with explicit invalid-domain counts. */
export function applySafeDomainTransform(
  sheet: Worksheet,
  sourceColId: string,
  op: DomainTransformOp,
  targetColName?: string,
): { sheet: Worksheet; invalidCount: number; warning?: string } {
  const src = sheet.columns.find((c) => c.id === sourceColId);
  if (!src) return { sheet, invalidCount: 0, warning: 'Source column not found.' };

  const nums = src.values.map(coerceNumeric);
  const validNums = nums.filter((v): v is number => v !== null);
  let mean = 0;
  let std = 1;
  let minVal = 0;
  let span = 1;
  if (op === 'zscore' && validNums.length > 0) {
    mean = validNums.reduce((a, b) => a + b, 0) / validNums.length;
    const variance =
      validNums.length > 1
        ? validNums.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (validNums.length - 1)
        : 0;
    std = Math.sqrt(variance);
    if (std === 0) {
      return { sheet, invalidCount: validNums.length, warning: 'Cannot compute Z-score: column standard deviation is zero.' };
    }
  } else if (op === 'minmax' && validNums.length > 0) {
    minVal = Math.min(...validNums);
    span = Math.max(...validNums) - minVal;
    if (span === 0) {
      return { sheet, invalidCount: validNums.length, warning: 'Cannot normalize Min-Max: all numeric values are identical.' };
    }
  }

  let invalidCount = 0;
  const derived: CellValue[] = nums.map((x) => {
    if (x === null) return null;
    if (op === 'ln') {
      if (x <= 0) {
        invalidCount += 1;
        return null;
      }
      return Number(Math.log(x).toPrecision(10));
    }
    if (op === 'log10') {
      if (x <= 0) {
        invalidCount += 1;
        return null;
      }
      return Number(Math.log10(x).toPrecision(10));
    }
    if (op === 'sqrt') {
      if (x < 0) {
        invalidCount += 1;
        return null;
      }
      return Number(Math.sqrt(x).toPrecision(10));
    }
    if (op === 'reciprocal') {
      if (x === 0) {
        invalidCount += 1;
        return null;
      }
      return Number((1 / x).toPrecision(10));
    }
    if (op === 'exp') {
      const y = Math.exp(x);
      if (!Number.isFinite(y)) {
        invalidCount += 1;
        return null;
      }
      return Number(y.toPrecision(10));
    }
    if (op === 'zscore') {
      return Number(((x - mean) / std).toPrecision(10));
    }
    return Number(((x - minVal) / span).toPrecision(10));
  });

  const label = targetColName?.trim() || `${src.name}_${op}`;
  const outCol = createDerivedColumn(src, label, derived, src.role === 'X' ? 'X' : 'Y', op === 'zscore' || op === 'minmax' ? '' : src.units);
  const warning =
    invalidCount > 0
      ? `Transform '${op}' skipped ${invalidCount} out-of-domain values (replaced with empty cells).`
      : undefined;
  return {
    sheet: { ...sheet, columns: [...sheet.columns, outCol] },
    invalidCount,
    warning,
  };
}

/** Discretize a numeric column into equal-width or quantile categorical bins. */
export function binNumericColumn(
  sheet: Worksheet,
  sourceColId: string,
  bins = 5,
  mode: 'equal_width' | 'quantile' = 'equal_width',
  targetColName?: string,
): Worksheet {
  const src = sheet.columns.find((c) => c.id === sourceColId);
  if (!src) return sheet;
  const k = Math.max(2, Math.min(50, Math.round(bins)));
  const nums = src.values.map(coerceNumeric);
  const valid = nums.filter((v): v is number => v !== null).sort((a, b) => a - b);
  if (!valid.length) return sheet;

  const edges: number[] = [];
  if (mode === 'equal_width') {
    const lo = valid[0];
    const hi = valid[valid.length - 1];
    const step = hi === lo ? 1 : (hi - lo) / k;
    for (let i = 0; i <= k; i += 1) edges.push(lo + i * step);
  } else {
    for (let i = 0; i <= k; i += 1) {
      const pos = (i / k) * (valid.length - 1);
      const lo = Math.floor(pos);
      const hi = Math.ceil(pos);
      const frac = pos - lo;
      edges.push(valid[lo] * (1 - frac) + valid[hi] * frac);
    }
  }

  const binned: CellValue[] = nums.map((x) => {
    if (x === null) return null;
    for (let b = 0; b < k; b += 1) {
      const upper = edges[b + 1];
      if (x <= upper || b === k - 1) {
        return `[${Number(edges[b].toPrecision(4))}, ${Number(upper.toPrecision(4))}]`;
      }
    }
    return null;
  });

  const col: WorkbookColumn = {
    id: `col-${crypto.randomUUID().slice(0, 8)}`,
    name: targetColName?.trim() || `${src.name}_bin`,
    description: `${k}-bin ${mode} categorization of ${src.name}`,
    units: '',
    role: 'Category',
    dataType: 'text',
    width: 145,
    values: binned,
  };
  return { ...sheet, columns: [...sheet.columns, col] };
}

export function insertWorksheetRow(sheet: Worksheet, atIndex: number): Worksheet {
  const clamped = Math.max(0, Math.min(sheet.rowCount, atIndex));
  const nextColumns = sheet.columns.map((col) => {
    const vals = [...col.values];
    vals.splice(clamped, 0, null);
    const nextMasked = col.maskedRows?.map((r) => (r >= clamped ? r + 1 : r));
    return { ...col, values: vals, formulas: undefined, maskedRows: nextMasked };
  });
  return { ...sheet, rowCount: sheet.rowCount + 1, columns: nextColumns };
}

export function deleteWorksheetRows(sheet: Worksheet, rowIndices: number[]): Worksheet {
  const delSet = new Set(rowIndices.filter((r) => r >= 0 && r < sheet.rowCount));
  if (!delSet.size || sheet.rowCount - delSet.size < 1) return sheet;
  const keep = Array.from({ length: sheet.rowCount }, (_, i) => i).filter((r) => !delSet.has(r));
  const remap = new Map<number, number>();
  keep.forEach((oldIdx, newIdx) => remap.set(oldIdx, newIdx));

  const nextColumns = sheet.columns.map((col) => ({
    ...col,
    values: keep.map((r) => col.values[r] ?? null),
    formulas: undefined,
    maskedRows: col.maskedRows
      ? col.maskedRows.map((oldR) => remap.get(oldR)).filter((r): r is number => r !== undefined)
      : undefined,
  }));
  return { ...sheet, rowCount: keep.length, columns: nextColumns };
}

export function moveWorksheetColumn(sheet: Worksheet, colId: string, delta: -1 | 1): Worksheet {
  const idx = sheet.columns.findIndex((c) => c.id === colId);
  const nextIdx = idx + delta;
  if (idx < 0 || nextIdx < 0 || nextIdx >= sheet.columns.length) return sheet;
  const cols = [...sheet.columns];
  const [item] = cols.splice(idx, 1);
  cols.splice(nextIdx, 0, item);
  return { ...sheet, columns: cols };
}

export function deleteWorksheetColumn(sheet: Worksheet, colId: string): Worksheet {
  if (sheet.columns.length <= 1) return sheet;
  return { ...sheet, columns: sheet.columns.filter((c) => c.id !== colId) };
}

export function renameWorksheetColumn(sheet: Worksheet, colId: string, nextName: string): Worksheet {
  const clean = nextName.trim();
  if (!clean) return sheet;
  return {
    ...sheet,
    columns: sheet.columns.map((c) => (c.id === colId ? { ...c, name: clean } : c)),
  };
}

/** Identify potential statistical outliers via Tukey 1.5*IQR fences and |Z| > 3. */
export function computeOutlierIndices(values: CellValue[], maskedRows?: number[]): Set<number> {
  const maskSet = new Set(maskedRows ?? []);
  const pairs: { idx: number; val: number }[] = [];
  for (let i = 0; i < values.length; i += 1) {
    if (maskSet.has(i)) continue;
    const n = coerceNumeric(values[i]);
    if (n !== null) pairs.push({ idx: i, val: n });
  }
  const outliers = new Set<number>();
  if (pairs.length < 4) return outliers;
  const sorted = [...pairs].sort((a, b) => a.val - b.val);
  const q1 = sorted[Math.floor((sorted.length - 1) * 0.25)].val;
  const q3 = sorted[Math.floor((sorted.length - 1) * 0.75)].val;
  const iqr = q3 - q1;
  const mean = pairs.reduce((s, p) => s + p.val, 0) / pairs.length;
  const std = Math.sqrt(pairs.reduce((s, p) => s + (p.val - mean) ** 2, 0) / (pairs.length - 1));

  for (const p of pairs) {
    const iqrFlag = iqr > 0 && (p.val < q1 - 1.5 * iqr || p.val > q3 + 1.5 * iqr);
    const zFlag = std > 0 && Math.abs(p.val - mean) / std > 3;
    if (iqrFlag || zFlag) outliers.add(p.idx);
  }
  return outliers;
}
