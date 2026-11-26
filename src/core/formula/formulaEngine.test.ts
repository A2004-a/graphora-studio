import { describe, expect, it } from 'vitest';
import type { Worksheet } from '../../types/project';
import {
  applyColumnFormula,
  colIndexToLetter,
  colLetterToIndex,
  recalculateWorksheet,
} from './formulaEngine';

function makeSheet(): Worksheet {
  return {
    id: 'ws-1',
    name: 'Data',
    rowCount: 4,
    defaultRowHeight: 26,
    columns: [
      {
        id: 'c1',
        name: 'X',
        description: '',
        units: 's',
        role: 'X',
        dataType: 'float',
        width: 100,
        values: [1, 2, 3, 4],
      },
      {
        id: 'c2',
        name: 'Y',
        description: '',
        units: 'V',
        role: 'Y',
        dataType: 'float',
        width: 100,
        values: [10, 20, 30, 40],
      },
      {
        id: 'c3',
        name: 'Calc',
        description: '',
        units: 'V',
        role: 'Y',
        dataType: 'float',
        width: 110,
        values: [null, null, null, null],
        formulas: {
          0: '=A1*2 + B1',
          1: '=SUM(B1:B4)',
          2: '=IF(A3 > 2, SQRT(16), 0)',
          3: '=1/0',
        },
      },
    ],
  };
}

describe('formulaEngine', () => {
  it('converts column letters round-trip', () => {
    expect(colIndexToLetter(0)).toBe('A');
    expect(colIndexToLetter(26)).toBe('AA');
    expect(colLetterToIndex('AA')).toBe(26);
  });

  it('evaluates arithmetic, ranges, conditionals, and errors', () => {
    const out = recalculateWorksheet(makeSheet());
    expect(out.columns[2].values[0]).toBe(12);
    expect(out.columns[2].values[1]).toBe(100);
    expect(out.columns[2].values[2]).toBe(4);
    expect(out.columns[2].values[3]).toBe('#DIV/0!');
  });

  it('detects circular formula dependencies without infinite recursion', () => {
    const sh = makeSheet();
    sh.columns[2].formulas = { 0: '=C2 + 1', 1: '=C1 + 1' };
    const out = recalculateWorksheet(sh);
    expect(out.columns[2].values[0]).toBe('#CYCLE!');
  });

  it('applies column-wide expressions safely', () => {
    const out = applyColumnFormula(makeSheet(), 2, '=A^2 + B');
    expect(out.columns[2].values).toEqual([11, 24, 39, 56]);
  });
});
