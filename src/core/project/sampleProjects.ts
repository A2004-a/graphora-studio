import type { GraphoraProject } from '../../types/project';
import { createEmptyProject, createGraphTemplate } from './projectManager';

export type SampleProjectId =
  | 'gaussian_laser_beam'
  | 'peak_spectroscopy'
  | 'fft_vibration'
  | 'anova_error_bars';

function erfApprox(x: number): number {
  // Abramowitz & Stegun 7.1.26 (error < 1.5e-7) used only to generate synthetic deterministic physical test datasets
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

export function buildSampleProject(sampleId: SampleProjectId): GraphoraProject {
  const now = new Date().toISOString();

  if (sampleId === 'gaussian_laser_beam') {
    const base = createEmptyProject('Sample: Gaussian Laser Beam Knife-Edge');
    const positions = Array.from({ length: 45 }, (_, i) => Number((i * 0.2).toFixed(3)));
    // True beam waist w = 1.25 mm, center x0 = 4.4 mm, P0 = 0.25 mW, Pmax = 12.0 mW
    const powerX = positions.map((x, idx) => {
      const ripple = Math.sin(idx * 1.7) * 0.04;
      return Number((0.25 + 6.0 * (1 + erfApprox((Math.SQRT2 * (x - 4.4)) / 1.25)) + ripple).toFixed(4));
    });
    const wb = base.workbooks[0];
    wb.name = 'Knife-Edge Scan';
    wb.sheets[0].name = 'Beam Profile X';
    wb.sheets[0].rowCount = positions.length;
    wb.sheets[0].columns = [
      {
        id: 'col-ke-pos',
        name: 'Knife Position',
        description: 'Micrometer stage translation along X',
        units: 'mm',
        role: 'X',
        dataType: 'float',
        width: 140,
        values: positions,
      },
      {
        id: 'col-ke-pow',
        name: 'Transmitted Power',
        description: 'Photodiode optical power',
        units: 'mW',
        role: 'Y',
        dataType: 'float',
        width: 150,
        values: powerX,
      },
    ];

    const g = createGraphTemplate(
      'Knife-Edge Transmission',
      'HeNe Laser Knife-Edge Transmission Profile (X)',
      'line_symbol',
      'Knife Position',
      'mm',
      'Transmitted Power',
      'mW',
    );
    g.curves.push({
      id: 'curve-ke-1',
      name: 'Transmitted Power (X)',
      layerId: g.layers[0].id,
      chartType: 'line_symbol',
      workbookId: wb.id,
      sheetId: wb.sheets[0].id,
      xColId: 'col-ke-pos',
      yColId: 'col-ke-pow',
      color: '#1d4ed8',
      lineWidth: 2,
      lineOpacity: 1,
      linePattern: 'solid',
      symbol: 'circle',
      symbolSize: 4.5,
      symbolFill: '#1d4ed8',
      symbolBorder: '#ffffff',
      symbolOpacity: 1,
      visible: true,
      order: 0,
      errorBar: { mode: 'none', capSize: 4, lineWidth: 1.2 },
    });
    base.graphs.push(g);
    base.reports.push({
      id: 'rep-ke-1',
      name: 'Experiment Notes',
      markdown:
        '# Knife-Edge Laser Beam Profiling\n\n- **Source:** 632.8 nm HeNe laser\n- **Workflow:** Open **Analysis -> Knife-Edge Beam Lab** or run **Curve Fit** to extract $w_{1/e^2}$, FWHM, and fit residuals.\n',
      updatedAt: now,
    });
    return base;
  }

  if (sampleId === 'peak_spectroscopy') {
    const base = createEmptyProject('Sample: Multi-Peak Optical Spectrum');
    const wavelengths = Array.from({ length: 161 }, (_, i) => Number((450 + i * 1.0).toFixed(2)));
    const intensity = wavelengths.map((wl, i) => {
      const baseline = 120 + 0.35 * (wl - 450);
      const p1 = 980 * Math.exp(-0.5 * ((wl - 505) / 6.5) ** 2);
      const p2 = 640 * Math.exp(-0.5 * ((wl - 548) / 9.0) ** 2);
      const p3 = 420 * Math.exp(-0.5 * ((wl - 582) / 5.2) ** 2);
      const noise = Math.sin(i * 2.3) * 6.5;
      return Number((baseline + p1 + p2 + p3 + noise).toFixed(2));
    });
    const wb = base.workbooks[0];
    wb.name = 'Fluorescence Spectrum';
    wb.sheets[0].name = 'Emission';
    wb.sheets[0].rowCount = wavelengths.length;
    wb.sheets[0].columns = [
      {
        id: 'col-wl',
        name: 'Wavelength',
        description: 'Spectrometer wavelength',
        units: 'nm',
        role: 'X',
        dataType: 'float',
        width: 120,
        values: wavelengths,
      },
      {
        id: 'col-int',
        name: 'Intensity',
        description: 'Detector counts',
        units: 'counts',
        role: 'Y',
        dataType: 'float',
        width: 130,
        values: intensity,
      },
    ];
    const g = createGraphTemplate(
      'Emission Spectrum',
      'Multi-Peak Fluorescence Emission Spectrum',
      'line',
      'Wavelength',
      'nm',
      'Intensity',
      'counts',
    );
    g.curves.push({
      id: 'curve-spec-1',
      name: 'Sample Emission',
      layerId: g.layers[0].id,
      chartType: 'line',
      workbookId: wb.id,
      sheetId: wb.sheets[0].id,
      xColId: 'col-wl',
      yColId: 'col-int',
      color: '#059669',
      lineWidth: 2,
      lineOpacity: 1,
      linePattern: 'solid',
      symbol: 'none',
      symbolSize: 4,
      symbolFill: '#059669',
      symbolBorder: '#ffffff',
      symbolOpacity: 1,
      visible: true,
      order: 0,
      errorBar: { mode: 'none', capSize: 4, lineWidth: 1.2 },
    });
    base.graphs.push(g);
    return base;
  }

  if (sampleId === 'fft_vibration') {
    const base = createEmptyProject('Sample: FFT Vibration Signal');
    const fs = 500;
    const n = 500;
    const time = Array.from({ length: n }, (_, i) => Number((i / fs).toFixed(4)));
    const accel = time.map((t) =>
      Number(
        (
          1.8 * Math.sin(2 * Math.PI * 35 * t) +
          0.95 * Math.sin(2 * Math.PI * 110 * t) +
          0.2 * Math.cos(2 * Math.PI * 185 * t)
        ).toFixed(5),
      ),
    );
    const wb = base.workbooks[0];
    wb.name = 'Accelerometer Log';
    wb.sheets[0].name = 'Time Series';
    wb.sheets[0].rowCount = n;
    wb.sheets[0].columns = [
      {
        id: 'col-t',
        name: 'Time',
        description: 'Sample timestamp (fs = 500 Hz)',
        units: 's',
        role: 'Time',
        dataType: 'float',
        width: 110,
        values: time,
      },
      {
        id: 'col-acc',
        name: 'Acceleration',
        description: 'Multi-harmonic vibration amplitude',
        units: 'm/s^2',
        role: 'Y',
        dataType: 'float',
        width: 130,
        values: accel,
      },
    ];
    const g = createGraphTemplate(
      'Vibration Waveform',
      'Accelerometer Time-Domain Signal (35 Hz & 110 Hz)',
      'line',
      'Time',
      's',
      'Acceleration',
      'm/s^2',
    );
    g.curves.push({
      id: 'curve-fft-1',
      name: 'Sensor Z-Axis',
      layerId: g.layers[0].id,
      chartType: 'line',
      workbookId: wb.id,
      sheetId: wb.sheets[0].id,
      xColId: 'col-t',
      yColId: 'col-acc',
      color: '#7c3aed',
      lineWidth: 1.6,
      lineOpacity: 1,
      linePattern: 'solid',
      symbol: 'none',
      symbolSize: 3,
      symbolFill: '#7c3aed',
      symbolBorder: '#ffffff',
      symbolOpacity: 1,
      visible: true,
      order: 0,
      errorBar: { mode: 'none', capSize: 4, lineWidth: 1.2 },
    });
    base.graphs.push(g);
    return base;
  }

  // anova_error_bars + Matrix Heatmap sample
  const base = createEmptyProject('Sample: Calibration & 2D Thermal Field');
  const conc = [0, 5, 10, 20, 40, 60, 80, 100];
  const respA = [0.02, 0.14, 0.27, 0.51, 0.99, 1.48, 1.94, 2.41];
  const errA = [0.01, 0.02, 0.02, 0.03, 0.04, 0.05, 0.06, 0.07];
  const wb = base.workbooks[0];
  wb.name = 'Assay Calibration';
  wb.sheets[0].name = 'Calibration';
  wb.sheets[0].rowCount = conc.length;
  wb.sheets[0].columns = [
    { id: 'col-c', name: 'Concentration', description: 'Analyte concentration', units: 'uM', role: 'X', dataType: 'float', width: 130, values: conc },
    { id: 'col-r', name: 'Absorbance', description: 'Measured optical density', units: 'AU', role: 'Y', dataType: 'float', width: 130, values: respA },
    { id: 'col-e', name: 'Std Error', description: 'Measurement uncertainty', units: 'AU', role: 'Y Error', dataType: 'float', width: 120, values: errA },
  ];

  const g = createGraphTemplate(
    'Calibration Curve',
    'Linear Calibration with Experimental Error Bars',
    'error_bar',
    'Concentration',
    'uM',
    'Absorbance',
    'AU',
  );
  g.curves.push({
    id: 'curve-cal-1',
    name: 'Assay A',
    layerId: g.layers[0].id,
    chartType: 'error_bar',
    workbookId: wb.id,
    sheetId: wb.sheets[0].id,
    xColId: 'col-c',
    yColId: 'col-r',
    yErrColId: 'col-e',
    color: '#dc2626',
    lineWidth: 2,
    lineOpacity: 1,
    linePattern: 'solid',
    symbol: 'circle',
    symbolSize: 5.5,
    symbolFill: '#dc2626',
    symbolBorder: '#ffffff',
    symbolOpacity: 1,
    visible: true,
    order: 0,
    errorBar: { mode: 'column', capSize: 5, lineWidth: 1.4 },
  });
  base.graphs.push(g);

  // Include a real 25x25 2D Gaussian thermal matrix
  const rows = 25;
  const cols = 25;
  const matData: number[][] = [];
  for (let r = 0; r < rows; r += 1) {
    const y = -3 + (6 * r) / (rows - 1);
    const rowVals: number[] = [];
    for (let c = 0; c < cols; c += 1) {
      const x = -3 + (6 * c) / (cols - 1);
      rowVals.push(Number((22 + 58 * Math.exp(-0.5 * (x * x + y * y))).toFixed(3)));
    }
    matData.push(rowVals);
  }
  base.matrices.push({
    id: 'mat-thermal-1',
    name: 'Laser Hotspot Matrix',
    rows,
    cols,
    xMin: -3,
    xMax: 3,
    yMin: -3,
    yMax: 3,
    xUnits: 'mm',
    yUnits: 'mm',
    zUnits: 'degC',
    colormap: 'viridis',
    viewMode: 'heatmap',
    data: matData,
    createdAt: now,
    updatedAt: now,
  });

  return base;
}
