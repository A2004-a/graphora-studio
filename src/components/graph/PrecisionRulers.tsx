import React from 'react';
import { convertLength, type LengthUnit } from '../../core/graph/editorEngine';
import type { WorkspaceGuide } from '../../types/project';

interface HorizontalRulerProps {
  widthPx: number;
  unit: LengthUnit;
  dpi?: number;
  offsetPx?: number;
  onAddGuide?: (posPx: number) => void;
}

export const HorizontalRuler: React.FC<HorizontalRulerProps> = ({
  widthPx,
  unit,
  dpi = 96,
  offsetPx = 0,
  onAddGuide,
}) => {
  const stepUnit = unit === 'in' ? 0.5 : unit === 'cm' ? 1 : unit === 'mm' ? 10 : 50;
  const stepPx = Math.max(20, convertLength(stepUnit, unit, 'px', dpi));
  const totalTicks = Math.ceil(widthPx / stepPx) + 1;

  return (
    <div
      title="Click horizontal ruler to add vertical guide"
      onClick={(e) => {
        if (!onAddGuide) return;
        const rect = e.currentTarget.getBoundingClientRect();
        onAddGuide(Math.round(e.clientX - rect.left - offsetPx));
      }}
      style={{
        height: 20,
        width: '100%',
        position: 'relative',
        background: 'var(--bg-panel)',
        borderBottom: '1px solid var(--border-subtle)',
        cursor: onAddGuide ? 'crosshair' : 'default',
        overflow: 'hidden',
        userSelect: 'none',
        flexShrink: 0,
      }}
    >
      <svg width={widthPx} height={20} style={{ display: 'block' }}>
        {Array.from({ length: totalTicks }, (_, i) => {
          const x = offsetPx + i * stepPx;
          if (x < 0 || x > widthPx) return null;
          const lbl = Number((i * stepUnit).toPrecision(3));
          return (
            <g key={i}>
              <line x1={x} y1={10} x2={x} y2={20} stroke="var(--text-muted)" strokeWidth={1} />
              <line x1={x + stepPx / 2} y1={15} x2={x + stepPx / 2} y2={20} stroke="var(--border-strong)" strokeWidth={0.8} />
              <text x={x + 3} y={9} fontSize={9} fill="var(--text-muted)" fontFamily="monospace">
                {lbl}{i === 0 ? unit : ''}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

interface VerticalRulerProps {
  heightPx: number;
  unit: LengthUnit;
  dpi?: number;
  offsetPx?: number;
  onAddGuide?: (posPx: number) => void;
}

export const VerticalRuler: React.FC<VerticalRulerProps> = ({
  heightPx,
  unit,
  dpi = 96,
  offsetPx = 0,
  onAddGuide,
}) => {
  const stepUnit = unit === 'in' ? 0.5 : unit === 'cm' ? 1 : unit === 'mm' ? 10 : 50;
  const stepPx = Math.max(20, convertLength(stepUnit, unit, 'px', dpi));
  const totalTicks = Math.ceil(heightPx / stepPx) + 1;

  return (
    <div
      title="Click vertical ruler to add horizontal guide"
      onClick={(e) => {
        if (!onAddGuide) return;
        const rect = e.currentTarget.getBoundingClientRect();
        onAddGuide(Math.round(e.clientY - rect.top - offsetPx));
      }}
      style={{
        width: 22,
        height: '100%',
        position: 'relative',
        background: 'var(--bg-panel)',
        borderRight: '1px solid var(--border-subtle)',
        cursor: onAddGuide ? 'crosshair' : 'default',
        overflow: 'hidden',
        userSelect: 'none',
        flexShrink: 0,
      }}
    >
      <svg width={22} height={heightPx} style={{ display: 'block' }}>
        {Array.from({ length: totalTicks }, (_, i) => {
          const y = offsetPx + i * stepPx;
          if (y < 0 || y > heightPx) return null;
          const lbl = Number((i * stepUnit).toPrecision(3));
          return (
            <g key={i}>
              <line x1={12} y1={y} x2={22} y2={y} stroke="var(--text-muted)" strokeWidth={1} />
              <line x1={16} y1={y + stepPx / 2} x2={22} y2={y + stepPx / 2} stroke="var(--border-strong)" strokeWidth={0.8} />
              <text
                x={9}
                y={y + 3}
                fontSize={8.5}
                fill="var(--text-muted)"
                fontFamily="monospace"
                transform={`rotate(-90 9 ${y + 3})`}
                textAnchor="end"
              >
                {lbl}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

interface GuideLinesOverlayProps {
  guides: WorkspaceGuide[];
  widthPx: number;
  heightPx: number;
  onRemoveGuide?: (id: string) => void;
  onToggleLockGuide?: (id: string) => void;
}

export const GuideLinesOverlay: React.FC<GuideLinesOverlayProps> = ({
  guides,
  widthPx,
  heightPx,
  onRemoveGuide,
}) => {
  if (!guides.length) return null;
  return (
    <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden', zIndex: 45 }}>
      {guides.map((g) =>
        g.orientation === 'v' ? (
          <div
            key={g.id}
            style={{
              position: 'absolute',
              left: g.position,
              top: 0,
              width: 1,
              height: heightPx,
              borderLeft: `1.5px dashed ${g.color || '#0284c7'}`,
              pointerEvents: 'auto',
              cursor: g.locked ? 'not-allowed' : 'ew-resize',
            }}
            onDoubleClick={() => {
              if (!g.locked && onRemoveGuide) onRemoveGuide(g.id);
            }}
            title={`Vertical guide @ ${g.position}px (double-click to remove)`}
          />
        ) : (
          <div
            key={g.id}
            style={{
              position: 'absolute',
              top: g.position,
              left: 0,
              height: 1,
              width: widthPx,
              borderTop: `1.5px dashed ${g.color || '#0284c7'}`,
              pointerEvents: 'auto',
              cursor: g.locked ? 'not-allowed' : 'ns-resize',
            }}
            onDoubleClick={() => {
              if (!g.locked && onRemoveGuide) onRemoveGuide(g.id);
            }}
            title={`Horizontal guide @ ${g.position}px (double-click to remove)`}
          />
        ),
      )}
    </div>
  );
};
