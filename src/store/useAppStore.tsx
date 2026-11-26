import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AnalysisHistoryEntry,
  AnalysisResultDocument,
  AppPreferences,
  DocumentKind,
  FigureDocument,
  GraphDocument,
  GraphoraProject,
  ImageDocument,
  MatrixDocument,
  OpenTab,
  ReportDocument,
  ScriptDocument,
  TemplatePreset,
  WorkbookDocument,
  WorkflowDocument,
} from '../types/project';
import { createEmptyProject } from '../core/project/projectManager';
import { buildSampleProject, type SampleProjectId } from '../core/project/sampleProjects';
import {
  loadAutosaveRecovery,
  loadPreferences,
  openProjectFromDisk,
  saveAutosaveSnapshot,
  savePreferences,
  saveProjectToDisk,
} from '../services/desktopStorage';
import { callEngine } from '../services/engineClient';
import { deserializeProject } from '../core/project/projectManager';

export interface ConsoleEntry {
  id: string;
  level: 'info' | 'warn' | 'error' | 'success';
  timestamp: string;
  message: string;
  details?: string;
}

export type SelectedInspectorObject =
  | { kind: 'workbook'; workbookId: string; sheetId: string }
  | { kind: 'column'; workbookId: string; sheetId: string; columnId: string }
  | { kind: 'graph'; graphId: string }
  | { kind: 'curve'; graphId: string; curveId: string }
  | { kind: 'axis'; graphId: string; axisId: string }
  | { kind: 'annotation'; graphId: string; annotationId: string }
  | { kind: 'matrix'; matrixId: string }
  | { kind: 'image'; imageId: string }
  | { kind: 'figure'; figureId: string; itemId?: string }
  | null;

interface AppContextValue {
  project: GraphoraProject;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  preferences: AppPreferences;
  openTabs: OpenTab[];
  activeTabId: string | null;
  selectedObject: SelectedInspectorObject;
  consoleEntries: ConsoleEntry[];
  engineOnline: boolean | null;
  recoveryAvailable: { name: string; savedAt: string; project: GraphoraProject } | null;
  activeWorkbook: WorkbookDocument | undefined;
  activeGraph: GraphDocument | undefined;
  activeMatrix: MatrixDocument | undefined;

