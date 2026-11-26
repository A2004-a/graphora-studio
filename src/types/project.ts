export type ThemeMode = 'light' | 'dark' | 'system';

export type ColumnRole =
  | 'X'
  | 'Y'
  | 'Z'
  | 'X Error'
  | 'Y Error'
  | 'Label'
  | 'Category'
  | 'Time'
  | 'Date'
  | 'Weight'
  | 'Frequency'
  | 'Mask'
  | 'Ignore';

export type ColumnDataType =
  | 'integer'
  | 'float'
  | 'text'
  | 'boolean'
  | 'date'
  | 'time'
  | 'category';

export type CellValue = string | number | boolean | null;

export interface WorkbookColumn {
  id: string;
  name: string;
  description: string;
  units: string;
  role: ColumnRole;
  dataType: ColumnDataType;
  width: number;
  values: CellValue[];
  formulas?: Record<number, string>;
  maskedRows?: number[];
}

export interface SortSpec {
  columnId: string;
  direction: 'asc' | 'desc';
}

export interface FilterSpec {
  columnId: string;
  operator: 'contains' | 'gt' | 'lt' | 'eq' | 'neq' | 'not_empty';
  value: string;
}

export interface Worksheet {
  id: string;
  name: string;
  columns: WorkbookColumn[];
  rowCount: number;
  defaultRowHeight: number;
  rowHeights?: Record<number, number>;
  sortSpec?: SortSpec | null;
  filters?: FilterSpec[];
}

export interface WorkbookDocument {
  id: string;
  name: string;
  folderId?: string;
  sheets: Worksheet[];
  activeSheetId: string;
  createdAt: string;
  updatedAt: string;
}

export type GraphType =
  | 'line'
  | 'scatter'
  | 'line_symbol'
  | 'area'
  | 'stacked_area'
  | 'bar'
  | 'column'
  | 'horizontal_bar'
  | 'stacked_bar'
  | 'grouped_bar'
  | 'histogram'
  | 'error_bar'
  | 'box'
  | 'violin'
  | 'ecdf'
  | 'density'
  | 'qq_plot'
  | 'waterfall'
  | 'stem'
  | 'step'
  | 'contour'
  | 'heatmap'
  | 'spectrogram'
  | 'scatter3d'
  | 'line3d'
  | 'surface3d'
  | 'polar'
  | 'radar'
  | 'ternary'
  | 'bubble'
  | 'vector'
  | 'streamline'
  | 'pareto'
  | 'strip'
  | 'pp_plot'
  | 'rose'
  | 'residuals'
  | 'bode'
  | 'nyquist'
  | 'pie'
  | 'doughnut';

export type AxisScale = 'linear' | 'log' | 'date' | 'time' | 'category';
export type TickFormat = 'auto' | 'scientific' | 'engineering' | 'fixed' | 'percent';

export interface AxisConfig {
  id: string;
  position: 'bottom' | 'top' | 'left' | 'right';
  scale: AxisScale;
  autoRange: boolean;
  min: number | null;
  max: number | null;
  reversed: boolean;
  majorTicks: number;
  minorTicks: boolean;
  tickStep?: number | null;
  tickFormat: TickFormat;
  tickDecimals: number;
  tickRotation: number;
  title: string;
  units: string;
  gridlines: boolean;
  minorGridlines: boolean;
  visible: boolean;
  axisBreak?: {
    enabled: boolean;
    start: number;
    end: number;
  };
  linkedToAxisId?: string | null;
}

export type LinePattern = 'solid' | 'dashed' | 'dotted' | 'dashdot' | 'none';
export type SymbolShape = 'circle' | 'square' | 'triangle' | 'diamond' | 'cross' | 'plus' | 'none';

export interface ErrorBarConfig {
  mode: 'none' | 'column' | 'stddev' | 'stderr' | 'ci95' | 'percent';
  percentValue?: number;
  capSize: number;
  lineWidth: number;
  color?: string;
}

