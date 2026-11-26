import type { CellValue, Worksheet } from '../../types/project';

export type FormulaResult = number | string | boolean;

/** Convert 0-based column index to Excel-style column letters (0 -> A, 25 -> Z, 26 -> AA). */
export function colIndexToLetter(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** Convert Excel-style column letters to 0-based index (A -> 0, AA -> 26). */
export function colLetterToIndex(letters: string): number {
  let idx = 0;
  const up = letters.toUpperCase();
  for (let i = 0; i < up.length; i += 1) {
    idx = idx * 26 + (up.charCodeAt(i) - 64);
  }
  return idx - 1;
}

interface Token {
  type: 'number' | 'string' | 'ident' | 'cell' | 'op' | 'lparen' | 'rparen' | 'comma' | 'colon';
  value: string;
}

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      let str = '';
      while (j < expr.length && expr[j] !== quote) {
        str += expr[j];
        j += 1;
      }
      if (j >= expr.length) {
        throw new Error('Unterminated string literal');
      }
      tokens.push({ type: 'string', value: str });
      i = j + 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < expr.length && /[0-9.]/.test(expr[j])) j += 1;
      if (j < expr.length && (expr[j] === 'e' || expr[j] === 'E')) {
        j += 1;
        if (j < expr.length && (expr[j] === '+' || expr[j] === '-')) j += 1;
        while (j < expr.length && /[0-9]/.test(expr[j])) j += 1;
      }
      tokens.push({ type: 'number', value: expr.slice(i, j) });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < expr.length && /[A-Za-z0-9_]/.test(expr[j])) j += 1;
      const word = expr.slice(i, j);
      if (/^[A-Za-z]{1,3}[1-9][0-9]*$/.test(word) && expr[j] !== '(') {
        tokens.push({ type: 'cell', value: word.toUpperCase() });
      } else {
        tokens.push({ type: 'ident', value: word.toUpperCase() });
      }
      i = j;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: ch });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ch });
      i += 1;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', value: ch });
      i += 1;
      continue;
    }
    if (ch === ':') {
      tokens.push({ type: 'colon', value: ch });
      i += 1;
      continue;
    }
    const two = expr.slice(i, i + 2);
    if (two === '<=' || two === '>=' || two === '<>' || two === '!=') {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }
    if ('+-*/^=<>'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    throw new Error(`Unexpected character '${ch}'`);
  }
  return tokens;
}

function parseCellRef(ref: string): { col: number; row: number } {
  const m = /^([A-Z]{1,3})([1-9][0-9]*)$/.exec(ref);
  if (!m) throw new Error(`Invalid cell reference '${ref}'`);
  return { col: colLetterToIndex(m[1]), row: Number(m[2]) - 1 };
}

function toNumber(v: unknown): number {
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error('#VALUE!');
    return v;
  }
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string') {
    const trimmed = v.trim();
    if (!trimmed) return 0;
    if (trimmed.startsWith('#')) throw new Error(trimmed);
    const n = Number(trimmed);
    if (!Number.isFinite(n)) throw new Error('#VALUE!');
    return n;
  }
  return 0;
}

function flattenNumbers(args: unknown[]): number[] {
  const out: number[] = [];
  for (const arg of args) {
    if (Array.isArray(arg)) {
      for (const item of arg) {
        if (item !== null && item !== undefined && item !== '') {
          if (typeof item === 'string' && item.startsWith('#')) throw new Error(item);
          const n = Number(item);
          if (Number.isFinite(n)) out.push(n);
        }
      }
    } else if (arg !== null && arg !== undefined && arg !== '') {
      if (typeof arg === 'string' && arg.startsWith('#')) throw new Error(arg);
      const n = Number(arg);
      if (Number.isFinite(n)) out.push(n);
    }
  }
  return out;
}

