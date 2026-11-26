import { describe, expect, it } from 'vitest';
import {
  alignBoxes,
  computeSnapPosition,
  convertLength,
  distributeBoxes,
  parseRichSciText,
  reorderZOrder,
  type BoxBounds,
} from './editorEngine';
import { formatTickValue } from './axisMath';
import { computeContrastRatio, SCIENTIFIC_PALETTES } from './stylePresets';

describe('Graph & Figure Editor Precision Engine', () => {
  it('converts physical length units accurately at custom DPI', () => {
    expect(convertLength(1, 'in', 'mm', 300)).toBeCloseTo(25.4, 6);
    expect(convertLength(2.54, 'cm', 'in', 300)).toBeCloseTo(1, 6);
    expect(convertLength(3.5, 'in', 'px', 300)).toBeCloseTo(1050, 6);
    expect(convertLength(600, 'px', 'in', 300)).toBeCloseTo(2, 6);
  });

  it('parses TeX Greek macros, superscripts, and subscripts deterministically', () => {
    const runs = parseRichSciText('\\alpha_{max} x^2 + \\Delta\\lambda');
    expect(runs.map((r) => `${r.script}:${r.text}`)).toEqual([
      'normal:α',
      'sub:max',
      'normal: x',
      'super:2',
      'normal: + Δλ',
    ]);
  });

  it('aligns, distributes, and enforces z-order while respecting locked items', () => {
    const boxes: BoxBounds[] = [
      { id: 'a', x: 20, y: 10, width: 100, height: 50, zIndex: 1 },
      { id: 'b', x: 180, y: 60, width: 140, height: 80, zIndex: 2 },
      { id: 'c', x: 400, y: 30, width: 80, height: 40, zIndex: 3, locked: true },
    ];

    const alignedLeft = alignBoxes(boxes, ['a', 'b', 'c'], 'left');
    expect(alignedLeft.find((x) => x.id === 'a')?.x).toBe(20);
    expect(alignedLeft.find((x) => x.id === 'b')?.x).toBe(20);
    expect(alignedLeft.find((x) => x.id === 'c')?.x).toBe(400); // Locked stays put

    const eqW = distributeBoxes(boxes, ['a', 'b'], 'equalW');
    expect(eqW.find((x) => x.id === 'b')?.width).toBe(100);

    const unlockedBoxes: BoxBounds[] = [
      { id: 'p1', x: 0, y: 0, width: 50, height: 40, zIndex: 1 },
      { id: 'p2', x: 120, y: 0, width: 50, height: 40, zIndex: 2 },
      { id: 'p3', x: 350, y: 0, width: 50, height: 40, zIndex: 3 },
    ];
    const dist = distributeBoxes(unlockedBoxes, ['p1', 'p2', 'p3'], 'horizontal');
    expect(dist.find((x) => x.id === 'p2')?.x).toBe(175);

    const zFront = reorderZOrder(unlockedBoxes, ['p1'], 'front');
    expect(zFront.find((x) => x.id === 'p1')?.zIndex).toBe(3);
    expect(zFront.find((x) => x.id === 'p2')?.zIndex).toBe(1);
  });

  it('snaps objects cleanly to guides, neighbor edges, and grid', () => {
    const resGuide = computeSnapPosition(
      { x: 97, y: 42, width: 100, height: 60 },
      [{ x: 300, y: 200, width: 100, height: 50 }],
      [{ orientation: 'v', position: 100 }],
      20,
      { snapGrid: true, snapGuides: true, snapObjects: true },
    );
    expect(resGuide.x).toBe(100);
    expect(resGuide.activeLines.some((l) => l.kind === 'guide' && l.pos === 100)).toBe(true);

    const resObj = computeSnapPosition(
      { x: 296, y: 202, width: 80, height: 50 },
      [{ x: 300, y: 200, width: 100, height: 50 }],
      [],
      20,
      { snapGrid: false, snapGuides: false, snapObjects: true },
    );
    expect(resObj.x).toBe(300);
    expect(resObj.y).toBe(200);
  });

  it('formats ticks with prefix, suffix, and thousands separators & validates WCAG contrast', () => {
    expect(
      formatTickValue(12500, 'thousands', 0, 'linear', { prefix: '$', suffix: 'M', thousandsSep: true }),
    ).toBe('$12,500M');
    expect(computeContrastRatio('#000000', '#ffffff')).toEqual({ ratio: 21, rating: 'AAA' });
    expect(computeContrastRatio('#94a3b8', '#ffffff').rating).toBe('Low');
    expect(SCIENTIFIC_PALETTES[0].colors.length).toBeGreaterThanOrEqual(5);
  });
});
