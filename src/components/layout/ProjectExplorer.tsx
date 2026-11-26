import React, { useMemo, useState } from 'react';
import {
  BarChart2,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Cpu,
  Edit3,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  Grid,
  Image as ImageIcon,
  Layers,
  Sigma,
  Trash2,
} from 'lucide-react';
import type { DocumentKind } from '../../types/project';
import { useAppStore } from '../../store/useAppStore';

export const ProjectExplorer: React.FC = () => {
  const {
    project,
    preferences,
    openDocument,
    activeTabId,
    updateProject,
    logConsole,
  } = useAppStore();

  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const toggleSection = (key: string) =>
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));

  const q = query.trim().toLowerCase();

  const sections = useMemo(() => {
    const match = (name: string) => !q || name.toLowerCase().includes(q);
    return [
      {
        key: 'workbooks',
        label: 'Workbooks',
        kind: 'workbook' as DocumentKind,
        icon: <FileSpreadsheet size={13} />,
        items: project.workbooks.filter((w) => match(w.name)).map((w) => ({ id: w.id, name: w.name })),
      },
      {
        key: 'graphs',
        label: 'Graphs',
        kind: 'graph' as DocumentKind,
        icon: <BarChart2 size={13} />,
        items: project.graphs.filter((g) => match(g.name)).map((g) => ({ id: g.id, name: g.name })),
      },
      {
        key: 'matrices',
        label: 'Matrices',
        kind: 'matrix' as DocumentKind,
        icon: <Grid size={13} />,
        items: project.matrices.filter((m) => match(m.name)).map((m) => ({ id: m.id, name: m.name })),
      },
      {
        key: 'images',
        label: 'Images',
        kind: 'image' as DocumentKind,
        icon: <ImageIcon size={13} />,
        items: project.images.filter((im) => match(im.name)).map((im) => ({ id: im.id, name: im.name })),
      },
      {
        key: 'figures',
        label: 'Figures',
        kind: 'figure' as DocumentKind,
        icon: <Layers size={13} />,
        items: project.figures.filter((f) => match(f.name)).map((f) => ({ id: f.id, name: f.name })),
      },
      {
        key: 'analyses',
        label: 'Analysis Results',
        kind: 'analysis' as DocumentKind,
        icon: <Sigma size={13} />,
        items: project.analyses.filter((a) => match(a.name)).map((a) => ({ id: a.id, name: a.name })),
      },
      {
        key: 'reports',
        label: 'Reports',
        kind: 'report' as DocumentKind,
        icon: <FileText size={13} />,
        items: project.reports.filter((r) => match(r.name)).map((r) => ({ id: r.id, name: r.name })),
      },
      {
        key: 'scripts',
        label: 'Scripts',
        kind: 'script' as DocumentKind,
        icon: <Code2 size={13} />,
        items: project.scripts.filter((s) => match(s.name)).map((s) => ({ id: s.id, name: s.name })),
      },
      {
        key: 'workflows',
        label: 'Workflows',
        kind: 'workflow' as DocumentKind,
        icon: <Cpu size={13} />,
        items: (project.workflows ?? []).filter((w) => match(w.name)).map((w) => ({ id: w.id, name: w.name })),
      },
    ];
  }, [project, q]);

  const commitRename = (kind: DocumentKind, id: string, nextName: string) => {
    const trimmed = nextName.trim();
    if (!trimmed) {
      setRenamingId(null);
      return;
    }
    updateProject((p) => ({
      ...p,
      workbooks: kind === 'workbook' ? p.workbooks.map((x) => (x.id === id ? { ...x, name: trimmed } : x)) : p.workbooks,
      graphs: kind === 'graph' ? p.graphs.map((x) => (x.id === id ? { ...x, name: trimmed } : x)) : p.graphs,
      matrices: kind === 'matrix' ? p.matrices.map((x) => (x.id === id ? { ...x, name: trimmed } : x)) : p.matrices,
      images: kind === 'image' ? p.images.map((x) => (x.id === id ? { ...x, name: trimmed } : x)) : p.images,
      figures: kind === 'figure' ? p.figures.map((x) => (x.id === id ? { ...x, name: trimmed } : x)) : p.figures,
      analyses: kind === 'analysis' ? p.analyses.map((x) => (x.id === id ? { ...x, name: trimmed } : x)) : p.analyses,
      reports: kind === 'report' ? p.reports.map((x) => (x.id === id ? { ...x, name: trimmed } : x)) : p.reports,
      scripts: kind === 'script' ? p.scripts.map((x) => (x.id === id ? { ...x, name: trimmed } : x)) : p.scripts,
      workflows: kind === 'workflow' ? (p.workflows ?? []).map((x) => (x.id === id ? { ...x, name: trimmed } : x)) : p.workflows,
    }));
    setRenamingId(null);
  };

  const duplicateItem = (kind: DocumentKind, id: string) => {
    updateProject((p) => {
      const nid = `${kind}-${crypto.randomUUID().slice(0, 8)}`;
      if (kind === 'workbook') {
        const src = p.workbooks.find((x) => x.id === id);
        if (!src) return p;
        return { ...p, workbooks: [...p.workbooks, { ...structuredClone(src), id: nid, name: `${src.name} (Copy)` }] };
      }
      if (kind === 'graph') {
        const src = p.graphs.find((x) => x.id === id);
        if (!src) return p;
        return { ...p, graphs: [...p.graphs, { ...structuredClone(src), id: nid, name: `${src.name} (Copy)` }] };
      }
      if (kind === 'matrix') {
        const src = p.matrices.find((x) => x.id === id);
        if (!src) return p;
        return { ...p, matrices: [...p.matrices, { ...structuredClone(src), id: nid, name: `${src.name} (Copy)` }] };
      }
      return p;
    });
    logConsole('info', `Duplicated ${kind} item.`);
  };

  const deleteItem = (kind: DocumentKind, id: string) => {
    updateProject((p) => ({
      ...p,
      workbooks: kind === 'workbook' ? p.workbooks.filter((x) => x.id !== id) : p.workbooks,
      graphs: kind === 'graph' ? p.graphs.filter((x) => x.id !== id) : p.graphs,
      matrices: kind === 'matrix' ? p.matrices.filter((x) => x.id !== id) : p.matrices,
      images: kind === 'image' ? p.images.filter((x) => x.id !== id) : p.images,
      figures: kind === 'figure' ? p.figures.filter((x) => x.id !== id) : p.figures,
      analyses: kind === 'analysis' ? p.analyses.filter((x) => x.id !== id) : p.analyses,
      reports: kind === 'report' ? p.reports.filter((x) => x.id !== id) : p.reports,
      scripts: kind === 'script' ? p.scripts.filter((x) => x.id !== id) : p.scripts,
      workflows: kind === 'workflow' ? (p.workflows ?? []).filter((x) => x.id !== id) : p.workflows,
    }));
  };

  if (!preferences.showExplorer) return null;

  return (
    <aside className="side-pane" style={{ width: preferences.explorerWidth }}>
      <div className="pane-header">
        <span>Project Explorer</span>
        <button
          className="icon-btn"
          title="New folder"
          onClick={() =>
            updateProject((p) => ({
              ...p,
              folders: [
                ...p.folders,
                { id: `fld-${crypto.randomUUID().slice(0, 6)}`, name: `Folder ${p.folders.length + 1}`, expanded: true },
              ],
            }))
          }
        >
          <FolderPlus size={13} />
        </button>
      </div>
      <div style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-subtle)' }}>
        <input
          className="input"
          style={{ height: 25 }}
          placeholder="Search project objects..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      <div className="pane-scroll">
        {project.folders.length > 0 && (
          <div className="tree-section">
            <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', padding: '2px 6px' }}>
              Folders ({project.folders.length})
            </div>
            {project.folders.map((f) => (
              <div key={f.id} className="tree-item" style={{ paddingLeft: 10 }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.name}</span>
                <button
                  className="icon-btn"
                  style={{ width: 20, height: 20 }}
                  title={`Remove folder ${f.name}`}
                  onClick={() =>
                    updateProject((p) => ({
                      ...p,
                      folders: p.folders.filter((fld) => fld.id !== f.id),
                    }))
                  }
                >
                  <Trash2 size={11} />
                </button>
              </div>
            ))}
          </div>
        )}

        {sections.map((sec) => {
          const isCollapsed = collapsed[sec.key];
          return (
            <div key={sec.key} className="tree-section">
              <button className="tree-section-btn" onClick={() => toggleSection(sec.key)}>
                {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                {sec.icon}
                <span>
                  {sec.label} ({sec.items.length})
                </span>
              </button>
              {!isCollapsed &&
                sec.items.map((item) => {
                  const isActive = activeTabId === `tab-${item.id}`;
                  return (
                    <div
                      key={item.id}
                      className={`tree-item ${isActive ? 'active' : ''}`}
                      onClick={() => openDocument(item.id, sec.kind, item.name)}
                      style={{ cursor: 'pointer' }}
                    >
                      {renamingId === item.id ? (
                        <input
                          autoFocus
                          className="input"
                          style={{ height: 21, padding: '0 4px' }}
                          value={renameDraft}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onBlur={() => commitRename(sec.kind, item.id, renameDraft)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(sec.kind, item.id, renameDraft);
                            if (e.key === 'Escape') setRenamingId(null);
                          }}
                        />
                      ) : (
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.name}
                        </span>
                      )}
                      <span style={{ display: 'inline-flex', gap: 2, flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                        <button
                          className="icon-btn"
                          style={{ width: 20, height: 20 }}
                          title="Rename"
                          onClick={() => {
                            setRenamingId(item.id);
                            setRenameDraft(item.name);
                          }}
                        >
                          <Edit3 size={11} />
                        </button>
                        {(sec.kind === 'workbook' || sec.kind === 'graph' || sec.kind === 'matrix') && (
                          <button
                            className="icon-btn"
                            style={{ width: 20, height: 20 }}
                            title="Duplicate"
                            onClick={() => duplicateItem(sec.kind, item.id)}
                          >
                            <Copy size={11} />
                          </button>
                        )}
                        <button
                          className="icon-btn"
                          style={{ width: 20, height: 20 }}
                          title="Delete"
                          onClick={() => deleteItem(sec.kind, item.id)}
                        >
                          <Trash2 size={11} />
                        </button>
                      </span>
                    </div>
                  );
                })}
            </div>
          );
        })}

        {project.templates.length > 0 && (
          <div className="tree-section">
            <div className="tree-section-btn">Templates ({project.templates.length})</div>
            {project.templates.map((t) => (
              <div key={t.id} className="tree-item">
                <span>{t.name}</span>
                <span className="badge">{t.kind}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
};