const FUNCTIONS: Record<string, (args: unknown[], currentRow: number, sheet: Worksheet) => unknown> = {
  ABS: ([x]) => Math.abs(toNumber(x)),
  SQRT: ([x]) => {
    const n = toNumber(x);
    if (n < 0) throw new Error('#NUM!');
    return Math.sqrt(n);
  },
  POW: ([a, b]) => Math.pow(toNumber(a), toNumber(b)),
  POWER: ([a, b]) => Math.pow(toNumber(a), toNumber(b)),
  EXP: ([x]) => Math.exp(toNumber(x)),
  LN: ([x]) => {
    const n = toNumber(x);
    if (n <= 0) throw new Error('#NUM!');
    return Math.log(n);
  },
  LOG10: ([x]) => {
    const n = toNumber(x);
    if (n <= 0) throw new Error('#NUM!');
    return Math.log10(n);
  },
  LOG: ([x, base]) => {
    const n = toNumber(x);
    if (n <= 0) throw new Error('#NUM!');
    if (base === undefined) return Math.log10(n);
    const b = toNumber(base);
    if (b <= 0 || b === 1) throw new Error('#NUM!');
    return Math.log(n) / Math.log(b);
  },
  SIN: ([x]) => Math.sin(toNumber(x)),
  COS: ([x]) => Math.cos(toNumber(x)),
  TAN: ([x]) => Math.tan(toNumber(x)),
  ASIN: ([x]) => Math.asin(toNumber(x)),
  ACOS: ([x]) => Math.acos(toNumber(x)),
  ATAN: ([x]) => Math.atan(toNumber(x)),
  ATAN2: ([y, x]) => Math.atan2(toNumber(y), toNumber(x)),
  SINH: ([x]) => Math.sinh(toNumber(x)),
  COSH: ([x]) => Math.cosh(toNumber(x)),
  TANH: ([x]) => Math.tanh(toNumber(x)),
  ROUND: ([x, digits]) => {
    const d = digits === undefined ? 0 : Math.trunc(toNumber(digits));
    const f = Math.pow(10, d);
    return Math.round(toNumber(x) * f) / f;
  },
  FLOOR: ([x]) => Math.floor(toNumber(x)),
  CEIL: ([x]) => Math.ceil(toNumber(x)),
  CEILING: ([x]) => Math.ceil(toNumber(x)),
  PI: () => Math.PI,
  E: () => Math.E,
  ROW: (_args, currentRow) => currentRow + 1,
  IF: ([cond, tVal, fVal]) => (cond ? tVal : fVal),
  AND: (args) => args.every(Boolean),
  OR: (args) => args.some(Boolean),
  NOT: ([x]) => !x,
  SUM: (args) => flattenNumbers(args).reduce((a, b) => a + b, 0),
  COUNT: (args) => flattenNumbers(args).length,
  MIN: (args) => {
    const nums = flattenNumbers(args);
    if (!nums.length) throw new Error('#VALUE!');
    return Math.min(...nums);
  },
  MAX: (args) => {
    const nums = flattenNumbers(args);
    if (!nums.length) throw new Error('#VALUE!');
    return Math.max(...nums);
  },
  AVG: (args) => {
    const nums = flattenNumbers(args);
    if (!nums.length) throw new Error('#DIV/0!');
    return nums.reduce((a, b) => a + b, 0) / nums.length;
  },
  AVERAGE: (args, r, s) => FUNCTIONS.AVG(args, r, s),
  MEAN: (args, r, s) => FUNCTIONS.AVG(args, r, s),
  MEDIAN: (args) => {
    const nums = flattenNumbers(args).sort((a, b) => a - b);
    if (!nums.length) throw new Error('#VALUE!');
    const mid = Math.floor(nums.length / 2);
    return nums.length % 2 === 0 ? (nums[mid - 1] + nums[mid]) / 2 : nums[mid];
  },
  VAR: (args) => {
    const nums = flattenNumbers(args);
    if (nums.length < 2) throw new Error('#DIV/0!');
    const mean = nums.reduce((a, b) => a + b, 0) / nums.length;
    return nums.reduce((acc, x) => acc + (x - mean) ** 2, 0) / (nums.length - 1);
  },
  STDEV: (args, r, s) => Math.sqrt(toNumber(FUNCTIONS.VAR(args, r, s))),
  STD: (args, r, s) => FUNCTIONS.STDEV(args, r, s),
  SEM: (args, r, s) => {
    const nums = flattenNumbers(args);
    if (nums.length < 2) throw new Error('#DIV/0!');
    return toNumber(FUNCTIONS.STDEV(args, r, s)) / Math.sqrt(nums.length);
  },
  COL: ([colArg], currentRow, sheet) => {
    const nameOrLetter = String(colArg ?? '').trim();
    const byName = sheet.columns.find((c) => c.name.toLowerCase() === nameOrLetter.toLowerCase());
    if (byName) return byName.values[currentRow] ?? 0;
    if (/^[A-Za-z]{1,3}$/.test(nameOrLetter)) {
      const idx = colLetterToIndex(nameOrLetter);
      const col = sheet.columns[idx];
      if (!col) throw new Error('#REF!');
      return col.values[currentRow] ?? 0;
    }
    throw new Error('#REF!');
  },
};

