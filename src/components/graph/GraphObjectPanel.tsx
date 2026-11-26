import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Group,
  Layers,
  Lock,
  Plus,
  Search,
  Trash2,
  Ungroup,
  Unlock,
} from 'lucide-react';

export interface ObjectNode {
  id: string;
  name: string;
  category: string;
  visible: boolean;
  locked: boolean;
  layerId?: string;
  groupId?: string;
  zIndex?: number;
}

export interface LayerNode {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  isolated?: boolean;
  opacity: number;
  order: number;
}

interface Props {
  title: string;
  objects: ObjectNode[];
  layers: LayerNode[];
  selectedIds: string[];
  width?: number;
  onSelectObject: (id: string, additive: boolean) => void;
  onToggleVisible: (id: string) => void;
  onToggleLock: (id: string) => void;
  onRenameObject?: (id: string, name: string) => void;
  onDuplicateObject?: (id: string) => void;
  onDeleteObject?: (id: string) => void;
  onZOrder?: (action: 'front' | 'back' | 'forward' | 'backward') => void;
  onGroupSelected?: () => void;
  onUngroupSelected?: () => void;
  onAddLayer: () => void;
  onToggleLayerVisible: (layerId: string) => void;
  onToggleLayerLock: (layerId: string) => void;
  onToggleLayerIsolate?: (layerId: string) => void;
  onDeleteLayer?: (layerId: string) => void;
  onChangeLayerOpacity?: (layerId: string, opacity: number) => void;
  onMoveObjectToLayer?: (objId: string, layerId: string) => void;
}

