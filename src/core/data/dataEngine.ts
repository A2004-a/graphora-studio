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

export function extractNumericValues(values: CellValue[], maskedRows?: number[]): number[] {
  const maskSet = maskedRows ? new Set(maskedRows) : null;
  const out: number[] = [];
  for (let i = 0; i < values.length; i += 1) {
    if (maskSet?.has(i)) continue;
    const v = values[i];
    if (typeof v === 'number' && Number.isFinite(v)) {
      out.push(v);
    } else if (typeof v === 'string' && v.trim() !== '') {
      const n = Number(v);
      if (Number.isFinite(n)) out.push(n);
    }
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