export interface CurveSeries {
  id: string;
  name: string;
  layerId: string;
  yAxisId?: string;
  chartType: GraphType;
  workbookId: string;
  sheetId: string;
  xColId: string;
  yColId: string;
  zColId?: string;
  xErrColId?: string;
  yErrColId?: string;
  yErrLowColId?: string;
  labelColId?: string;
  color: string;
  lineWidth: number;
  lineOpacity: number;
  linePattern: LinePattern;
  symbol: SymbolShape;
  symbolSize: number;
  symbolFill: string;
  symbolBorder: string;
  symbolOpacity: number;
  visible: boolean;
  order: number;
  errorBar: ErrorBarConfig;
  bins?: number;
  inlineX?: (number | null)[];
  inlineY?: (number | null)[];
}

export interface GraphAnnotation {
  id: string;
  type: 'text' | 'arrow' | 'rect' | 'circle' | 'hline' | 'vline' | 'band';
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  text?: string;
  color: string;
  fillColor?: string;
  fontSize?: number;
  lineWidth?: number;
  normalized?: boolean;
  locked?: boolean;
}

export interface GraphLayer {
  id: string;
  name: string;
  visible: boolean;
  order: number;
  bounds: { left: number; top: number; width: number; height: number };
  xAxisId: string;
  yAxisId: string;
  secondaryXAxisId?: string | null;
  secondaryYAxisId?: string | null;
  linkedToLayerId?: string | null;
}

export type StylePresetId =
  | 'academic'
  | 'lab_report'
  | 'presentation'
  | 'publication'
  | 'technical';

export interface GraphStyle {
  backgroundColor: string;
  plotBackground: string;
  borderColor: string;
  borderWidth: number;
  fontFamily: string;
  fontSize: number;
  fontWeight: 'normal' | 'bold';
  showLegend: boolean;
  legendX: number;
  legendY: number;
  marginTop: number;
  marginRight: number;
  marginBottom: number;
  marginLeft: number;
}

export interface GraphDocument {
  id: string;
  name: string;
  folderId?: string;
  title: string;
  chartType: GraphType;
  stylePreset: StylePresetId;
  style: GraphStyle;
  layers: GraphLayer[];
  axes: AxisConfig[];
  curves: CurveSeries[];
  annotations: GraphAnnotation[];
  matrixId?: string;
  view3d?: {
    yaw: number;
    pitch: number;
    zoom: number;
  };
  createdAt: string;
  updatedAt: string;
}

export interface MatrixDocument {
  id: string;
  name: string;
  folderId?: string;
  rows: number;
  cols: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  xUnits: string;
  yUnits: string;
  zUnits: string;
  colormap: 'viridis' | 'plasma' | 'inferno' | 'coolwarm' | 'grayscale';
  viewMode: 'heatmap' | 'contour' | 'surface3d';
  data: number[][];
  createdAt: string;
  updatedAt: string;
}

export interface ImageROI {
  id: string;
  name: string;
  type: 'line' | 'rectangle' | 'circle' | 'polygon';
  color: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  cx?: number;
  cy?: number;
  radius?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  points?: [number, number][];
}

