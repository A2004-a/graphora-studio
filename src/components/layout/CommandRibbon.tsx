import React from 'react';
import {
  Activity,
  BarChart3,
  BookOpen,
  Calculator,
  Code2,
  Compass,
  Cpu,
  Crosshair,
  Download,
  FilePlus2,
  FileSpreadsheet,
  FolderOpen,
  Grid3X3,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  LineChart,
  Mountain,
  Save,
  ScatterChart,
  Settings,
  Sigma,
  Sliders,
  Sparkles,
  Upload,
  Waves,
  Zap,
} from 'lucide-react';

export type RibbonSection =
  | 'Home'
  | 'Data'
  | 'Plot'
  | 'Analysis'
  | 'Statistics'
  | 'Matrix'
  | 'Image'
  | 'Tools'
  | 'View'
  | 'Export';

const SECTIONS: RibbonSection[] = [
  'Home',
  'Data',
  'Plot',
  'Analysis',
  'Statistics',
  'Matrix',
  'Image',
  'Tools',
  'View',
  'Export',
];

export interface RibbonActions {
  newProject: () => void;
  openProject: () => void;
  saveProject: () => void;
  saveProjectAs: () => void;
  openWelcome: () => void;
  openImportWizard: () => void;
  newWorkbook: () => void;
  openTransformDialog: () => void;
  createPlot: (chartType: string) => void;
  openPlotWizard: () => void;
  openTemplates: () => void;
  openCurveFit: () => void;
  openPeakAnalyzer: () => void;
  openMathAnalysis: () => void;
  openFFTAnalyzer: () => void;
  openSignalAnalysis: () => void;
  openAdvancedAnalytics: () => void;
  openBatchAnalysis: () => void;
  openCalculatorUnits: () => void;
  openNumericalSolver: (mode: 'ode' | 'sweep' | 'root' | 'minimize') => void;
  openLabTemplates: () => void;
  openDataExplorer: () => void;
  openKnifeEdgeLab: () => void;
  openUncertaintyCalc: () => void;
  openStatsDialog: (testType: string) => void;
  newMatrix: () => void;
  plotMatrix: (mode: 'heatmap' | 'contour' | 'surface3d') => void;
  openImageImport: () => void;
  openPlotDigitizer: () => void;
  newFigureStudio: () => void;
  newWorkflow: () => void;
  newReport: () => void;
  newScript: () => void;
  saveCurrentAsTemplate: () => void;
  toggleExplorer: () => void;
  toggleInspector: () => void;
  toggleBottomPanel: () => void;
  openSettings: () => void;
  openGraphExport: () => void;
  exportWorkbookData: (format: 'csv' | 'tsv' | 'xlsx' | 'json') => void;
}

interface Props {
  activeSection: RibbonSection;
  onSelectSection: (s: RibbonSection) => void;
  actions: RibbonActions;
}

