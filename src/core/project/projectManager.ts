import type {
  AxisConfig,
  GraphDocument,
  GraphoraProject,
  StylePresetId,
} from '../../types/project';

export const STYLE_PRESETS: Record<
  StylePresetId,
  {
    label: string;
    backgroundColor: string;
    plotBackground: string;
    fontFamily: string;
    fontSize: number;
    palette: string[];
  }
> = {
  publication: {
    label: 'Scientific Publication',
    backgroundColor: '#ffffff',
    plotBackground: '#ffffff',
    fontFamily: 'Inter, system-ui, sans-serif',
    fontSize: 12,
    palette: ['#1d4ed8', '#dc2626', '#059669', '#7c3aed', '#d97706', '#0891b2'],
  },
  academic: {
    label: 'Academic Research',
    backgroundColor: '#fcfcfd',
    plotBackground: '#ffffff',
    fontFamily: 'Inter, system-ui, sans-serif',
    fontSize: 11,
    palette: ['#0f4c81', '#c0392b', '#16a085', '#8e44ad', '#d35400', '#2c3e50'],
  },
  lab_report: {
    label: 'Laboratory Report',
    backgroundColor: '#f8fafc',
    plotBackground: '#ffffff',
    fontFamily: 'Inter, system-ui, sans-serif',
    fontSize: 11,
    palette: ['#2563eb', '#e11d48', '#16a34a', '#9333ea', '#ea580c', '#0284c7'],
  },
  presentation: {
    label: 'Presentation',
    backgroundColor: '#ffffff',
    plotBackground: '#f8fafc',
    fontFamily: 'Inter, system-ui, sans-serif',
    fontSize: 14,
    palette: ['#0284c7', '#f43f5e', '#10b981', '#f59e0b', '#6366f1', '#ec4899'],
  },
  technical: {
    label: 'Technical Report',
    backgroundColor: '#ffffff',
    plotBackground: '#f9fafb',
    fontFamily: 'JetBrains Mono, Consolas, monospace',
    fontSize: 11,
    palette: ['#0369a1', '#b91c1c', '#047857', '#6d28d9', '#b45309', '#334155'],
  },
};

export function createDefaultAxis(
  position: AxisConfig['position'],
  title = '',
  units = '',
): AxisConfig {
  return {
    id: `ax-${position}-${crypto.randomUUID().slice(0, 6)}`,
    position,
    scale: 'linear',
    autoRange: true,
    min: null,
    max: null,
    reversed: false,
    majorTicks: 6,
    minorTicks: true,
    tickStep: null,
    tickFormat: 'auto',
    tickDecimals: 2,
    tickRotation: 0,
    title,
    units,
    gridlines: position === 'bottom' || position === 'left',
    minorGridlines: false,
    visible: true,
  };
}

export function createEmptyProject(name = 'Untitled Experiment'): GraphoraProject {
  const now = new Date().toISOString();
  const wbId = `wb-${crypto.randomUUID().slice(0, 8)}`;
  const wsId = `ws-${crypto.randomUUID().slice(0, 8)}`;
  const colXId = `col-${crypto.randomUUID().slice(0, 8)}`;
  const colYId = `col-${crypto.randomUUID().slice(0, 8)}`;

  return {
    formatVersion: '1.0.0',
    appVersion: '0.1.0',
    projectId: `proj-${crypto.randomUUID().slice(0, 8)}`,
    name,
    filePath: null,
    createdAt: now,
    updatedAt: now,
    folders: [],
    workbooks: [
      {
        id: wbId,
        name: 'Workbook 1',
        activeSheetId: wsId,
        createdAt: now,
        updatedAt: now,
        sheets: [
          {
            id: wsId,
            name: 'Sheet 1',
            rowCount: 25,
            defaultRowHeight: 26,
            columns: [
              {
                id: colXId,
                name: 'X',
                description: 'Independent variable',
                units: '',
                role: 'X',
                dataType: 'float',
                width: 120,
                values: Array(25).fill(null),
              },
              {
                id: colYId,
                name: 'Y',
                description: 'Dependent measurement',
                units: '',
                role: 'Y',
                dataType: 'float',
                width: 120,
                values: Array(25).fill(null),
              },
            ],
          },
        ],
      },
    ],
    graphs: [],
    matrices: [],
    images: [],
    figures: [],
    analyses: [],
    reports: [],
    scripts: [],
    workflows: [],
    templates: [],
    history: [],
    settings: {
      defaultFontFamily: 'Inter, system-ui, sans-serif',
      defaultFontSize: 12,
      numberFormat: 'auto',
      significantDigits: 5,
      defaultUnits: '',
      autosaveEnabled: true,
      autosaveIntervalSec: 30,
    },
  };
}