export interface ImageDocument {
  id: string;
  name: string;
  folderId?: string;
  sourceBase64: string;
  previewDataUrl: string;
  width: number;
  height: number;
  mode: string;
  dtype: string;
  channels: number;
  pixelsPerUnit: number;
  unitName: string;
  rois: ImageROI[];
  lastStats?: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface FigureItem {
  id: string;
  type: 'graph' | 'image' | 'text' | 'label' | 'rect' | 'arrow';
  x: number;
  y: number;
  width: number;
  height: number;
  zIndex: number;
  groupId?: string;
  graphId?: string;
  imageId?: string;
  text?: string;
  color?: string;
  fillColor?: string;
  fontSize?: number;
}

export interface FigureDocument {
  id: string;
  name: string;
  folderId?: string;
  width: number;
  height: number;
  backgroundColor: string;
  items: FigureItem[];
  createdAt: string;
  updatedAt: string;
}

export interface AnalysisResultDocument {
  id: string;
  name: string;
  folderId?: string;
  kind:
    | 'fit'
    | 'peaks'
    | 'fft'
    | 'stats'
    | 'calculus'
    | 'knife_edge'
    | 'uncertainty'
    | 'regression'
    | 'simulation'
    | 'signal'
    | 'comparison'
    | 'batch';
  summary: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface ReportDocument {
  id: string;
  name: string;
  folderId?: string;
  markdown: string;
  updatedAt: string;
}

export interface ScriptDocument {
  id: string;
  name: string;
  folderId?: string;
  code: string;
  lastLogs: string[];
  updatedAt: string;
}

export interface TemplatePreset {
  id: string;
  name: string;
  kind: 'graph' | 'figure' | 'style' | 'analysis';
  description: string;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface AnalysisHistoryEntry {
  id: string;
  operation: string;
  inputSummary: string;
  parameters: Record<string, unknown>;
  method: string;
  timestamp: string;
  resultSummary: string;
  outputTargetId?: string;
}

export interface ProjectFolder {
  id: string;
  name: string;
  parentId?: string | null;
  expanded: boolean;
}

export type DocumentKind =
  | 'workbook'
  | 'graph'
  | 'matrix'
  | 'image'
  | 'figure'
  | 'workflow'
  | 'analysis'
  | 'report'
  | 'script';

export interface OpenTab {
  id: string;
  docId: string;
  kind: DocumentKind;
  title: string;
}

export interface ProjectSettings {
  defaultFontFamily: string;
  defaultFontSize: number;
  numberFormat: 'auto' | 'scientific' | 'fixed';
  significantDigits: number;
  defaultUnits: string;
  autosaveEnabled: boolean;
  autosaveIntervalSec: number;
}

export interface WorkflowStepSpec {
  id: string;
  kind: 'source' | 'clean' | 'transform' | 'fit' | 'peaks' | 'fft' | 'stats' | 'plot';
  title: string;
  params: Record<string, string | number | boolean>;
  status?: 'idle' | 'done' | 'error';
  lastOutput?: string;
}

export interface WorkflowDocument {
  id: string;
  name: string;
  folderId?: string;
  sourceWorkbookId: string;
  sourceSheetId: string;
  xColId?: string;
  yColId?: string;
  steps: WorkflowStepSpec[];
  lastRunAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface GraphoraProject {
  formatVersion: '1.0.0';
  appVersion: string;
  projectId: string;
  name: string;
  filePath?: string | null;
  createdAt: string;
  updatedAt: string;
  checksum?: string;
  folders: ProjectFolder[];
  workbooks: WorkbookDocument[];
  graphs: GraphDocument[];
  matrices: MatrixDocument[];
  images: ImageDocument[];
  figures: FigureDocument[];
  analyses: AnalysisResultDocument[];
  reports: ReportDocument[];
  scripts: ScriptDocument[];
  workflows?: WorkflowDocument[];
  templates: TemplatePreset[];
  history: AnalysisHistoryEntry[];
  settings: ProjectSettings;
}

export interface ShortcutMap {
  save: string;
  open: string;
  undo: string;
  redo: string;
  importData: string;
  newPlot: string;
  curveFit: string;
  commandPalette?: string;
  newWorkbook?: string;
  exportGraph?: string;
}

export interface AppPreferences {
  theme: ThemeMode;
  showExplorer: boolean;
  showInspector: boolean;
  showBottomPanel: boolean;
  bottomPanelHeight: number;
  explorerWidth: number;
  inspectorWidth: number;
  importDefaultDelimiter: 'auto' | ',' | '\t' | ';' | 'whitespace';
  importDefaultDecimal: 'auto' | '.' | ',';
  exportDefaultDpi: number;
  exportDefaultFormat: 'svg' | 'pdf' | 'png' | 'jpeg' | 'tiff';
  shortcuts: ShortcutMap;
  recentProjects: { name: string; path: string; openedAt: string }[];
}