export const CommandRibbon: React.FC<Props> = ({
  activeSection,
  onSelectSection,
  actions,
}) => {
  return (
    <nav className="ribbon" aria-label="Main command ribbon">
      <div className="ribbon-tabs">
        {SECTIONS.map((sec) => (
          <button
            key={sec}
            className={`ribbon-tab ${activeSection === sec ? 'active' : ''}`}
            onClick={() => onSelectSection(sec)}
          >
            {sec}
          </button>
        ))}
      </div>

      <div className="ribbon-toolbar">
        {activeSection === 'Home' && (
          <>
            <div className="ribbon-group">
              <button className="tool-btn" onClick={actions.newProject} title="Create new empty project">
                <FilePlus2 size={15} /> New Project
              </button>
              <button className="tool-btn" onClick={actions.openProject} title="Open .graphora project">
                <FolderOpen size={15} /> Open
              </button>
              <button className="tool-btn" onClick={actions.saveProject} title="Save current project">
                <Save size={15} /> Save
              </button>
              <button className="tool-btn" onClick={actions.saveProjectAs} title="Save copy">
                Save As
              </button>
            </div>
            <div className="ribbon-group">
              <button className="tool-btn primary" onClick={actions.openImportWizard}>
                <Upload size={15} /> Import Data
              </button>
              <button className="tool-btn" onClick={actions.newWorkbook}>
                <FileSpreadsheet size={15} /> New Workbook
              </button>
              <button className="tool-btn" onClick={actions.openPlotWizard}>
                <LineChart size={15} /> Graph Wizard
              </button>
            </div>
            <div className="ribbon-group">
              <button className="tool-btn" onClick={actions.openCurveFit}>
                <Sliders size={15} /> Curve Fit
              </button>
              <button className="tool-btn" onClick={actions.newFigureStudio}>
                <LayoutGrid size={15} /> Figure Studio
              </button>
              <button className="tool-btn" onClick={actions.openWelcome}>
                <BookOpen size={15} /> Samples & Start
              </button>
            </div>
          </>
        )}

        {activeSection === 'Data' && (
          <>
            <div className="ribbon-group">
              <button className="tool-btn primary" onClick={actions.openImportWizard}>
                <Upload size={15} /> Import CSV / XLSX / JSON
              </button>
              <button className="tool-btn" onClick={actions.newWorkbook}>
                <FileSpreadsheet size={15} /> New Workbook
              </button>
            </div>
            <div className="ribbon-group">
              <button className="tool-btn" onClick={actions.openTransformDialog}>
                <Sparkles size={15} /> Transform / Normalize / Clean
              </button>
              <button className="tool-btn" onClick={actions.openDataExplorer}>
                <Compass size={15} /> Data Explorer & Compare
              </button>
            </div>
          </>
        )}

        {activeSection === 'Plot' && (
          <>
            <div className="ribbon-group">
              <button className="tool-btn primary" onClick={actions.openPlotWizard}>
                <LineChart size={15} /> Plot Wizard
              </button>
              <button className="tool-btn" onClick={() => actions.createPlot('line')}>
                <Activity size={15} /> Line
              </button>
              <button className="tool-btn" onClick={() => actions.createPlot('scatter')}>
                <ScatterChart size={15} /> Scatter
              </button>
              <button className="tool-btn" onClick={() => actions.createPlot('line_symbol')}>
                Line + Symbol
              </button>
              <button className="tool-btn" onClick={() => actions.createPlot('error_bar')}>
                Error Bar
              </button>
            </div>
            <div className="ribbon-group">
              <button className="tool-btn" onClick={() => actions.createPlot('column')}>
                <BarChart3 size={15} /> Column / Bar
              </button>
              <button className="tool-btn" onClick={() => actions.createPlot('stacked_bar')}>
                Stacked / Grouped
              </button>
              <button className="tool-btn" onClick={() => actions.createPlot('histogram')}>
                Histogram
              </button>
              <button className="tool-btn" onClick={() => actions.createPlot('ecdf')}>
                ECDF
              </button>
              <button className="tool-btn" onClick={() => actions.createPlot('density')}>
                Density KDE
              </button>
              <button className="tool-btn" onClick={() => actions.createPlot('box')}>
                Box / Violin
              </button>
              <button className="tool-btn" onClick={() => actions.createPlot('area')}>
                Area
              </button>
              <button className="tool-btn" onClick={() => actions.createPlot('polar')}>
                Polar / Radar
              </button>
              <button className="tool-btn" onClick={() => actions.createPlot('scatter3d')}>
                3D Scatter
              </button>
              <button className="tool-btn" onClick={actions.openTemplates}>
                Templates
              </button>
            </div>
          </>
        )}

        {activeSection === 'Analysis' && (
          <>
            <div className="ribbon-group">
              <button className="tool-btn primary" onClick={actions.openCurveFit}>
                <Sliders size={15} /> Nonlinear Curve Fit
              </button>
              <button className="tool-btn" onClick={actions.openPeakAnalyzer}>
                <Mountain size={15} /> Peak Analysis
              </button>
              <button className="tool-btn" onClick={actions.openFFTAnalyzer}>
                <Waves size={15} /> FFT & Spectrum
              </button>
              <button className="tool-btn" onClick={actions.openSignalAnalysis}>
                <Waves size={15} /> Spectrogram & Filter
              </button>
              <button className="tool-btn" onClick={actions.openMathAnalysis}>
                <Calculator size={15} /> Calculus & Filter
              </button>
            </div>
            <div className="ribbon-group">
              <button className="tool-btn" onClick={actions.openAdvancedAnalytics}>
                <Cpu size={15} /> Multiple OLS / Monte Carlo
              </button>
              <button className="tool-btn" onClick={actions.openBatchAnalysis}>
                <Layers size={15} /> Batch Analysis
              </button>
              <button className="tool-btn" onClick={actions.openCalculatorUnits}>
                <Calculator size={15} /> Calculator &amp; Units
              </button>
              <button className="tool-btn" onClick={() => actions.openNumericalSolver('ode')}>
                <Cpu size={15} /> ODE / Root Solver
              </button>
              <button className="tool-btn" onClick={() => actions.openNumericalSolver('sweep')}>
                <Activity size={15} /> Parameter Sweep
              </button>
              <button className="tool-btn" onClick={actions.openKnifeEdgeLab}>
                <Zap size={15} /> Knife-Edge Laser Lab
              </button>
              <button className="tool-btn" onClick={actions.openUncertaintyCalc}>
                Error Propagation
              </button>
            </div>
          </>
        )}

        {activeSection === 'Statistics' && (
          <>
            <div className="ribbon-group">
              <button className="tool-btn primary" onClick={() => actions.openStatsDialog('descriptive')}>
                <Sigma size={15} /> Descriptive Stats
              </button>
              <button className="tool-btn" onClick={() => actions.openStatsDialog('ttest_ind')}>
                t-Tests (1 / 2 / Paired)
              </button>
              <button className="tool-btn" onClick={() => actions.openStatsDialog('anova')}>
                One-Way ANOVA
              </button>
              <button className="tool-btn" onClick={() => actions.openStatsDialog('correlation')}>
                Correlation & OLS
              </button>
              <button className="tool-btn" onClick={() => actions.openStatsDialog('normality')}>
                Normality & Q-Q
              </button>
              <button className="tool-btn" onClick={() => actions.openStatsDialog('chi2')}>
                Chi-Square / Nonparametric
              </button>
            </div>
          </>
        )}

        {activeSection === 'Matrix' && (
          <>
            <div className="ribbon-group">
              <button className="tool-btn primary" onClick={actions.newMatrix}>
                <Grid3X3 size={15} /> New 2D Matrix
              </button>
              <button className="tool-btn" onClick={() => actions.plotMatrix('heatmap')}>
                Plot Heatmap
              </button>
              <button className="tool-btn" onClick={() => actions.plotMatrix('contour')}>
                Plot Contour
              </button>
              <button className="tool-btn" onClick={() => actions.plotMatrix('surface3d')}>
                Plot 3D Surface
              </button>
            </div>
          </>
        )}

        {activeSection === 'Image' && (
          <div className="ribbon-group">
            <button className="tool-btn primary" onClick={actions.openImageImport}>
              <ImageIcon size={15} /> Load Scientific Image (PNG/TIFF/JPG)
            </button>
            <button className="tool-btn" onClick={actions.openPlotDigitizer}>
              <Crosshair size={15} /> Graph Plot Digitizer
            </button>
          </div>
        )}

        {activeSection === 'Tools' && (
          <div className="ribbon-group">
            <button className="tool-btn primary" onClick={actions.newFigureStudio}>
              <LayoutGrid size={15} /> Figure Composition Studio
            </button>
            <button className="tool-btn" onClick={actions.newWorkflow}>
              <Layers size={15} /> Visual Workflow Builder
            </button>
            <button className="tool-btn" onClick={actions.openLabTemplates}>
              <Compass size={15} /> Experiment Labs
            </button>
            <button className="tool-btn" onClick={actions.openCalculatorUnits}>
              <Calculator size={15} /> Calculator & Units
            </button>
            <button className="tool-btn" onClick={actions.newScript}>
              <Code2 size={15} /> Python Automation Script
            </button>
            <button className="tool-btn" onClick={actions.newReport}>
              <BookOpen size={15} /> Lab Report
            </button>
            <button className="tool-btn" onClick={actions.openTemplates}>
              <Layers size={15} /> Templates & Presets
            </button>
            <button className="tool-btn" onClick={actions.saveCurrentAsTemplate}>
              Save Template Preset
            </button>
          </div>
        )}

        {activeSection === 'View' && (
          <div className="ribbon-group">
            <button className="tool-btn" onClick={actions.toggleExplorer}>
              Toggle Project Explorer
            </button>
            <button className="tool-btn" onClick={actions.toggleInspector}>
              Toggle Properties Inspector
            </button>
            <button className="tool-btn" onClick={actions.toggleBottomPanel}>
              Toggle Bottom Panels
            </button>
            <button className="tool-btn" onClick={actions.openSettings}>
              <Settings size={15} /> Preferences
            </button>
          </div>
        )}

        {activeSection === 'Export' && (
          <>
            <div className="ribbon-group">
              <button className="tool-btn primary" onClick={actions.openGraphExport}>
                <Download size={15} /> Export Graph / Figure (SVG, PDF, PNG, TIFF)
              </button>
            </div>
            <div className="ribbon-group">
              <button className="tool-btn" onClick={() => actions.exportWorkbookData('csv')}>
                Export CSV
              </button>
              <button className="tool-btn" onClick={() => actions.exportWorkbookData('tsv')}>
                Export TSV
              </button>
              <button className="tool-btn" onClick={() => actions.exportWorkbookData('xlsx')}>
                Export XLSX
              </button>
              <button className="tool-btn" onClick={() => actions.exportWorkbookData('json')}>
                Export JSON
              </button>
            </div>
          </>
        )}
      </div>
    </nav>
  );
};