  updateProject: (updater: (prev: GraphoraProject) => GraphoraProject, recordUndo?: boolean) => void;
  undo: () => void;
  redo: () => void;
  setPreferences: (updater: (prev: AppPreferences) => AppPreferences) => void;
  openDocument: (docId: string, kind: DocumentKind, title: string) => void;
  closeTab: (tabId: string) => void;
  setActiveTab: (tabId: string) => void;
  setSelectedObject: (obj: SelectedInspectorObject) => void;
  logConsole: (level: ConsoleEntry['level'], message: string, details?: string) => void;
  appendHistory: (entry: Omit<AnalysisHistoryEntry, 'id' | 'timestamp'>) => void;
  newProject: (name?: string) => void;
  loadSample: (sampleId: SampleProjectId) => void;
  loadProjectJson: (rawJson: string, filePath?: string | null) => void;
  openNativeProject: () => Promise<void>;
  saveProject: (saveAs?: boolean) => Promise<void>;
  restoreRecovery: () => void;
  dismissRecovery: () => void;
  addAnalysisResult: (doc: Omit<AnalysisResultDocument, 'id' | 'createdAt'>) => AnalysisResultDocument;
  addGraph: (graph: GraphDocument) => void;
  addWorkbook: (wb: WorkbookDocument) => void;
  addMatrix: (mat: MatrixDocument) => void;
  addImage: (img: ImageDocument) => void;
  addFigure: (fig: FigureDocument) => void;
  addReport: (rep: ReportDocument) => void;
  addScript: (scr: ScriptDocument) => void;
  addWorkflow: (wf: WorkflowDocument) => void;
  addTemplate: (tpl: TemplatePreset) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

function firstTabForProject(proj: GraphoraProject): { tabs: OpenTab[]; active: string | null } {
  const tabs: OpenTab[] = [];
  if (proj.workbooks[0]) {
    tabs.push({ id: `tab-${proj.workbooks[0].id}`, docId: proj.workbooks[0].id, kind: 'workbook', title: proj.workbooks[0].name });
  }
  if (proj.graphs[0]) {
    tabs.push({ id: `tab-${proj.graphs[0].id}`, docId: proj.graphs[0].id, kind: 'graph', title: proj.graphs[0].name });
  }
  return { tabs, active: tabs[0]?.id ?? null };
}

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [project, setProject] = useState<GraphoraProject>(() => createEmptyProject('Untitled Experiment'));
  const [undoStack, setUndoStack] = useState<GraphoraProject[]>([]);
  const [redoStack, setRedoStack] = useState<GraphoraProject[]>([]);
  const [dirty, setDirty] = useState(false);
  const [preferences, setPrefsState] = useState<AppPreferences>(() => loadPreferences());
  const [openTabs, setOpenTabs] = useState<OpenTab[]>(() => firstTabForProject(project).tabs);
  const [activeTabId, setActiveTabId] = useState<string | null>(() => firstTabForProject(project).active);
  const [selectedObject, setSelectedObject] = useState<SelectedInspectorObject>(() => {
    const wb = project.workbooks[0];
    return wb ? { kind: 'workbook', workbookId: wb.id, sheetId: wb.activeSheetId } : null;
  });
  const [consoleEntries, setConsoleEntries] = useState<ConsoleEntry[]>([
    {
      id: 'boot-1',
      level: 'info',
      timestamp: new Date().toLocaleTimeString(),
      message: 'GRAPHORA STUDIO initialized. Ready for scientific data import, graphing, and computation.',
    },
  ]);
  const [engineOnline, setEngineOnline] = useState<boolean | null>(null);
  const [recoveryAvailable, setRecoveryAvailable] = useState<{
    name: string;
    savedAt: string;
    project: GraphoraProject;
  } | null>(() => loadAutosaveRecovery());

  const projectRef = useRef(project);
  projectRef.current = project;

  const logConsole = useCallback((level: ConsoleEntry['level'], message: string, details?: string) => {
    setConsoleEntries((prev) => [
      ...prev.slice(-199),
      {
        id: `log-${crypto.randomUUID().slice(0, 8)}`,
        level,
        timestamp: new Date().toLocaleTimeString(),
        message,
        details,
      },
    ]);
  }, []);

