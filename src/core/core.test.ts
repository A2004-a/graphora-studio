import { describe, expect, it } from 'vitest';
import {
  applySafeDomainTransform,
  binNumericColumn,
  coerceNumeric,
  computeOutlierIndices,
  computeQuickSummary,
  fillSeriesValues,
  findAndReplaceInSheet,
  getFilteredRowIndices,
  imputeMissingValues,
  removeDuplicateRows,
  resolveDefaultXYColumns,
  sortWorksheetRows,
} from './data/dataEngine';
import { resolveCurveSeriesData } from './graph/seriesResolver';
import { applyColumnFormula, recalculateWorksheet } from './formula/formulaEngine';
import { coerceAxisValue, computeAxisDomain, formatTickValue, mapValueToPixel } from './graph/axisMath';
import {
  computeParetoData,
  computePPPlotData,
  computeRoseBins,
  computeStreamlineSegments,
} from './graph/advancedPlots';
import { downsampleLTTB } from './graph/lttb';
import {
  createDefaultAxis,
  createEmptyProject,
  createGraphTemplate,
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

  it('evaluates POWER and CEILING formula functions and column formulas accurately', () => {
    const proj = createEmptyProject();
    const sheet = proj.workbooks[0].sheets[0];
    sheet.rowCount = 3;
    sheet.columns[0].values = [2, 3, 4];
    sheet.columns[1].values = [1.2, 2.8, 3.1];
    sheet.columns[1].formulas = { 0: '=POWER(A1, 3) + CEILING(B1)' };
    // Preserve input at row 0 first? No, put formula in a new 3rd column:
    sheet.columns[1].formulas = {};
    sheet.columns.push({
      id: 'col-c',
      name: 'C',
      description: '',
      units: '',
      role: 'Y',
      dataType: 'float',
      width: 120,
      values: [null, null, null],
      formulas: { 0: '=POWER(A1, 2) + CEILING(B1)' },
    });
    const evaled = recalculateWorksheet(sheet);
    // Row 0: 2^2 + ceil(1.2) = 4 + 2 = 6
    expect(evaled.columns[2].values[0]).toBe(6);

    const colApplied = applyColumnFormula(sheet, 2, '=POWER(A, 2) + CEILING(B)');
    expect(colApplied.columns[2].values).toEqual([6, 12, 20]);
  });

  it('supports extended scientific graph types across serialization roundtrips', () => {
    const proj = createEmptyProject('Extended Charts');
    const types = ['ecdf', 'density', 'qq_plot', 'stacked_bar', 'grouped_bar', 'stacked_area', 'waterfall', 'vector', 'scatter3d', 'line3d', 'spectrogram'] as const;
    types.forEach((ct) => {
      const g = createGraphTemplate(`G-${ct}`, `Title ${ct}`, ct, 'X', '', 'Y', '');
      g.curves.push({
        id: `c-${ct}`,
        name: ct,
        layerId: g.layers[0].id,
        yAxisId: g.axes[1].id,
        chartType: ct,
        workbookId: proj.workbooks[0].id,
        sheetId: proj.workbooks[0].sheets[0].id,
        xColId: proj.workbooks[0].sheets[0].columns[0].id,
        yColId: proj.workbooks[0].sheets[0].columns[1].id,
        color: '#1d4ed8',
        lineWidth: 2,
        lineOpacity: 1,
        linePattern: 'solid',
        symbol: 'circle',
        symbolSize: 4,
        symbolFill: '#1d4ed8',
        symbolBorder: '#fff',
        symbolOpacity: 1,
        visible: true,
        order: 0,
        errorBar: { mode: 'none', capSize: 4, lineWidth: 1 },
      });
      proj.graphs.push(g);
    });
    const round = deserializeProject(serializeProject(proj));
    expect(round.checksumValid).toBe(true);
    expect(round.project.graphs.map((g) => g.chartType)).toEqual([...types]);
  });

  it('cleans data (Find/Replace, Duplicates, Imputation, Domain Transforms, Binning, Outliers)', () => {
    const proj = createEmptyProject('Cleaning Test');
    const sh = proj.workbooks[0].sheets[0];
    sh.rowCount = 5;
    sh.columns[0].values = [1, 2, 2, 4, 5];
    sh.columns[1].values = [10, null, 20, -4, 500];

    const replaced = findAndReplaceInSheet(sh, '-4', '40', { exactCell: true });
    expect(replaced.count).toBe(1);
    expect(replaced.sheet.columns[1].values[3]).toBe(40);

    const imp = imputeMissingValues(replaced.sheet, [sh.columns[1].id], 'linear');
    expect(imp.filledCount).toBe(1);
    expect(imp.sheet.columns[1].values[1]).toBe(15);

    const dedup = removeDuplicateRows(imp.sheet, [sh.columns[0].id]);
    expect(dedup.removedCount).toBe(1);
    expect(dedup.sheet.rowCount).toBe(4);

    // Safe domain transform rejects negative values in sqrt/log10 explicitly
    const safeTx = applySafeDomainTransform(sh, sh.columns[1].id, 'log10');
    expect(safeTx.invalidCount).toBe(1);
    expect(safeTx.warning).toContain('skipped');

    const binned = binNumericColumn(replaced.sheet, sh.columns[0].id, 3, 'equal_width');
    expect(binned.columns.at(-1)?.role).toBe('Category');

    const outliers = computeOutlierIndices([10, 11, 10.5, 9.8, 10.2, 11.1, 250]);
    expect(outliers.has(6)).toBe(true);
  });

  it('formats SI engineering ticks, parses date/time axes, and computes advanced plots', () => {
    expect(formatTickValue(1500, 'engineering', 2, 'linear')).toBe('1.5k');
    expect(formatTickValue(0.0025, 'engineering', 2, 'linear')).toBe('2.5m');
    expect(formatTickValue(12500, 'thousands', 0, 'linear', { prefix: '$', suffix: 'M', thousandsSep: true })).toBe('$12,500M');
    expect(coerceAxisValue('01:30:00', 'time')).toBe(5400);
    expect(Number.isFinite(coerceAxisValue('2026-11-26', 'date'))).toBe(true);

    const pareto = computeParetoData(['C', 'A', 'B'], [10, 60, 30]);
    expect(pareto.map((p) => p.label)).toEqual(['A', 'B', 'C']);
    expect(pareto.at(-1)?.cumPercent).toBeCloseTo(100, 6);

    const pp = computePPPlotData([1, 2, 3, 4, 5]);
    expect(pp.length).toBe(5);
    expect(pp[2].emp).toBeCloseTo(0.5, 4);

    const rose = computeRoseBins([0, 90, 180], [2, 4, 1], 8);
    expect(rose.some((b) => b.radius === 4)).toBe(true);

    const paths = computeStreamlineSegments(
      [0, 1, 0, 1],
      [0, 0, 1, 1],
      [1, 1, 1, 1],
      [0.2, 0.2, 0.2, 0.2],
      6,
    );
    expect(paths.length).toBeGreaterThan(5);
  });

  it('ignores blank or non-finite workbook rows without plotting (0, 0) and respects swapped XY roles', () => {
    expect(coerceNumeric(null)).toBeNull();
    expect(coerceNumeric('')).toBeNull();
    expect(coerceNumeric('   ')).toBeNull();
    expect(coerceNumeric(false)).toBeNull();
    expect(coerceNumeric('0')).toBe(0);
    expect(coerceNumeric(4)).toBe(4);

    const proj = createEmptyProject();
    const sh = proj.workbooks[0].sheets[0];
    // Simulate user swapping A to Y and B to X and entering 4 pairs in a 25-row workbook
    sh.columns[0].role = 'Y';
    sh.columns[0].values = [1, 2, 3, 5, ...Array(21).fill(null)];
    sh.columns[1].role = 'X';
    sh.columns[1].values = [2, 4, 4, 6, ...Array(21).fill(null)];

    const { xCol, yCols } = resolveDefaultXYColumns(sh.columns, [sh.columns[0].id]);
    expect(xCol?.id).toBe(sh.columns[1].id);
    expect(yCols.map((c) => c.id)).toEqual([sh.columns[0].id]);

    const graph = createGraphTemplate('Test', 'Test', 'line_symbol', 'X', '', 'Y', '');
    graph.curves.push({
      id: 'c-sparse',
      name: 'Sparse',
      layerId: graph.layers[0].id,
      chartType: 'line_symbol',
      workbookId: proj.workbooks[0].id,
      sheetId: sh.id,
      xColId: sh.columns[0].id,
      yColId: sh.columns[1].id,
      color: '#1d4ed8',
      lineWidth: 2,
      lineOpacity: 1,
      linePattern: 'solid',
      symbol: 'circle',
      symbolSize: 4,
      symbolFill: '#1d4ed8',
      symbolBorder: '#fff',
      symbolOpacity: 1,
      visible: true,
      order: 0,
      errorBar: { mode: 'none', capSize: 4, lineWidth: 1.2 },
    });

    const resolved = resolveCurveSeriesData(graph.curves[0], proj, 'linear', 'line_symbol');
    expect(resolved.xs).toEqual([1, 2, 3, 5]);
    expect(resolved.ys).toEqual([2, 4, 4, 6]);
    expect(resolved.rowIndices).toEqual([0, 1, 2, 3]);
  });
});