export function computeChecksum(text: string): string {
  // Deterministic FNV-1a 32-bit integrity digest for .graphora validation
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function serializeProject(project: GraphoraProject): string {
  const withoutChecksum = { ...project, checksum: undefined, updatedAt: new Date().toISOString() };
  const payload = JSON.stringify(withoutChecksum, null, 2);
  const checksum = computeChecksum(payload);
  return JSON.stringify({ ...withoutChecksum, checksum }, null, 2);
}

export function deserializeProject(rawJson: string): {
  project: GraphoraProject;
  checksumValid: boolean;
  warnings: string[];
} {
  const warnings: string[] = [];
  const parsed = JSON.parse(rawJson) as GraphoraProject;
  if (!parsed || typeof parsed !== 'object' || !parsed.formatVersion || !Array.isArray(parsed.workbooks)) {
    throw new Error('Invalid .graphora project file: missing formatVersion or workbooks.');
  }
  let checksumValid = true;
  if (parsed.checksum) {
    const checkCopy = { ...parsed, checksum: undefined };
    const recomputed = computeChecksum(JSON.stringify(checkCopy, null, 2));
    if (recomputed !== parsed.checksum) {
      checksumValid = false;
      warnings.push('Project file checksum differs from stored digest (file may have been edited externally).');
    }
  } else {
    warnings.push('Project file lacks an integrity checksum.');
  }
  return {
    project: {
      ...parsed,
      workflows: parsed.workflows ?? [],
    },
    checksumValid,
    warnings,
  };
}

export function createGraphTemplate(
  name: string,
  title: string,
  chartType: GraphDocument['chartType'],
  xAxisTitle: string,
  xUnits: string,
  yAxisTitle: string,
  yUnits: string,
): GraphDocument {
  const now = new Date().toISOString();
  const xAxis = createDefaultAxis('bottom', xAxisTitle, xUnits);
  const yAxis = createDefaultAxis('left', yAxisTitle, yUnits);
  const preset = STYLE_PRESETS.publication;
  return {
    id: `graph-${crypto.randomUUID().slice(0, 8)}`,
    name,
    title,
    chartType,
    stylePreset: 'publication',
    style: {
      backgroundColor: preset.backgroundColor,
      plotBackground: preset.plotBackground,
      borderColor: '#cbd5e1',
      borderWidth: 1,
      fontFamily: preset.fontFamily,
      fontSize: preset.fontSize,
      fontWeight: 'normal',
      showLegend: true,
      legendX: 0.72,
      legendY: 0.08,
      marginTop: 46,
      marginRight: 30,
      marginBottom: 56,
      marginLeft: 68,
    },
    layers: [
      {
        id: `layer-${crypto.randomUUID().slice(0, 6)}`,
        name: 'Layer 1',
        visible: true,
        order: 0,
        bounds: { left: 0, top: 0, width: 1, height: 1 },
        xAxisId: xAxis.id,
        yAxisId: yAxis.id,
      },
    ],
    axes: [xAxis, yAxis],
    curves: [],
    annotations: [],
    createdAt: now,
    updatedAt: now,
  };
}

/** Resolve a GraphDocument into a self-contained payload for Python SVG/PDF/Report export. */
export function buildExportableGraph(g: GraphDocument, project: GraphoraProject): Record<string, unknown> {
  const xAxis = g.axes.find((a) => a.position === 'bottom') ?? g.axes[0];
  const yAxis = g.axes.find((a) => a.position === 'left') ?? g.axes[1] ?? g.axes[0];
  const yAxisRight = g.axes.find((a) => a.position === 'right');
  const linkedMatrix = g.matrixId ? project.matrices.find((m) => m.id === g.matrixId) : undefined;

  return {
    title: g.title,
    chartType: g.chartType,
    style: g.style,
    view3d: g.view3d,
    xAxis,
    yAxis,
    yAxisRight,
    annotations: g.annotations,
    matrix: linkedMatrix
      ? {
          data: linkedMatrix.data,
          colormap: linkedMatrix.colormap,
          xMin: linkedMatrix.xMin,
          xMax: linkedMatrix.xMax,
          yMin: linkedMatrix.yMin,
          yMax: linkedMatrix.yMax,
          xUnits: linkedMatrix.xUnits,
          yUnits: linkedMatrix.yUnits,
          zUnits: linkedMatrix.zUnits,
        }
      : undefined,
    curves: g.curves.map((c) => {
      if (c.inlineX && c.inlineY) {
        return { ...c, x: c.inlineX, y: c.inlineY };
      }
      const wb = project.workbooks.find((w) => w.id === c.workbookId);
      const sh = wb?.sheets.find((s) => s.id === c.sheetId);
      const xCol = sh?.columns.find((col) => col.id === c.xColId);
      const yCol = sh?.columns.find((col) => col.id === c.yColId);
      const zCol = c.zColId ? sh?.columns.find((col) => col.id === c.zColId) : undefined;
      const xErrCol = c.xErrColId ? sh?.columns.find((col) => col.id === c.xErrColId) : undefined;
      const yErrCol = c.yErrColId ? sh?.columns.find((col) => col.id === c.yErrColId) : undefined;
      const yErrLowCol = c.yErrLowColId ? sh?.columns.find((col) => col.id === c.yErrLowColId) : undefined;
      const masked = new Set([...(xCol?.maskedRows ?? []), ...(yCol?.maskedRows ?? [])]);
      const keep = (vals: unknown[] | undefined) =>
        vals ? vals.filter((_, idx) => !masked.has(idx)) : [];

      return {
        ...c,
        x: xCol ? keep(xCol.values) : [],
        y: yCol ? keep(yCol.values) : [],
        z: zCol ? keep(zCol.values) : undefined,
        xError: xErrCol ? keep(xErrCol.values) : undefined,
        yError: yErrCol ? keep(yErrCol.values) : undefined,
        yErrorLow: yErrLowCol ? keep(yErrLowCol.values) : undefined,
      };
    }),
  };
}
