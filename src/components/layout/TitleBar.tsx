import React, { useMemo, useState } from 'react';
import {
  Activity,
  FolderOpen,
  Moon,
  Redo2,
  Save,
  Search,
  Settings,
  Sun,
  Monitor,
  Undo2,
} from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';

export interface QuickCommand {
  id: string;
  label: string;
  category: string;
  run: () => void;
}

interface Props {
  commands: QuickCommand[];
  onOpenSettings: () => void;
  onOpenCommandPalette: () => void;
  onTriggerOpenFile: () => void;
}

export const TitleBar: React.FC<Props> = ({
  commands,
  onOpenSettings,
  onOpenCommandPalette,
  onTriggerOpenFile,
}) => {
  const {
    project,
    dirty,
    canUndo,
    canRedo,
    undo,
    redo,
    saveProject,
    updateProject,
    preferences,
    setPreferences,
    engineOnline,
  } = useAppStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(project.name);

  const filteredCommands = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return commands.slice(0, 10);
    return commands.filter(
      (c) => c.label.toLowerCase().includes(q) || c.category.toLowerCase().includes(q),
    );
  }, [commands, searchQuery]);

  const cycleTheme = () => {
    const order = ['light', 'dark', 'system'] as const;
    const next = order[(order.indexOf(preferences.theme) + 1) % order.length];
    setPreferences((p) => ({ ...p, theme: next }));
  };

  return (
    <header className="title-bar">
      <div className="brand-cluster">
        <div className="brand-badge">
          <span className="brand-mark" aria-hidden="true">
            <Activity size={14} strokeWidth={2.5} />
          </span>
          <span>GRAPHORA STUDIO</span>
        </div>

        <div className="project-pill" title={project.filePath || 'Unsaved project'}>
          <span className={`save-dot ${dirty ? 'dirty' : ''}`} />
          {editingName ? (
            <input
              autoFocus
              className="input"
              style={{ height: 20, width: 170, padding: '0 4px' }}
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={() => {
                if (nameDraft.trim()) updateProject((p) => ({ ...p, name: nameDraft.trim() }));
                setEditingName(false);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (nameDraft.trim()) updateProject((p) => ({ ...p, name: nameDraft.trim() }));
                  setEditingName(false);
                } else if (e.key === 'Escape') {
                  setEditingName(false);
                }
              }}
            />
          ) : (
            <span
              onDoubleClick={() => {
                setNameDraft(project.name);
                setEditingName(true);
              }}
              style={{ cursor: 'text' }}
              title="Double-click to rename project"
            >
              {project.name}
              {dirty ? ' *' : ''}
            </span>
          )}
        </div>

        <button className="icon-btn" onClick={onTriggerOpenFile} title="Open project (Ctrl+O)">
          <FolderOpen size={15} />
        </button>
        <button className="icon-btn" onClick={() => saveProject(false)} title="Save project (Ctrl+S)">
          <Save size={15} />
        </button>
        <button className="icon-btn" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)">
          <Undo2 size={15} />
        </button>
        <button className="icon-btn" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Y)">
          <Redo2 size={15} />
        </button>
      </div>

      <div className="title-actions" style={{ position: 'relative' }}>
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            className="btn"
            style={{ height: 24, padding: '0 8px', fontSize: 11 }}
            onClick={onOpenCommandPalette}
            title="Open Command Palette (Ctrl+K)"
          >
            Ctrl+K
          </button>
          <Search
            size={13}
            style={{ position: 'absolute', left: 66, color: 'var(--text-muted)', pointerEvents: 'none' }}
          />
          <input
            aria-label="Search commands"
            className="command-search-input"
            placeholder="Search commands..."
            value={searchQuery}
            onFocus={() => setSearchOpen(true)}
            onBlur={() => setTimeout(() => setSearchOpen(false), 160)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setSearchOpen(true);
            }}
          />
          {searchOpen && filteredCommands.length > 0 && (
            <div
              style={{
                position: 'absolute',
                top: 30,
                right: 0,
                width: 280,
                maxHeight: 280,
                overflowY: 'auto',
                background: 'var(--bg-surface)',
                border: '1px solid var(--border-strong)',
                borderRadius: 6,
                boxShadow: 'var(--shadow-md)',
                zIndex: 900,
              }}
            >
              {filteredCommands.map((cmd) => (
                <button
                  key={cmd.id}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    cmd.run();
                    setSearchOpen(false);
                    setSearchQuery('');
                  }}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '6px 10px',
                    border: 'none',
                    background: 'transparent',
                    textAlign: 'left',
                  }}
                  className="tree-item"
                >
                  <span>{cmd.label}</span>
                  <span className="badge">{cmd.category}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <span
          className={`badge ${engineOnline === true ? 'badge-success' : engineOnline === false ? 'badge-danger' : 'badge-warn'}`}
          title="Python Scientific Kernel connection status"
        >
          {engineOnline === true ? 'Kernel Ready' : engineOnline === false ? 'Kernel Offline' : 'Checking...'}
        </span>

        <button
          className="icon-btn"
          onClick={cycleTheme}
          title={`Theme: ${preferences.theme} (click to switch)`}
        >
          {preferences.theme === 'light' ? (
            <Sun size={15} />
          ) : preferences.theme === 'dark' ? (
            <Moon size={15} />
          ) : (
            <Monitor size={15} />
          )}
        </button>

        <button
          className="icon-btn"
          onClick={() => setPreferences((p) => ({ ...p, showExplorer: !p.showExplorer }))}
          title="Toggle Project Explorer"
        >
          <span className="mono" style={{ fontSize: 10, fontWeight: 700 }}>
            EXP
          </span>
        </button>
        <button
          className="icon-btn"
          onClick={() => setPreferences((p) => ({ ...p, showInspector: !p.showInspector }))}
          title="Toggle Properties Inspector"
        >
          <span className="mono" style={{ fontSize: 10, fontWeight: 700 }}>
            PRP
          </span>
        </button>
        <button className="icon-btn" onClick={onOpenSettings} title="Application Settings">
          <Settings size={15} />
        </button>
      </div>
    </header>
  );
};