export const GraphObjectPanel: React.FC<Props> = ({
  title,
  objects,
  layers,
  selectedIds,
  width = 235,
  onSelectObject,
  onToggleVisible,
  onToggleLock,
  onRenameObject,
  onDuplicateObject,
  onDeleteObject,
  onZOrder,
  onGroupSelected,
  onUngroupSelected,
  onAddLayer,
  onToggleLayerVisible,
  onToggleLayerLock,
  onToggleLayerIsolate,
  onDeleteLayer,
  onChangeLayerOpacity,
  onMoveObjectToLayer,
}) => {
  const [tab, setTab] = useState<'objects' | 'layers'>('objects');
  const [search, setSearch] = useState('');
  const [expandedCats, setExpandedCats] = useState<Record<string, boolean>>({});
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? objects.filter((o) => o.name.toLowerCase().includes(q) || o.category.toLowerCase().includes(q)) : objects;
  }, [objects, search]);

  const categories = useMemo(() => {
    const map = new Map<string, ObjectNode[]>();
    for (const o of filtered) {
      const list = map.get(o.category) ?? [];
      list.push(o);
      map.set(o.category, list);
    }
    return Array.from(map.entries());
  }, [filtered]);

  return (
    <div
      style={{
        width,
        borderRight: '1px solid var(--border-subtle)',
        background: 'var(--bg-panel)',
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        height: '100%',
        overflow: 'hidden',
      }}
    >
      <div style={{ display: 'flex', borderBottom: '1px solid var(--border-subtle)', background: 'var(--bg-surface)' }}>
        <button
          className="btn"
          style={{
            flex: 1,
            borderRadius: 0,
            border: 'none',
            borderBottom: tab === 'objects' ? '2px solid var(--accent)' : '2px solid transparent',
            fontWeight: tab === 'objects' ? 700 : 500,
          }}
          onClick={() => setTab('objects')}
        >
          Objects ({objects.length})
        </button>
        <button
          className="btn"
          style={{
            flex: 1,
            borderRadius: 0,
            border: 'none',
            borderBottom: tab === 'layers' ? '2px solid var(--accent)' : '2px solid transparent',
            fontWeight: tab === 'layers' ? 700 : 500,
          }}
          onClick={() => setTab('layers')}
        >
          <Layers size={12} /> Layers ({layers.length})
        </button>
      </div>

      {tab === 'objects' ? (
        <>
          <div style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-subtle)' }}>
            <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 4 }}>{title}</div>
            <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
              <Search size={12} style={{ position: 'absolute', left: 7, color: 'var(--text-muted)' }} />
              <input
                className="input"
                style={{ paddingLeft: 24, height: 24, fontSize: 11.5 }}
                placeholder="Filter objects..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            {(onZOrder || onGroupSelected) && (
              <div style={{ display: 'flex', gap: 3, flexWrap: 'wrap', marginTop: 6 }}>
                {onZOrder && (
                  <>
                    <button className="btn" style={{ height: 20, padding: '0 5px', fontSize: 10 }} onClick={() => onZOrder('front')} title="Bring to Front">Front</button>
                    <button className="btn" style={{ height: 20, padding: '0 5px', fontSize: 10 }} onClick={() => onZOrder('forward')} title="Bring Forward">Fwd</button>
                    <button className="btn" style={{ height: 20, padding: '0 5px', fontSize: 10 }} onClick={() => onZOrder('backward')} title="Send Backward">Bwd</button>
                    <button className="btn" style={{ height: 20, padding: '0 5px', fontSize: 10 }} onClick={() => onZOrder('back')} title="Send to Back">Back</button>
                  </>
                )}
                {onGroupSelected && (
                  <button className="btn" style={{ height: 20, padding: '0 5px', fontSize: 10 }} disabled={selectedIds.length < 2} onClick={onGroupSelected} title="Group Selected">
                    <Group size={10} /> Grp
                  </button>
                )}
                {onUngroupSelected && (
                  <button className="btn" style={{ height: 20, padding: '0 5px', fontSize: 10 }} disabled={!selectedIds.length} onClick={onUngroupSelected} title="Ungroup">
                    <Ungroup size={10} />
                  </button>
                )}
              </div>
            )}
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: '4px 6px' }}>
            {categories.map(([cat, list]) => {
              const open = expandedCats[cat] ?? true;
              return (
                <div key={cat} style={{ marginBottom: 4 }}>
                  <div
                    onClick={() => setExpandedCats((prev) => ({ ...prev, [cat]: !open }))}
                    style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', cursor: 'pointer', padding: '3px 2px' }}
                  >
                    {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                    <span>{cat}</span>
                    <span className="badge" style={{ marginLeft: 'auto', fontSize: 9.5 }}>{list.length}</span>
                  </div>
                  {open &&
                    list.map((obj) => {
                      const isSel = selectedIds.includes(obj.id);
                      return (
                        <div
                          key={obj.id}
                          onClick={(e) => onSelectObject(obj.id, e.shiftKey || e.ctrlKey || e.metaKey)}
                          onDoubleClick={() => {
                            if (!onRenameObject) return;
                            setRenamingId(obj.id);
                            setDraftName(obj.name);
                          }}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                            padding: '3px 5px',
                            marginLeft: 8,
                            borderRadius: 4,
                            background: isSel ? 'var(--bg-selected)' : 'transparent',
                            fontSize: 11.5,
                            cursor: 'pointer',
                            opacity: obj.visible ? 1 : 0.48,
                          }}
                        >
                          {renamingId === obj.id ? (
                            <input
                              autoFocus
                              className="input"
                              style={{ height: 20, fontSize: 11, flex: 1 }}
                              value={draftName}
                              onChange={(e) => setDraftName(e.target.value)}
                              onBlur={() => {
                                if (draftName.trim() && onRenameObject) onRenameObject(obj.id, draftName.trim());
                                setRenamingId(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  if (draftName.trim() && onRenameObject) onRenameObject(obj.id, draftName.trim());
                                  setRenamingId(null);
                                } else if (e.key === 'Escape') {
                                  setRenamingId(null);
                                }
                              }}
                            />
                          ) : (
                            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {obj.name}
                            </span>
                          )}
                          {obj.groupId && <span className="badge" style={{ fontSize: 8.5, padding: '0 3px' }}>G</span>}
                          <button
                            className="icon-btn"
                            style={{ width: 18, height: 18 }}
                            onClick={(e) => { e.stopPropagation(); onToggleVisible(obj.id); }}
                            title={obj.visible ? 'Hide object' : 'Show object'}
                          >
                            {obj.visible ? <Eye size={11} /> : <EyeOff size={11} />}
                          </button>
                          <button
                            className="icon-btn"
                            style={{ width: 18, height: 18 }}
                            onClick={(e) => { e.stopPropagation(); onToggleLock(obj.id); }}
                            title={obj.locked ? 'Unlock' : 'Lock'}
                          >
                            {obj.locked ? <Lock size={11} /> : <Unlock size={11} />}
                          </button>
                          {onDuplicateObject && (
                            <button
                              className="icon-btn"
                              style={{ width: 18, height: 18 }}
                              onClick={(e) => { e.stopPropagation(); onDuplicateObject(obj.id); }}
                              title="Duplicate"
                            >
                              <Copy size={10} />
                            </button>
                          )}
                          {onDeleteObject && (
                            <button
                              className="icon-btn"
                              style={{ width: 18, height: 18 }}
                              onClick={(e) => { e.stopPropagation(); onDeleteObject(obj.id); }}
                              title="Delete"
                            >
                              <Trash2 size={10} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                </div>
              );
            })}
          </div>
          {onMoveObjectToLayer && layers.length > 0 && selectedIds.length === 1 && (
            <div style={{ padding: '6px 8px', borderTop: '1px solid var(--border-subtle)', fontSize: 11 }}>
              <label className="prop-label">Assign Selected to Layer</label>
              <select
                className="select"
                style={{ height: 22, fontSize: 11 }}
                value={objects.find((o) => o.id === selectedIds[0])?.layerId ?? ''}
                onChange={(e) => onMoveObjectToLayer(selectedIds[0], e.target.value)}
              >
                <option value="">Default Layer</option>
                {layers.map((ly) => (
                  <option key={ly.id} value={ly.id}>{ly.name}</option>
                ))}
              </select>
            </div>
          )}
        </>
      ) : (
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div style={{ padding: '6px 8px', borderBottom: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 11, fontWeight: 700 }}>Render Layers</span>
            <button className="btn" style={{ height: 22, padding: '0 6px', fontSize: 11 }} onClick={onAddLayer}>
              <Plus size={11} /> Layer
            </button>
          </div>
          <div style={{ flex: 1, overflowY: 'auto', padding: 6 }}>
            {layers.map((ly) => (
              <div
                key={ly.id}
                style={{
                  padding: '6px 8px',
                  marginBottom: 6,
                  borderRadius: 5,
                  border: `1px solid ${ly.isolated ? 'var(--accent)' : 'var(--border-subtle)'}`,
                  background: 'var(--bg-surface)',
                  fontSize: 11.5,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                  <strong style={{ flex: 1 }}>{ly.name}</strong>
                  {onToggleLayerIsolate && (
                    <button
                      className={`btn ${ly.isolated ? 'btn-primary' : ''}`}
                      style={{ height: 18, padding: '0 4px', fontSize: 9.5 }}
                      onClick={() => onToggleLayerIsolate(ly.id)}
                      title="Isolate layer"
                    >
                      Iso
                    </button>
                  )}
                  <button className="icon-btn" style={{ width: 20, height: 20 }} onClick={() => onToggleLayerVisible(ly.id)} title="Visibility">
                    {ly.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                  </button>
                  <button className="icon-btn" style={{ width: 20, height: 20 }} onClick={() => onToggleLayerLock(ly.id)} title="Lock">
                    {ly.locked ? <Lock size={12} /> : <Unlock size={12} />}
                  </button>
                  {onDeleteLayer && layers.length > 1 && (
                    <button className="icon-btn" style={{ width: 20, height: 20 }} onClick={() => onDeleteLayer(ly.id)} title="Delete layer">
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
                {onChangeLayerOpacity && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, fontSize: 10.5, color: 'var(--text-muted)' }}>
                    <span>Opacity {Math.round(ly.opacity * 100)}%</span>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={ly.opacity}
                      onChange={(e) => onChangeLayerOpacity(ly.id, Number(e.target.value))}
                      style={{ flex: 1 }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