  // Theme application (Light / Dark / System)
  useEffect(() => {
    const applyTheme = () => {
      let resolved = preferences.theme;
      if (resolved === 'system') {
        resolved = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      }
      document.documentElement.setAttribute('data-theme', resolved);
    };
    applyTheme();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [preferences.theme]);

  // Engine health check (works in both Vite dev proxy and native Tauri runtime)
  useEffect(() => {
    let active = true;
    const ping = async () => {
      try {
        await callEngine('/api/v1/health');
        if (active) setEngineOnline(true);
      } catch {
        if (active) setEngineOnline(false);
      }
    };
    ping();
    const timer = window.setInterval(ping, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  // Autosave loop
  useEffect(() => {
    if (!project.settings.autosaveEnabled) return;
    const ms = Math.max(10, project.settings.autosaveIntervalSec) * 1000;
    const id = window.setInterval(() => {
      if (dirty) {
        saveAutosaveSnapshot(projectRef.current);
      }
    }, ms);
    return () => window.clearInterval(id);
  }, [dirty, project.settings.autosaveEnabled, project.settings.autosaveIntervalSec]);

  const setPreferences = useCallback((updater: (prev: AppPreferences) => AppPreferences) => {
    setPrefsState((prev) => {
      const next = updater(prev);
      savePreferences(next);
      return next;
    });
  }, []);

  const updateProject = useCallback(
    (updater: (prev: GraphoraProject) => GraphoraProject, recordUndo = true) => {
      setProject((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        if (recordUndo) {
          setUndoStack((u) => [...u.slice(-39), prev]);
          setRedoStack([]);
        }
        setDirty(true);
        return { ...next, updatedAt: new Date().toISOString() };
      });
    },
    [],
  );

  const undo = useCallback(() => {
    setUndoStack((u) => {
      if (!u.length) return u;
      const previous = u[u.length - 1];
      setRedoStack((r) => [...r, projectRef.current]);
      setProject(previous);
      setDirty(true);
      logConsole('info', 'Undo applied.');
      return u.slice(0, -1);
    });
  }, [logConsole]);

  const redo = useCallback(() => {
    setRedoStack((r) => {
      if (!r.length) return r;
      const next = r[r.length - 1];
      setUndoStack((u) => [...u, projectRef.current]);
      setProject(next);
      setDirty(true);
      logConsole('info', 'Redo applied.');
      return r.slice(0, -1);
    });
  }, [logConsole]);

  const openDocument = useCallback((docId: string, kind: DocumentKind, title: string) => {
    const tabId = `tab-${docId}`;
    setOpenTabs((prev) => {
      const exists = prev.find((t) => t.id === tabId);
      if (exists) {
        return prev.map((t) => (t.id === tabId ? { ...t, title } : t));
      }
      return [...prev, { id: tabId, docId, kind, title }];
    });
    setActiveTabId(tabId);
    if (kind === 'graph') setSelectedObject({ kind: 'graph', graphId: docId });
    else if (kind === 'matrix') setSelectedObject({ kind: 'matrix', matrixId: docId });
    else if (kind === 'image') setSelectedObject({ kind: 'image', imageId: docId });
    else if (kind === 'figure') setSelectedObject({ kind: 'figure', figureId: docId });
    else if (kind === 'workbook') {
      const wb = projectRef.current.workbooks.find((w) => w.id === docId);
      setSelectedObject({
        kind: 'workbook',
        workbookId: docId,
        sheetId: wb?.activeSheetId ?? '',
      });
    }
  }, []);

  const closeTab = useCallback((tabId: string) => {
    setOpenTabs((prev) => {
      const next = prev.filter((t) => t.id !== tabId);
      setActiveTabId((cur) => (cur === tabId ? next[next.length - 1]?.id ?? null : cur));
      return next;
    });
  }, []);

  const appendHistory = useCallback((entry: Omit<AnalysisHistoryEntry, 'id' | 'timestamp'>) => {
    const full: AnalysisHistoryEntry = {
      ...entry,
      id: `hist-${crypto.randomUUID().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
    };
    setProject((prev) => ({
      ...prev,
      history: [full, ...prev.history],
      updatedAt: new Date().toISOString(),
    }));
    setDirty(true);
  }, []);

  const applyLoadedProject = useCallback(
    (loaded: GraphoraProject) => {
      setProject(loaded);
      setUndoStack([]);
      setRedoStack([]);
      setDirty(false);
      const { tabs, active } = firstTabForProject(loaded);
      setOpenTabs(tabs);
      setActiveTabId(active);
      const wb = loaded.workbooks[0];
      setSelectedObject(wb ? { kind: 'workbook', workbookId: wb.id, sheetId: wb.activeSheetId } : null);
    },
    [],
  );

  const newProject = useCallback(
    (name?: string) => {
      const fresh = createEmptyProject(name);
      applyLoadedProject(fresh);
      logConsole('info', `Created new project '${fresh.name}'.`);
    },
    [applyLoadedProject, logConsole],
  );

  const loadSample = useCallback(
    (sampleId: SampleProjectId) => {
      const sample = buildSampleProject(sampleId);
      applyLoadedProject(sample);
      logConsole('success', `Loaded verified sample project '${sample.name}'.`);
    },
    [applyLoadedProject, logConsole],
  );

  const loadProjectJson = useCallback(
    (rawJson: string, filePath: string | null = null) => {
      const { project: parsed, warnings } = deserializeProject(rawJson);
      applyLoadedProject({ ...parsed, filePath });
      if (warnings.length) {
        logConsole('warn', `Loaded '${parsed.name}' with warnings`, warnings.join(' | '));
      } else {
        logConsole('success', `Opened project '${parsed.name}'.`);
      }
    },
    [applyLoadedProject, logConsole],
  );

  const openNativeProject = useCallback(async () => {
    try {
      const res = await openProjectFromDisk();
      if (!res) return;
      applyLoadedProject(res.project);
      if (res.filePath) {
        setPreferences((p) => ({
          ...p,
          recentProjects: [
            { name: res.project.name, path: res.filePath!, openedAt: new Date().toISOString() },
            ...p.recentProjects.filter((r) => r.path !== res.filePath).slice(0, 9),
          ],
        }));
      }
      logConsole('success', `Opened '${res.project.name}' from disk.`, res.warnings.join(' | ') || undefined);
    } catch (err) {
      logConsole('error', 'Failed to open project file', err instanceof Error ? err.message : String(err));
    }
  }, [applyLoadedProject, logConsole, setPreferences]);

  const saveProject = useCallback(
    async (saveAs = false) => {
      try {
        const res = await saveProjectToDisk(projectRef.current, saveAs);
        if (!res.savedPath) return;
        setProject((prev) => ({ ...prev, filePath: res.savedPath }));
        setDirty(false);
        logConsole('success', `Saved project to ${res.savedPath}`);
      } catch (err) {
        logConsole('error', 'Project save failed', err instanceof Error ? err.message : String(err));
      }
    },
    [logConsole],
  );

  const restoreRecovery = useCallback(() => {
    if (!recoveryAvailable) return;
    applyLoadedProject(recoveryAvailable.project);
    setDirty(true);
    setRecoveryAvailable(null);
    logConsole('warn', `Restored autosave snapshot for '${recoveryAvailable.name}'.`);
  }, [applyLoadedProject, logConsole, recoveryAvailable]);

  const dismissRecovery = useCallback(() => {
    setRecoveryAvailable(null);
  }, []);

  const addAnalysisResult = useCallback(
    (doc: Omit<AnalysisResultDocument, 'id' | 'createdAt'>): AnalysisResultDocument => {
      const full: AnalysisResultDocument = {
        ...doc,
        id: `res-${crypto.randomUUID().slice(0, 8)}`,
        createdAt: new Date().toISOString(),
      };
      updateProject((p) => ({ ...p, analyses: [full, ...p.analyses] }));
      openDocument(full.id, 'analysis', full.name);
      return full;
    },
    [openDocument, updateProject],
  );

  const addGraph = useCallback(
    (graph: GraphDocument) => {
      updateProject((p) => ({ ...p, graphs: [...p.graphs, graph] }));
      openDocument(graph.id, 'graph', graph.name);
    },
    [openDocument, updateProject],
  );

  const addWorkbook = useCallback(
    (wb: WorkbookDocument) => {
      updateProject((p) => ({ ...p, workbooks: [...p.workbooks, wb] }));
      openDocument(wb.id, 'workbook', wb.name);
      setSelectedObject({ kind: 'workbook', workbookId: wb.id, sheetId: wb.activeSheetId });
    },
    [openDocument, updateProject],
  );

  const addMatrix = useCallback(
    (mat: MatrixDocument) => {
      updateProject((p) => ({ ...p, matrices: [...p.matrices, mat] }));
      openDocument(mat.id, 'matrix', mat.name);
    },
    [openDocument, updateProject],
  );

  const addImage = useCallback(
    (img: ImageDocument) => {
      updateProject((p) => ({ ...p, images: [...p.images, img] }));
      openDocument(img.id, 'image', img.name);
    },
    [openDocument, updateProject],
  );

  const addFigure = useCallback(
    (fig: FigureDocument) => {
      updateProject((p) => ({ ...p, figures: [...p.figures, fig] }));
      openDocument(fig.id, 'figure', fig.name);
    },
    [openDocument, updateProject],
  );

  const addReport = useCallback(
    (rep: ReportDocument) => {
      updateProject((p) => ({ ...p, reports: [...p.reports, rep] }));
      openDocument(rep.id, 'report', rep.name);
    },
    [openDocument, updateProject],
  );

  const addScript = useCallback(
    (scr: ScriptDocument) => {
      updateProject((p) => ({ ...p, scripts: [...p.scripts, scr] }));
      openDocument(scr.id, 'script', scr.name);
    },
    [openDocument, updateProject],
  );

  const addWorkflow = useCallback(
    (wf: WorkflowDocument) => {
      updateProject((p) => ({ ...p, workflows: [...(p.workflows ?? []), wf] }));
      openDocument(wf.id, 'workflow', wf.name);
    },
    [openDocument, updateProject],
  );

  const addTemplate = useCallback(
    (tpl: TemplatePreset) => {
      updateProject((p) => ({ ...p, templates: [...p.templates, tpl] }));
      logConsole('success', `Saved template preset '${tpl.name}'.`);
    },
    [logConsole, updateProject],
  );

  const activeTab = openTabs.find((t) => t.id === activeTabId);
  const activeGraph =
    (activeTab?.kind === 'graph' ? project.graphs.find((g) => g.id === activeTab.docId) : undefined) ??
    project.graphs[0];
  const activeMatrix =
    (activeTab?.kind === 'matrix' ? project.matrices.find((m) => m.id === activeTab.docId) : undefined) ??
    project.matrices[0];
  const activeWorkbook =
    (activeTab?.kind === 'workbook'
      ? project.workbooks.find((w) => w.id === activeTab.docId)
      : activeTab?.kind === 'graph' && activeGraph?.curves[0]?.workbookId
        ? project.workbooks.find((w) => w.id === activeGraph.curves[0].workbookId)
        : undefined) ?? project.workbooks[0];

  const value = useMemo<AppContextValue>(
    () => ({
      project,
      dirty,
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,
      preferences,
      openTabs,
      activeTabId,
      selectedObject,
      consoleEntries,
      engineOnline,
      recoveryAvailable,
      activeWorkbook,
      activeGraph,
      activeMatrix,
      updateProject,
      undo,
      redo,
      setPreferences,
      openDocument,
      closeTab,
      setActiveTab: setActiveTabId,
      setSelectedObject,
      logConsole,
      appendHistory,
      newProject,
      loadSample,
      loadProjectJson,
      openNativeProject,
      saveProject,
      restoreRecovery,
      dismissRecovery,
      addAnalysisResult,
      addGraph,
      addWorkbook,
      addMatrix,
      addImage,
      addFigure,
      addReport,
      addScript,
      addWorkflow,
      addTemplate,
    }),
    [
      activeTabId,
      activeWorkbook,
      activeGraph,
      activeMatrix,
      addAnalysisResult,
      addFigure,
      addGraph,
      addImage,
      addMatrix,
      addReport,
      addScript,
      addWorkflow,
      addTemplate,
      addWorkbook,
      appendHistory,
      closeTab,
      consoleEntries,
      dirty,
      dismissRecovery,
      engineOnline,
      loadProjectJson,
      loadSample,
      logConsole,
      newProject,
      openDocument,
      openNativeProject,
      openTabs,
      preferences,
      project,
      recoveryAvailable,
      redo,
      redoStack.length,
      restoreRecovery,
      saveProject,
      selectedObject,
      setPreferences,
      undo,
      undoStack.length,
      updateProject,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export function useAppStore(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useAppStore must be used inside AppProvider');
  return ctx;
}
