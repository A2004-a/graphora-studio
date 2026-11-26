import { describe, expect, it } from 'vitest';
import { computeQuickSummary, fillSeriesValues, getFilteredRowIndices, sortWorksheetRows } from './data/dataEngine';
import { computeAxisDomain, formatTickValue, mapValueToPixel } from './graph/axisMath';
import { downsampleLTTB } from './graph/lttb';
import {
  createDefaultAxis,
  createEmptyProject,
  deserializeProject,
  serializeProject,
} from './project/projectManager';
import { buildSampleProject } from './project/sampleProjects';

describe('Graphora Core Systems', () => {
  it('serializes and deserializes .graphora project with checksum verification', () => {
    const project = buildSampleProject('gaussian_laser_beam');
    const json = serializeProject(project);
    const { project: loaded, checksumValid, warnings } = deserializeProject(json);
    expect(checksumValid).toBe(true);
    expect(warnings).toHaveLength(0);
    expect(loaded.name).toBe(project.name);
    expect(loaded.workbooks[0].sheets[0].columns[0].values.length).toBe(45);

    // Tamper check
    const tampered = json.replace('HeNe Laser', 'Tampered Laser');
    const bad = deserializeProject(tampered);
    expect(bad.checksumValid).toBe(false);
    expect(bad.warnings.length).toBeGreaterThan(0);
  });

  it('computes accurate quick stats, sorting, filtering, and series filling', () => {
    const summary = computeQuickSummary([10, 20, 30, 40, null], [3]);
    expect(summary).not.toBeNull();
    expect(summary!.count).toBe(3);
    expect(summary!.mean).toBe(20);
    expect(summary!.stdDev).toBe(10);

    const proj = createEmptyProject();
    const sheet = proj.workbooks[0].sheets[0];
    sheet.rowCount = 3;
    sheet.columns[0].values = [3, 1, 2];
    sheet.columns[1].values = ['C', 'A', 'B'];
    const sorted = sortWorksheetRows(sheet, { columnId: sheet.columns[0].id, direction: 'asc' });
    expect(sorted.columns[0].values).toEqual([1, 2, 3]);
    expect(sorted.columns[1].values).toEqual(['A', 'B', 'C']);

    const filtered = getFilteredRowIndices(sorted, [
      { columnId: sorted.columns[0].id, operator: 'gt', value: '1.5' },
    ]);
    expect(filtered).toEqual([1, 2]);
    expect(fillSeriesValues(0, 0.25, 4)).toEqual([0, 0.25, 0.5, 0.75]);
  });

  it('validates logarithmic axes and maps coordinates cleanly', () => {
    const ax = createDefaultAxis('left', 'Intensity', 'counts');
    ax.scale = 'log';
    const domain = computeAxisDomain(ax, [-5, 0, 1, 10, 1000]);
    expect(domain.warnings.length).toBe(1);
    expect(domain.min).toBe(1);
    expect(domain.max).toBe(1000);
    expect(mapValueToPixel(10, 1, 1000, 0, 300, 'log', false)).toBeCloseTo(100, 5);
    expect(formatTickValue(10000, 'auto', 2, 'log')).toBe('1.00e+4');
  });

  it('downsamples large waveforms via LTTB preserving endpoints and extrema', () => {
    const pts = Array.from({ length: 10000 }, (_, i) => ({
      x: i,
      y: i === 4200 ? 999 : Math.sin(i * 0.01),
      origIndex: i,
    }));
    const reduced = downsampleLTTB(pts, 400);
    expect(reduced.length).toBe(400);
    expect(reduced[0].x).toBe(0);
    expect(reduced[reduced.length - 1].x).toBe(9999);
    expect(reduced.some((p) => p.y === 999)).toBe(true);
  });
});
