import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { GraphType } from './types/project';
import { createGraphTemplate, STYLE_PRESETS } from './core/project/projectManager';
import { callEngine } from './services/engineClient';
import { isTauriRuntime } from './services/engineClient';
import { DEFAULT_PREFERENCES, saveExportedBinary } from './services/desktopStorage';
import { AppProvider, useAppStore } from './store/useAppStore';
import { TitleBar, type QuickCommand } from './components/layout/TitleBar';
import { CommandPaletteModal } from './components/layout/CommandPaletteModal';
import { CommandRibbon, type RibbonActions, type RibbonSection } from './components/layout/CommandRibbon';
import { ProjectExplorer } from './components/layout/ProjectExplorer';
import { PropertiesInspector } from './components/layout/PropertiesInspector';
import { BottomPanels } from './components/layout/BottomPanels';
import { WorkbookView } from './components/workbook/WorkbookView';
import { GraphView } from './components/graph/GraphView';
import { MatrixView } from './components/matrix/MatrixView';
import { ImageAnalysisView } from './components/image/ImageAnalysisView';
import { FigureStudioView } from './components/figure/FigureStudioView';
import { WorkflowView } from './components/workflow/WorkflowView';
import { AnalysisResultView, ReportView, ScriptEditorView } from './components/documents/DocumentViews';
import { ImportWizardModal } from './components/modals/ImportWizardModal';
import { FittingModal } from './components/modals/FittingModal';
import { NumericalSolverModal } from './components/modals/NumericalSolverModal';
import { ExperimentTemplatesModal } from './components/modals/ExperimentTemplatesModal';
import {
  FFTModal,
  KnifeEdgeLabModal,
  MathTransformModal,
  PeakAnalysisModal,
  StatisticsModal,
  UncertaintyModal,
} from './components/modals/AnalysisToolsModals';
import {
  ExportGraphModal,
  PlotWizardModal,
  SettingsModal,
  WelcomeModal,
} from './components/modals/WorkspaceModals';
import {
  AdvancedAnalyticsModal,
  BatchAnalysisModal,
  CalculatorAndUnitsModal,
  DataExplorerModal,
  SignalAnalysisModal,
  TemplatesModal,
} from './components/modals/AdvancedToolsModals';

type ActiveModal =
  | null
  | { type: 'welcome' }
  | { type: 'command_palette' }
  | { type: 'import' }
  | { type: 'plot'; chartType?: GraphType }
  | { type: 'templates' }
  | { type: 'lab_templates' }
  | { type: 'numerical'; mode: 'ode' | 'sweep' | 'root' | 'minimize' }
  | { type: 'explorer' }
  | { type: 'calc_units' }
  | { type: 'adv_analytics' }
  | { type: 'signal_adv' }
  | { type: 'batch' }
  | { type: 'fit' }
  | { type: 'peaks' }
  | { type: 'fft' }
  | { type: 'math' }
  | { type: 'stats'; testType: string }
  | { type: 'knife_edge' }
  | { type: 'uncertainty' }
  | { type: 'export_graph' }
  | { type: 'settings' };

function matchesShortcut(e: KeyboardEvent, combo: string): boolean {
  const parts = combo
    .toLowerCase()
    .split('+')
    .map((p) => p.trim())
    .filter(Boolean);
  const key = parts[parts.length - 1] ?? '';
  const needCtrl = parts.includes('ctrl') || parts.includes('cmd');
  const needAlt = parts.includes('alt');
  const needShift = parts.includes('shift');
  return (
    (e.ctrlKey || e.metaKey) === needCtrl &&
    e.altKey === needAlt &&
    e.shiftKey === needShift &&
    e.key.toLowerCase() === key
  );
}