export function extractCellDependencies(formula: string): { col: number; row: number }[] {
  if (!formula.startsWith('=')) return [];
  try {
    const tokens = tokenize(formula.slice(1));
    const deps: { col: number; row: number }[] = [];
    for (let i = 0; i < tokens.length; i += 1) {
      const t = tokens[i];
      if (t.type === 'cell') {
        if (tokens[i + 1]?.type === 'colon' && tokens[i + 2]?.type === 'cell') {
          const a = parseCellRef(t.value);
          const b = parseCellRef(tokens[i + 2].value);
          for (let c = Math.min(a.col, b.col); c <= Math.max(a.col, b.col); c += 1) {
            for (let r = Math.min(a.row, b.row); r <= Math.max(a.row, b.row); r += 1) {
              deps.push({ col: c, row: r });
            }
          }
          i += 2;
        } else {
          deps.push(parseCellRef(t.value));
        }
      }
    }
    return deps;
  } catch {
    return [];
  }
}

export function evaluateFormulaCell(
  sheet: Worksheet,
  colIndex: number,
  rowIndex: number,
  visiting: Set<string> = new Set(),
  cache: Map<string, CellValue> = new Map(),
): CellValue {
  const key = `${colIndex}:${rowIndex}`;
  if (cache.has(key)) return cache.get(key) ?? null;

  const col = sheet.columns[colIndex];
  if (!col) return '#REF!';
  const formula = col.formulas?.[rowIndex];
  if (!formula || !formula.startsWith('=')) {
    return col.values[rowIndex] ?? null;
  }
  if (visiting.has(key)) {
    return '#CYCLE!';
  }
  visiting.add(key);

  let pos = 0;
  let tokens: Token[] = [];

  const getCell = (c: number, r: number): CellValue => {
    if (c < 0 || c >= sheet.columns.length || r < 0 || r >= sheet.rowCount) {
      throw new Error('#REF!');
    }
    const val = evaluateFormulaCell(sheet, c, r, visiting, cache);
    if (typeof val === 'string' && val.startsWith('#')) throw new Error(val);
    return val;
  };

  function parseComparison(): unknown {
    let left = parseAddSub();
    while (pos < tokens.length && tokens[pos].type === 'op' && ['=', '<>', '!=', '<', '<=', '>', '>='].includes(tokens[pos].value)) {
      const op = tokens[pos++].value;
      const right = parseAddSub();
      if (op === '=') left = left === right;
      else if (op === '<>' || op === '!=') left = left !== right;
      else if (op === '<') left = toNumber(left) < toNumber(right);
      else if (op === '<=') left = toNumber(left) <= toNumber(right);
      else if (op === '>') left = toNumber(left) > toNumber(right);
      else if (op === '>=') left = toNumber(left) >= toNumber(right);
    }
    return left;
  }

  function parseAddSub(): unknown {
    let left = parseMulDiv();
    while (pos < tokens.length && tokens[pos].type === 'op' && (tokens[pos].value === '+' || tokens[pos].value === '-')) {
      const op = tokens[pos++].value;
      const right = parseMulDiv();
      left = op === '+' ? toNumber(left) + toNumber(right) : toNumber(left) - toNumber(right);
    }
    return left;
  }

  function parseMulDiv(): unknown {
    let left = parsePower();
    while (pos < tokens.length && tokens[pos].type === 'op' && (tokens[pos].value === '*' || tokens[pos].value === '/')) {
      const op = tokens[pos++].value;
      const right = parsePower();
      if (op === '*') {
        left = toNumber(left) * toNumber(right);
      } else {
        const denom = toNumber(right);
        if (denom === 0) throw new Error('#DIV/0!');
        left = toNumber(left) / denom;
      }
    }
    return left;
  }

  function parsePower(): unknown {
    const left = parseUnary();
    if (pos < tokens.length && tokens[pos].type === 'op' && tokens[pos].value === '^') {
      pos += 1;
      const right = parsePower();
      return Math.pow(toNumber(left), toNumber(right));
    }
    return left;
  }

  function parseUnary(): unknown {
    if (pos < tokens.length && tokens[pos].type === 'op' && (tokens[pos].value === '-' || tokens[pos].value === '+')) {
      const op = tokens[pos++].value;
      const v = toNumber(parseUnary());
      return op === '-' ? -v : v;
    }
    return parsePrimary();
  }

  function parsePrimary(): unknown {
    if (pos >= tokens.length) throw new Error('#SYNTAX!');
    const tok = tokens[pos];
    if (tok.type === 'number') {
      pos += 1;
      return Number(tok.value);
    }
    if (tok.type === 'string') {
      pos += 1;
      return tok.value;
    }
    if (tok.type === 'cell') {
      pos += 1;
      const start = parseCellRef(tok.value);
      if (pos < tokens.length && tokens[pos].type === 'colon' && tokens[pos + 1]?.type === 'cell') {
        pos += 1;
        const end = parseCellRef(tokens[pos++].value);
        const rangeVals: CellValue[] = [];
        for (let c = Math.min(start.col, end.col); c <= Math.max(start.col, end.col); c += 1) {
          for (let r = Math.min(start.row, end.row); r <= Math.max(start.row, end.row); r += 1) {
            rangeVals.push(getCell(c, r));
          }
        }
        return rangeVals;
      }
      return getCell(start.col, start.row);
    }
    if (tok.type === 'ident') {
      const name = tok.value;
      pos += 1;
      if (pos < tokens.length && tokens[pos].type === 'lparen') {
        pos += 1;
        const args: unknown[] = [];
        if (pos < tokens.length && tokens[pos].type !== 'rparen') {
          while (true) {
            args.push(parseComparison());
            if (pos < tokens.length && tokens[pos].type === 'comma') {
              pos += 1;
              continue;
            }
            break;
          }
        }
        if (pos >= tokens.length || tokens[pos].type !== 'rparen') {
          throw new Error('#SYNTAX!');
        }
        pos += 1;
        const fn = FUNCTIONS[name];
        if (!fn) throw new Error(`#NAME?`);
        return fn(args, rowIndex, sheet);
      }
      if (name === 'TRUE') return true;
      if (name === 'FALSE') return false;
      if (name === 'PI') return Math.PI;
      if (name === 'E') return Math.E;
      // Allow referencing another column at current row by column name
      const byCol = sheet.columns.find((c) => c.name.toUpperCase() === name);
      if (byCol) return byCol.values[rowIndex] ?? 0;
      throw new Error('#NAME?');
    }
    if (tok.type === 'lparen') {
      pos += 1;
      const inner = parseComparison();
      if (pos >= tokens.length || tokens[pos].type !== 'rparen') throw new Error('#SYNTAX!');
      pos += 1;
      return inner;
    }
    throw new Error('#SYNTAX!');
  }

  let result: CellValue;
  try {
    tokens = tokenize(formula.slice(1));
    const evaluated = parseComparison();
    if (pos !== tokens.length) throw new Error('#SYNTAX!');
    if (Array.isArray(evaluated)) {
      result = '#VALUE!';
    } else if (typeof evaluated === 'number') {
      result = Number.isFinite(evaluated) ? evaluated : '#NUM!';
    } else if (typeof evaluated === 'boolean' || typeof evaluated === 'string') {
      result = evaluated;
    } else {
      result = null;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : '#ERROR!';
    result = msg.startsWith('#') ? msg : `#ERROR!`;
  }

  visiting.delete(key);
  cache.set(key, result);
  return result;
}

/** Recalculate all formula cells across a worksheet without mutating non-formula source cells. */
export function recalculateWorksheet(sheet: Worksheet): Worksheet {
  const cache = new Map<string, CellValue>();
  const nextColumns = sheet.columns.map((col, cIdx) => {
    if (!col.formulas || Object.keys(col.formulas).length === 0) return col;
    const nextValues = [...col.values];
    for (const rowKey of Object.keys(col.formulas)) {
      const rIdx = Number(rowKey);
      nextValues[rIdx] = evaluateFormulaCell(sheet, cIdx, rIdx, new Set(), cache);
    }
    return { ...col, values: nextValues };
  });
  return { ...sheet, columns: nextColumns };
}

/** Apply a column-level formula expression (e.g. `=A * 2 + SIN(B)`) across rows of a target column. */
export function applyColumnFormula(
  sheet: Worksheet,
  targetColIndex: number,
  columnExpr: string,
): Worksheet {
  const rawExpr = columnExpr.startsWith('=') ? columnExpr.slice(1) : columnExpr;
  const targetCol = sheet.columns[targetColIndex];
  if (!targetCol) return sheet;

  const nextFormulas: Record<number, string> = { ...(targetCol.formulas ?? {}) };
  for (let r = 0; r < sheet.rowCount; r += 1) {
    // Rewrite bare column letters like A, B into row-specific cell refs A1, B1
    const rowExpr = rawExpr.replace(/\b([A-Za-z]{1,3})\b(?![(0-9])/g, (match) => {
      const up = match.toUpperCase();
      if (up === 'PI' || up === 'E' || up === 'TRUE' || up === 'FALSE') return match;
      const idx = colLetterToIndex(up);
      if (idx >= 0 && idx < sheet.columns.length) {
        return `${up}${r + 1}`;
      }
      return match;
    });
    nextFormulas[r] = `=${rowExpr}`;
  }

  const updatedSheet: Worksheet = {
    ...sheet,
    columns: sheet.columns.map((c, idx) =>
      idx === targetColIndex ? { ...c, formulas: nextFormulas } : c,
    ),
  };
  return recalculateWorksheet(updatedSheet);
}
