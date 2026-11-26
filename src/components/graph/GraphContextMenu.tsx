import React, { useEffect } from 'react';

export interface ContextMenuItem {
  id: string;
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

interface Props {
  x: number;
  y: number;
  header?: string;
  items: ContextMenuItem[];
  onClose: () => void;
}

export const GraphContextMenu: React.FC<Props> = ({ x, y, header, items, onClose }) => {
  useEffect(() => {
    const close = () => onClose();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  if (!items.length) return null;

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: 'fixed',
        left: Math.min(window.innerWidth - 210, x),
        top: Math.min(window.innerHeight - items.length * 30 - 40, y),
        minWidth: 190,
        background: 'var(--bg-surface)',
        border: '1px solid var(--border-strong)',
        borderRadius: 6,
        boxShadow: 'var(--shadow-md)',
        padding: 4,
        zIndex: 1200,
      }}
    >
      {header && (
        <div
          style={{
            fontSize: 10.5,
            fontWeight: 700,
            color: 'var(--text-muted)',
            padding: '4px 8px',
            borderBottom: '1px solid var(--border-subtle)',
            marginBottom: 2,
          }}
        >
          {header}
        </div>
      )}
      {items.map((item) => (
        <button
          key={item.id}
          disabled={item.disabled}
          onClick={() => {
            item.onSelect();
            onClose();
          }}
          style={{
            width: '100%',
            display: 'block',
            textAlign: 'left',
            padding: '5px 10px',
            border: 'none',
            borderRadius: 4,
            background: 'transparent',
            color: item.danger ? 'var(--danger)' : 'var(--text-primary)',
            fontSize: 12,
            cursor: item.disabled ? 'not-allowed' : 'pointer',
            opacity: item.disabled ? 0.45 : 1,
          }}
          className="tree-item"
        >
          {item.label}
        </button>
      ))}
    </div>
  );
};