const WorkbenchShell: React.FC = () => {
  const {
    project,
    preferences,
    openTabs,
    activeTabId,
    activeWorkbook,
    activeGraph,
    activeMatrix,
    setActiveTab,
    closeTab,
    openDocument,
    setSelectedObject,
    undo,
    redo,
    newProject,
    openNativeProject,
    loadProjectJson,
    saveProject,
    setPreferences,
    recoveryAvailable,
    restoreRecovery,
    dismissRecovery,
    addWorkbook,
    addGraph,
    addMatrix,
    addImage,
    addFigure,
    addReport,
    addScript,
    addWorkflow,
    addTemplate,
    logConsole,
  } = useAppStore();

  const [ribbonSection, setRibbonSection] = useState<RibbonSection>('Home');
  const [modal, setModal] = useState<ActiveModal>(null);
  const projectFileInputRef = useRef<HTMLInputElement>(null);
  const imageFileInputRef = useRef<HTMLInputElement>(null);

  const triggerOpenProject = () => {
    if (isTauriRuntime()) {
      openNativeProject();
    } else {
      projectFileInputRef.current?.click();
    }
  };

  // Global keyboard shortcuts (configurable via Preferences)
  useEffect(() => {
    const sc = preferences.shortcuts ?? DEFAULT_PREFERENCES.shortcuts;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      const saveKey = sc.save.split('+').pop()?.trim().toLowerCase() ?? 's';
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === saveKey) {
        e.preventDefault();
        saveProject(true);
      } else if (matchesShortcut(e, sc.save)) {
        e.preventDefault();
        saveProject(false);
      } else if (matchesShortcut(e, sc.open)) {
        e.preventDefault();
        triggerOpenProject();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setModal((m) => (m?.type === 'command_palette' ? null : { type: 'command_palette' }));
      } else if (!isInput && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        setModal({ type: 'export_graph' });
      } else if (!isInput && matchesShortcut(e, sc.undo)) {
        e.preventDefault();
        undo();
      } else if (
        !isInput &&
        (matchesShortcut(e, sc.redo) || ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'z'))
      ) {
        e.preventDefault();
        redo();
      } else if (!isInput && matchesShortcut(e, sc.importData)) {
        e.preventDefault();
        setModal({ type: 'import' });
      } else if (!isInput && matchesShortcut(e, sc.newPlot)) {
        e.preventDefault();
        setModal({ type: 'plot' });
      } else if (!isInput && matchesShortcut(e, sc.curveFit)) {
        e.preventDefault();
        setModal({ type: 'fit' });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preferences.shortcuts, redo, saveProject, undo]);

  const createQuickPlot = (chartType: GraphType, sheetIdOverride?: string, colIdsOverride?: string[]) => {
    const wb = activeWorkbook ?? project.workbooks[0];
    const sh = wb?.sheets.find((s) => s.id === (sheetIdOverride ?? wb.activeSheetId)) ?? wb?.sheets[0];
    if (!wb || !sh || sh.columns.length < 1) {
      setModal({ type: 'plot', chartType });
      return;
    }
    const xCol = sh.columns.find((c) => c.role === 'X' || c.role === 'Time') ?? sh.columns[0];
    const yCols = colIdsOverride?.length
      ? sh.columns.filter((c) => colIdsOverride.includes(c.id) && c.id !== xCol.id)
      : sh.columns.filter((c) => c.role === 'Y');
    const chosenYs = yCols.length ? yCols : sh.columns.filter((c) => c.id !== xCol.id).slice(0, 1);
    if (!chosenYs.length) {
      setModal({ type: 'plot', chartType });
      return;
    }
    const yErrCol = sh.columns.find((c) => c.role === 'Y Error');
    const g = createGraphTemplate(
      `${chosenYs[0].name} (${chartType})`,
      `${chosenYs[0].name} vs ${xCol.name}`,
      chartType,
      xCol.name,
      xCol.units,
      chosenYs[0].name,
      chosenYs[0].units,
    );
    const palette = STYLE_PRESETS.publication.palette;
    chosenYs.forEach((yc, i) => {
      const color = palette[i % palette.length];
      g.curves.push({
        id: `curve-${crypto.randomUUID().slice(0, 8)}`,
        name: yc.name,
        layerId: g.layers[0].id,
        chartType,
        workbookId: wb.id,
        sheetId: sh.id,
        xColId: xCol.id,
        yColId: yc.id,
        yErrColId: yErrCol?.id,
        color,
        lineWidth: 2,
        lineOpacity: 1,
        linePattern: chartType === 'scatter' ? 'none' : 'solid',
        symbol: chartType === 'scatter' || chartType === 'line_symbol' || chartType === 'error_bar' ? 'circle' : 'none',
        symbolSize: 4.5,
        symbolFill: color,
        symbolBorder: '#fff',
        symbolOpacity: 1,
        visible: true,
        order: i,
        errorBar: {
          mode: yErrCol ? 'column' : chartType === 'error_bar' ? 'stddev' : 'none',
          capSize: 4,
          lineWidth: 1.3,
        },
      });
    });
    addGraph(g);
    logConsole('success', `Generated ${chartType} plot '${g.name}'.`);
  };

  const handleExportWorkbookData = async (format: 'csv' | 'tsv' | 'xlsx' | 'json') => {
    const wb = activeWorkbook ?? project.workbooks[0];
    if (!wb) {
      logConsole('warn', 'No workbook available to export.');
      return;
    }
    try {
      const res = await callEngine<{ format: string; byteSize: number; base64: string }>('/api/v1/export/data', {
        format,
        sheets: wb.sheets,
      });
      const mimeMap: Record<string, string> = {
        csv: 'text/csv',
        tsv: 'text/tab-separated-values',
        json: 'application/json',
        xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      };
      const fileName = `${wb.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.${res.format}`;
      await saveExportedBinary(fileName, res.base64, mimeMap[res.format] || 'application/octet-stream', res.format);
      logConsole('success', `Exported workbook '${wb.name}' as ${res.format.toUpperCase()}.`);
    } catch (err) {
      logConsole('error', 'Data export failed', err instanceof Error ? err.message : String(err));
    }
  };

  const actions: RibbonActions = {
    newProject: () => newProject(),
    openProject: triggerOpenProject,
    saveProject: () => saveProject(false),
    saveProjectAs: () => saveProject(true),
    openWelcome: () => setModal({ type: 'welcome' }),
    openImportWizard: () => setModal({ type: 'import' }),
    newWorkbook: () => {
      const now = new Date().toISOString();
      const wbId = `wb-${crypto.randomUUID().slice(0, 8)}`;
      const wsId = `ws-${crypto.randomUUID().slice(0, 8)}`;
      addWorkbook({
        id: wbId,
        name: `Workbook ${project.workbooks.length + 1}`,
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
              { id: `col-${crypto.randomUUID().slice(0, 8)}`, name: 'X', description: '', units: '', role: 'X', dataType: 'float', width: 120, values: Array(25).fill(null) },
              { id: `col-${crypto.randomUUID().slice(0, 8)}`, name: 'Y', description: '', units: '', role: 'Y', dataType: 'float', width: 120, values: Array(25).fill(null) },
            ],
          },
        ],
      });
    },
    openTransformDialog: () => setModal({ type: 'math' }),
    createPlot: (ct) => createQuickPlot(ct as GraphType),
    openPlotWizard: () => setModal({ type: 'plot' }),
    openTemplates: () => setModal({ type: 'templates' }),
    openCurveFit: () => setModal({ type: 'fit' }),
    openPeakAnalyzer: () => setModal({ type: 'peaks' }),
    openMathAnalysis: () => setModal({ type: 'math' }),
    openFFTAnalyzer: () => setModal({ type: 'fft' }),
    openSignalAnalysis: () => setModal({ type: 'signal_adv' }),
    openAdvancedAnalytics: () => setModal({ type: 'adv_analytics' }),
    openBatchAnalysis: () => setModal({ type: 'batch' }),
    openCalculatorUnits: () => setModal({ type: 'calc_units' }),
    openNumericalSolver: (mode) => setModal({ type: 'numerical', mode }),
    openLabTemplates: () => setModal({ type: 'lab_templates' }),
    openDataExplorer: () => setModal({ type: 'explorer' }),
    openKnifeEdgeLab: () => setModal({ type: 'knife_edge' }),
    openUncertaintyCalc: () => setModal({ type: 'uncertainty' }),
    openStatsDialog: (testType) => setModal({ type: 'stats', testType }),
    newMatrix: () => {
      const now = new Date().toISOString();
      const size = 16;
      const data = Array.from({ length: size }, (_, r) =>
        Array.from({ length: size }, (_, c) => {
          const x = (c - size / 2) / 3;
          const y = (r - size / 2) / 3;
          return Number((10 * Math.exp(-0.5 * (x * x + y * y))).toFixed(3));
        }),
      );
      addMatrix({
        id: `mat-${crypto.randomUUID().slice(0, 8)}`,
        name: `Matrix ${project.matrices.length + 1}`,
        rows: size,
        cols: size,
        xMin: -2.5,
        xMax: 2.5,
        yMin: -2.5,
        yMax: 2.5,
        xUnits: 'mm',
        yUnits: 'mm',
        zUnits: 'a.u.',
        colormap: 'viridis',
        viewMode: 'heatmap',
        data,
        createdAt: now,
        updatedAt: now,
      });
    },
    plotMatrix: (mode) => {
      const mat = activeMatrix ?? project.matrices[0];
      if (!mat) {
        logConsole('warn', 'Create or load a 2D matrix first.');
        return;
      }
      const g = createGraphTemplate(`${mat.name} (${mode})`, `${mat.name} — ${mode}`, mode, 'X', mat.xUnits, 'Y', mat.yUnits);
      g.matrixId = mat.id;
      addGraph(g);
    },
    openImageImport: () => imageFileInputRef.current?.click(),
    openPlotDigitizer: () => {
      if (project.images[0]) {
        openDocument(project.images[0].id, 'image', project.images[0].name);
      } else {
        logConsole('info', 'Select a PNG/TIFF/JPG image to open the Graph Plot Digitizer.');
        imageFileInputRef.current?.click();
      }
    },
    newFigureStudio: () => {
      const now = new Date().toISOString();
      addFigure({
        id: `fig-${crypto.randomUUID().slice(0, 8)}`,
        name: `Figure ${project.figures.length + 1}`,
        width: 960,
        height: 660,
        backgroundColor: '#ffffff',
        items: [],
        createdAt: now,
        updatedAt: now,
      });
    },
    newWorkflow: () => {
      const wb = activeWorkbook ?? project.workbooks[0];
      const sh = wb?.sheets[0];
      const now = new Date().toISOString();
      addWorkflow({
        id: `wf-${crypto.randomUUID().slice(0, 8)}`,
        name: `Workflow ${(project.workflows?.length ?? 0) + 1}`,
        sourceWorkbookId: wb?.id ?? '',
        sourceSheetId: sh?.id ?? '',
        xColId: sh?.columns[0]?.id,
        yColId: sh?.columns[1]?.id ?? sh?.columns[0]?.id,
        steps: [
          { id: `step-${crypto.randomUUID().slice(0, 6)}`, kind: 'clean', title: 'Impute Missing & Deduplicate', params: { method: 'linear', removeDuplicates: true }, status: 'idle' },
          { id: `step-${crypto.randomUUID().slice(0, 6)}`, kind: 'transform', title: 'Signal Smooth (SavGol)', params: { operation: 'smooth', method: 'savgol', windowLength: 7 }, status: 'idle' },
          { id: `step-${crypto.randomUUID().slice(0, 6)}`, kind: 'stats', title: 'Statistical Diagnostics', params: { testType: 'descriptive' }, status: 'idle' },
          { id: `step-${crypto.randomUUID().slice(0, 6)}`, kind: 'plot', title: 'Create Output Plot', params: { chartType: 'line_symbol' }, status: 'idle' },
        ],
        createdAt: now,
        updatedAt: now,
      });
    },
    newReport: () => {
      addReport({
        id: `rep-${crypto.randomUUID().slice(0, 8)}`,
        name: `Lab Report ${project.reports.length + 1}`,
        markdown: `# ${project.name}\n\n## Objective\nDocument experimental setup, models, and validated conclusions.\n`,
        updatedAt: new Date().toISOString(),
      });
    },
    newScript: () => {
      addScript({
        id: `scr-${crypto.randomUUID().slice(0, 8)}`,
        name: `Automation ${project.scripts.length + 1}.py`,
        code: `# Graphora Studio Automation Script\nprint("Sheets:", project.list_sheets())\n`,
        lastLogs: [],
        updatedAt: new Date().toISOString(),
      });
    },
    saveCurrentAsTemplate: () => {
      const g = activeGraph ?? project.graphs[0];
      if (!g) {
        logConsole('warn', 'Open or create a graph before saving a style template.');
        return;
      }
      addTemplate({
        id: `tpl-${crypto.randomUUID().slice(0, 8)}`,
        name: `${g.name} Preset`,
        kind: 'graph',
        description: `Style preset captured from ${g.name}`,
        payload: { style: g.style, chartType: g.chartType },
        createdAt: new Date().toISOString(),
      });
    },
    toggleExplorer: () => setPreferences((p) => ({ ...p, showExplorer: !p.showExplorer })),
    toggleInspector: () => setPreferences((p) => ({ ...p, showInspector: !p.showInspector })),
    toggleBottomPanel: () => setPreferences((p) => ({ ...p, showBottomPanel: !p.showBottomPanel })),
    openSettings: () => setModal({ type: 'settings' }),
    openGraphExport: () => setModal({ type: 'export_graph' }),
    exportWorkbookData: handleExportWorkbookData,
  };

  const quickCommands = useMemo<QuickCommand[]>(
    () => [
      { id: 'cmd-import', label: 'Import Data (CSV / XLSX / JSON)', category: 'Data', run: actions.openImportWizard },
      { id: 'cmd-explore', label: 'Data Explorer & Compare Datasets', category: 'Data', run: actions.openDataExplorer },
      { id: 'cmd-calc', label: 'Scientific Symbolic Calculator & Unit Converter', category: 'Analysis', run: actions.openCalculatorUnits },
      { id: 'cmd-ode', label: 'Numerical ODE & Root / Optimization Solver', category: 'Simulation', run: () => actions.openNumericalSolver('ode') },
      { id: 'cmd-sweep', label: 'Parameter Sweep Simulation Lab', category: 'Simulation', run: () => actions.openNumericalSolver('sweep') },
      { id: 'cmd-wf', label: 'Visual Workflow Pipeline Builder', category: 'Tools', run: actions.newWorkflow },
      { id: 'cmd-labtpl', label: 'Experimental Research Lab Templates', category: 'Home', run: actions.openLabTemplates },
      { id: 'cmd-fit', label: 'Curve Fitting Engine', category: 'Analysis', run: actions.openCurveFit },
      { id: 'cmd-adv', label: 'Multiple Regression & Monte Carlo Simulation', category: 'Analysis', run: actions.openAdvancedAnalytics },
      { id: 'cmd-peaks', label: 'Peak Detection & FWHM', category: 'Analysis', run: actions.openPeakAnalyzer },
      { id: 'cmd-fft', label: 'FFT & Spectral Analysis', category: 'Analysis', run: actions.openFFTAnalyzer },
      { id: 'cmd-sig', label: 'Spectrogram, Bandstop & Cross-Correlation', category: 'Analysis', run: actions.openSignalAnalysis },
      { id: 'cmd-batch', label: 'Batch Analysis Runner', category: 'Analysis', run: actions.openBatchAnalysis },
      { id: 'cmd-ke', label: 'Knife-Edge Laser Beam Lab', category: 'Physics', run: actions.openKnifeEdgeLab },
      { id: 'cmd-stats', label: 'Statistical Hypothesis Tests', category: 'Statistics', run: () => actions.openStatsDialog('ttest_ind') },
      { id: 'cmd-plot', label: 'Graph Creation Wizard', category: 'Plot', run: actions.openPlotWizard },
      { id: 'cmd-tpl', label: 'Graph Templates & Presets', category: 'Plot', run: actions.openTemplates },
      { id: 'cmd-fig', label: 'Figure Composition Studio', category: 'Tools', run: actions.newFigureStudio },
      { id: 'cmd-export', label: 'Export Publication Graph (SVG/PDF/PNG)', category: 'Export', run: actions.openGraphExport },
      { id: 'cmd-samples', label: 'Sample Projects & Quick Start', category: 'Home', run: actions.openWelcome },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const activeTab = openTabs.find((t) => t.id === activeTabId) ?? null;

  return (
    <div className="app-shell">
      <input
        ref={projectFileInputRef}
        type="file"
        accept=".graphora,.json"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const reader = new FileReader();
          reader.onload = () => {
            try {
              loadProjectJson(String(reader.result || ''), f.name);
            } catch (err) {
              logConsole('error', 'Failed to parse project file', err instanceof Error ? err.message : String(err));
            }
          };
          reader.readAsText(f);
          e.target.value = '';
        }}
      />
      <input
        ref={imageFileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/tiff,image/bmp"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          const reader = new FileReader();
          reader.onload = async () => {
            try {
              const buf = new Uint8Array(reader.result as ArrayBuffer);
              let bin = '';
              for (let i = 0; i < buf.length; i += 1) bin += String.fromCharCode(buf[i]);
              const b64 = btoa(bin);
              const meta = await callEngine<{
                width: number;
                height: number;
                mode: string;
                dtype: string;
                channels: number;
                previewDataUrl: string;
              }>('/api/v1/image/inspect', { base64: b64 });
              const now = new Date().toISOString();
              addImage({
                id: `img-${crypto.randomUUID().slice(0, 8)}`,
                name: f.name,
                sourceBase64: b64,
                previewDataUrl: meta.previewDataUrl,
                width: meta.width,
                height: meta.height,
                mode: meta.mode,
                dtype: meta.dtype,
                channels: meta.channels,
                pixelsPerUnit: 1,
                unitName: 'px',
                rois: [],
                createdAt: now,
                updatedAt: now,
              });
              logConsole('success', `Loaded scientific image '${f.name}' (${meta.width}×${meta.height}).`);
            } catch (err) {
              logConsole('error', 'Image import failed', err instanceof Error ? err.message : String(err));
            }
          };
          reader.readAsArrayBuffer(f);
          e.target.value = '';
        }}
      />

      <TitleBar
        commands={quickCommands}
        onOpenSettings={() => setModal({ type: 'settings' })}
        onOpenCommandPalette={() => setModal({ type: 'command_palette' })}
        onTriggerOpenFile={triggerOpenProject}
      />

      <CommandRibbon
        activeSection={ribbonSection}
        onSelectSection={setRibbonSection}
        actions={actions}
      />

      {recoveryAvailable && (
        <div
          className="alert alert-warn"
          style={{
            margin: 0,
            borderRadius: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>
            Autosave recovery snapshot found for <strong>{recoveryAvailable.name}</strong> (saved{' '}
            {new Date(recoveryAvailable.savedAt).toLocaleString()}).
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-primary" style={{ height: 24 }} onClick={restoreRecovery}>
              Restore Snapshot
            </button>
            <button className="btn" style={{ height: 24 }} onClick={dismissRecovery}>
              Discard
            </button>
          </div>
        </div>
      )}

      <div className="workbench-body">
        <ProjectExplorer />

        <main className="center-column">
          <div className="doc-tabs-bar" role="tablist">
            {openTabs.map((tab) => (
              <div
                key={tab.id}
                role="tab"
                aria-selected={tab.id === activeTabId}
                className={`doc-tab ${tab.id === activeTabId ? 'active' : ''}`}
                onClick={() => {
                  setActiveTab(tab.id);
                  if (tab.kind === 'workbook') {
                    const wb = project.workbooks.find((w) => w.id === tab.docId);
                    if (wb) setSelectedObject({ kind: 'workbook', workbookId: wb.id, sheetId: wb.activeSheetId });
                  } else if (tab.kind === 'graph') setSelectedObject({ kind: 'graph', graphId: tab.docId });
                  else if (tab.kind === 'matrix') setSelectedObject({ kind: 'matrix', matrixId: tab.docId });
                  else if (tab.kind === 'image') setSelectedObject({ kind: 'image', imageId: tab.docId });
                  else if (tab.kind === 'figure') setSelectedObject({ kind: 'figure', figureId: tab.docId });
                }}
                style={{ cursor: 'pointer' }}
              >
                <span>{tab.title}</span>
                <button
                  className="icon-btn"
                  style={{ width: 18, height: 18 }}
                  aria-label={`Close ${tab.title}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(tab.id);
                  }}
                >
                  <X size={11} />
                </button>
              </div>
            ))}
          </div>

          <div className="doc-viewport">
            {!activeTab && (
              <div style={{ padding: 32, maxWidth: 640 }}>
                <h2 style={{ margin: '0 0 8px 0' }}>GRAPHORA STUDIO Scientific Workspace</h2>
                <p style={{ color: 'var(--text-secondary)', marginBottom: 16 }}>
                  Select a document from Project Explorer, import an experimental dataset, or open a verified sample project.
                </p>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button className="btn btn-primary" onClick={() => setModal({ type: 'import' })}>
                    Import Data
                  </button>
                  <button className="btn" onClick={() => setModal({ type: 'welcome' })}>
                    Load Sample Project
                  </button>
                  {project.workbooks[0] && (
                    <button
                      className="btn"
                      onClick={() => openDocument(project.workbooks[0].id, 'workbook', project.workbooks[0].name)}
                    >
                      Open {project.workbooks[0].name}
                    </button>
                  )}
                </div>
              </div>
            )}

            {activeTab?.kind === 'workbook' && (() => {
              const wb = project.workbooks.find((w) => w.id === activeTab.docId);
              return wb ? (
                <WorkbookView
                  workbook={wb}
                  onQuickPlot={(sheetId, colIds) => createQuickPlot('line_symbol', sheetId, colIds)}
                  onOpenTransform={() => setModal({ type: 'math' })}
                />
              ) : null;
            })()}

            {activeTab?.kind === 'graph' && (() => {
              const g = project.graphs.find((x) => x.id === activeTab.docId);
              return g ? (
                <GraphView
                  graph={g}
                  onOpenFit={() => setModal({ type: 'fit' })}
                  onOpenPeaks={() => setModal({ type: 'peaks' })}
                  onOpenExport={() => setModal({ type: 'export_graph' })}
                />
              ) : null;
            })()}

            {activeTab?.kind === 'matrix' && (() => {
              const m = project.matrices.find((x) => x.id === activeTab.docId);
              return m ? <MatrixView matrix={m} /> : null;
            })()}

            {activeTab?.kind === 'image' && (() => {
              const im = project.images.find((x) => x.id === activeTab.docId);
              return im ? <ImageAnalysisView imageDoc={im} /> : null;
            })()}

            {activeTab?.kind === 'figure' && (() => {
              const fig = project.figures.find((x) => x.id === activeTab.docId);
              return fig ? (
                <FigureStudioView figure={fig} onExportFigure={() => setModal({ type: 'export_graph' })} />
              ) : null;
            })()}

            {activeTab?.kind === 'analysis' && (() => {
              const res = project.analyses.find((x) => x.id === activeTab.docId);
              return res ? <AnalysisResultView doc={res} /> : null;
            })()}

            {activeTab?.kind === 'report' && (() => {
              const rep = project.reports.find((x) => x.id === activeTab.docId);
              return rep ? <ReportView report={rep} /> : null;
            })()}

            {activeTab?.kind === 'script' && (() => {
              const scr = project.scripts.find((x) => x.id === activeTab.docId);
              return scr ? <ScriptEditorView script={scr} /> : null;
            })()}

            {activeTab?.kind === 'workflow' && (() => {
              const wf = (project.workflows ?? []).find((x) => x.id === activeTab.docId);
              return wf ? <WorkflowView workflow={wf} /> : null;
            })()}
          </div>

          <BottomPanels />
        </main>

        <PropertiesInspector />
      </div>

      <footer className="status-bar">
        <span>GRAPHORA STUDIO v{project.appVersion} | Format v{project.formatVersion}</span>
        <span>
          Workbooks: {project.workbooks.length} | Graphs: {project.graphs.length} | History: {project.history.length}
        </span>
      </footer>

      {modal?.type === 'welcome' && (
        <WelcomeModal
          onClose={() => setModal(null)}
          onImport={() => setModal({ type: 'import' })}
          onOpenFile={triggerOpenProject}
        />
      )}
      {modal?.type === 'import' && <ImportWizardModal onClose={() => setModal(null)} />}
      {modal?.type === 'plot' && (
        <PlotWizardModal initialChartType={modal.chartType} onClose={() => setModal(null)} />
      )}
      {modal?.type === 'fit' && <FittingModal onClose={() => setModal(null)} />}
      {modal?.type === 'peaks' && <PeakAnalysisModal onClose={() => setModal(null)} />}
      {modal?.type === 'fft' && <FFTModal onClose={() => setModal(null)} />}
      {modal?.type === 'math' && <MathTransformModal onClose={() => setModal(null)} />}
      {modal?.type === 'stats' && (
        <StatisticsModal initialTest={modal.testType} onClose={() => setModal(null)} />
      )}
      {modal?.type === 'knife_edge' && <KnifeEdgeLabModal onClose={() => setModal(null)} />}
      {modal?.type === 'uncertainty' && <UncertaintyModal onClose={() => setModal(null)} />}
      {modal?.type === 'explorer' && (
        <DataExplorerModal
          onClose={() => setModal(null)}
          onCreateSuggestedPlot={(ct) => {
            setModal(null);
            createQuickPlot(ct);
          }}
        />
      )}
      {modal?.type === 'calc_units' && <CalculatorAndUnitsModal onClose={() => setModal(null)} />}
      {modal?.type === 'adv_analytics' && <AdvancedAnalyticsModal onClose={() => setModal(null)} />}
      {modal?.type === 'signal_adv' && <SignalAnalysisModal onClose={() => setModal(null)} />}
      {modal?.type === 'batch' && <BatchAnalysisModal onClose={() => setModal(null)} />}
      {modal?.type === 'templates' && <TemplatesModal onClose={() => setModal(null)} />}
      {modal?.type === 'lab_templates' && <ExperimentTemplatesModal onClose={() => setModal(null)} />}
      {modal?.type === 'numerical' && <NumericalSolverModal initialMode={modal.mode} onClose={() => setModal(null)} />}
      {modal?.type === 'command_palette' && <CommandPaletteModal commands={quickCommands} onClose={() => setModal(null)} />}
      {modal?.type === 'export_graph' && <ExportGraphModal onClose={() => setModal(null)} />}
      {modal?.type === 'settings' && <SettingsModal onClose={() => setModal(null)} />}
    </div>
  );
};

export const App: React.FC = () => (
  <AppProvider>
    <WorkbenchShell />
  </AppProvider>
);

export default App;
