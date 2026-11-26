import React, { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { QuickCommand } from './TitleBar';

interface Props {
  commands: QuickCommand[];
  onClose: () => void;
}

export const CommandPaletteModal: React.FC<Props> = ({ commands, onClose }) => {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) => c.label.toLowerCase().includes(q) || c.category.toLowerCase().includes(q),
    );
  }, [commands, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  const executeSelected = (idx: number) => {
    const cmd = filtered[idx];
    if (!cmd) return;
    onClose();
    cmd.run();
  };

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div
        className="modal-window"
        style={{ width: 560, maxWidth: '94vw', marginTop: '8vh', alignSelf: 'flex-start' }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="modal-header" style={{ gap: 8 }}>
          <Search size={15} />
          <input
            autoFocus
            aria-label="Command palette search"
            className="input"
            style={{ flex: 1, border: 'none', background: 'transparent', fontSize: 13.5 }}
            placeholder="Type any scientific tool, plot type, solver, or export action..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActiveIdx((i) => Math.min(filtered.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActiveIdx((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                executeSelected(activeIdx);
              }
            }}
          />
          <button className="icon-btn" onClick={onClose} title="Close (Esc)"><X size={15} /></button>
        </div>
        <div className="modal-body" style={{ padding: 6, maxHeight: 340, overflowY: 'auto' }}>
          {filtered.length === 0 ? (
            <div style={{ padding: 14, textAlign: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
              No matching commands found.
            </div>
          ) : (
            filtered.map((cmd, idx) => (
              <button
                key={cmd.id}
                onClick={() => executeSelected(idx)}
                style={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 12px',
                  border: 'none',
                  borderRadius: 5,
                  background: idx === activeIdx ? 'var(--bg-selected)' : 'transparent',
                  cursor: 'pointer',
                  textAlign: 'left',
                  color: 'var(--text-primary)',
                }}
              >
                <span style={{ fontSize: 12.5, fontWeight: idx === activeIdx ? 600 : 400 }}>{cmd.label}</span>
                <span className="badge">{cmd.category}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
