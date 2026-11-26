import { invoke } from '@tauri-apps/api/core';
import { open, save } from '@tauri-apps/plugin-dialog';
import type { AppPreferences, GraphoraProject } from '../types/project';
import { deserializeProject, serializeProject } from '../core/project/projectManager';
import { isTauriRuntime } from './engineClient';

const PREFS_KEY = 'graphora_studio_preferences_v1';
const AUTOSAVE_KEY = 'graphora_studio_autosave_v1';

export const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'light',
  showExplorer: true,
  showInspector: true,
  showBottomPanel: true,
  bottomPanelHeight: 190,
  explorerWidth: 250,
  inspectorWidth: 290,
  importDefaultDelimiter: 'auto',
  importDefaultDecimal: 'auto',
  exportDefaultDpi: 300,
  exportDefaultFormat: 'svg',
  shortcuts: {
    save: 'Ctrl+S',
    open: 'Ctrl+O',
    undo: 'Ctrl+Z',
    redo: 'Ctrl+Y',
    importData: 'Ctrl+I',
    newPlot: 'Ctrl+G',
    curveFit: 'Ctrl+F',
  },
  recentProjects: [],
};

export function loadPreferences(): AppPreferences {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      shortcuts: { ...DEFAULT_PREFERENCES.shortcuts, ...(parsed.shortcuts || {}) },
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: AppPreferences): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export async function saveAutosaveSnapshot(project: GraphoraProject): Promise<void> {
  const json = serializeProject(project);
  try {
    localStorage.setItem(
      AUTOSAVE_KEY,
      JSON.stringify({ projectId: project.projectId, name: project.name, savedAt: new Date().toISOString(), json }),
    );
  } catch {
    // Fallback ignored if localStorage full
  }
  if (isTauriRuntime()) {
    try {
      await invoke('write_recovery_snapshot', { projectId: project.projectId, contents: json });
    } catch {
      // Non-fatal autosave background warning handled by caller if needed
    }
  }
}

export function loadAutosaveRecovery(): { name: string; savedAt: string; project: GraphoraProject } | null {
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return null;
    const envelope = JSON.parse(raw) as { name: string; savedAt: string; json: string };
    const { project } = deserializeProject(envelope.json);
    return { name: envelope.name, savedAt: envelope.savedAt, project };
  } catch {
    return null;
  }
}

export function clearAutosaveSnapshot(projectId?: string): void {
  try {
    localStorage.removeItem(AUTOSAVE_KEY);
  } catch {
    // ignore
  }
  if (isTauriRuntime() && projectId) {
    invoke('clear_recovery_snapshot', { projectId }).catch(() => {});
  }
}

export async function saveProjectToDisk(
  project: GraphoraProject,
  forceSaveAs = false,
): Promise<{ savedPath: string | null; downloaded: boolean }> {
  const json = serializeProject(project);

  if (isTauriRuntime()) {
    let targetPath = !forceSaveAs ? project.filePath ?? null : null;
    if (!targetPath) {
      const picked = await save({
        title: 'Save Graphora Studio Project',
        defaultPath: `${project.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.graphora`,
        filters: [{ name: 'Graphora Studio Project', extensions: ['graphora', 'json'] }],
      });
      if (!picked) return { savedPath: null, downloaded: false };
      targetPath = picked;
    }
    await invoke('save_project_file', { path: targetPath, contents: json });
    clearAutosaveSnapshot(project.projectId);
    return { savedPath: targetPath, downloaded: false };
  }

  // Browser/dev fallback: trigger lossless .graphora download
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${project.name.replace(/[^a-zA-Z0-9._-]/g, '_')}.graphora`;
  a.click();
  URL.revokeObjectURL(url);
  clearAutosaveSnapshot(project.projectId);
  return { savedPath: a.download, downloaded: true };
}

export async function openProjectFromDisk(): Promise<{
  project: GraphoraProject;
  filePath: string | null;
  warnings: string[];
} | null> {
  if (isTauriRuntime()) {
    const picked = await open({
      title: 'Open Graphora Studio Project',
      multiple: false,
      filters: [{ name: 'Graphora Studio Project', extensions: ['graphora', 'json'] }],
    });
    if (!picked || typeof picked !== 'string') return null;
    const raw = await invoke<string>('load_project_file', { path: picked });
    const { project, warnings } = deserializeProject(raw);
    return { project: { ...project, filePath: picked }, filePath: picked, warnings };
  }
  return null;
}

export async function saveExportedBinary(
  defaultFileName: string,
  base64Data: string,
  mimeType: string,
  extension: string,
): Promise<string | null> {
  if (isTauriRuntime()) {
    const target = await save({
      title: 'Export File',
      defaultPath: defaultFileName,
      filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
    });
    if (!target) return null;
    await invoke('write_binary_file', { path: target, base64Data });
    return target;
  }

  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = defaultFileName;
  a.click();
  URL.revokeObjectURL(url);
  return defaultFileName;
}
