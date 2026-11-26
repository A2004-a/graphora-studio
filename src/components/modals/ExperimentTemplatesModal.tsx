import React from 'react';
import { FlaskConical, X } from 'lucide-react';
import { createEmptyProject, createGraphTemplate, STYLE_PRESETS } from '../../core/project/projectManager';
import { useAppStore } from '../../store/useAppStore';

interface Props {
  onClose: () => void;
}

interface LabTemplateSpec {
  id: 'optics_dual_beam' | 'rc_bode_circuit' | 'first_order_kinetics' | 'vector_streamflow';
  title: string;
  discipline: string;
  description: string;
}

const LAB_TEMPLATES: LabTemplateSpec[] = [
  {
    id: 'optics_dual_beam',
    title: 'Dual-Axis Optical Beam Ellipticity Lab',
    discipline: 'Laser Optics',
    description: 'Orthogonal X + Y knife-edge scan dataset ready for Dual-Axis Beam Ellipticity & 2D Fluence reconstruction.',
  },
  {
    id: 'rc_bode_circuit',
    title: 'RC Low-Pass Frequency Response (Bode)',
    discipline: 'Electronics',
    description: 'Log-frequency sweep (10 Hz - 100 kHz) with Gain (dB) and Phase Shift (deg) plotted as a Bode diagram.',
  },
  {
    id: 'first_order_kinetics',
    title: 'First-Order Chemical Reaction Kinetics',
    discipline: 'Physical Chemistry',
    description: 'Exponential reactant decay [A](t) with replicate uncertainty + pre-configured Clean -> Fit -> Plot Workflow.',
  },
  {
    id: 'vector_streamflow',
    title: '2D Potential Dipole Velocity Field (Streamlines)',
    discipline: 'Fluid Physics',
    description: 'Gridded (X, Y, U, V) rotational & source velocity vectors rendered directly on interactive Streamlines.',
  },
];

function erfApprox(x: number): number {
  const s = x >= 0 ? 1 : -1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t) * Math.exp(-ax * ax);
  return s * y;
}

export const ExperimentTemplatesModal: React.FC<Props> = ({ onClose }) => {
  const { loadProjectJson, logConsole } = useAppStore();

  const applyNewProject = (p: ReturnType<typeof createEmptyProject>) => {
    loadProjectJson(JSON.stringify(p), `${p.name}.graphora`);
  };

  const instantiateTemplate = (id: LabTemplateSpec['id']) => {
    const now = new Date().toISOString();
    if (id === 'optics_dual_beam') {
      const p = createEmptyProject('Lab: Dual-Axis Optical Beam Ellipticity');
      const wb = p.workbooks[0];
      const pos = Array.from({ length: 41 }, (_, i) => Number((-2 + i * 0.1).toFixed(3)));
      const px = pos.map((x) => Number((0.2 + 5.0 * (1 + erfApprox((Math.SQRT2 * x) / 0.85))).toFixed(4)));
      const py = pos.map((y) => Number((0.2 + 5.0 * (1 + erfApprox((Math.SQRT2 * (y - 0.15)) / 1.15))).toFixed(4)));
      wb.name = 'Dual Axis Beam Scan';
      wb.sheets[0].rowCount = pos.length;
      wb.sheets[0].columns = [
        { id: 'c-x', name: 'Pos_X', description: 'Stage X', units: 'mm', role: 'X', dataType: 'float', width: 110, values: pos },
        { id: 'c-px', name: 'Power_X', description: 'X Knife Power', units: 'mW', role: 'Y', dataType: 'float', width: 120, values: px },
        { id: 'c-y', name: 'Pos_Y', description: 'Stage Y', units: 'mm', role: 'X', dataType: 'float', width: 110, values: pos },
        { id: 'c-py', name: 'Power_Y', description: 'Y Knife Power', units: 'mW', role: 'Y', dataType: 'float', width: 120, values: py },
      ];
      const g = createGraphTemplate('X & Y Beam Profiles', 'Dual-Axis Knife-Edge Scans', 'line_symbol', 'Position', 'mm', 'Power', 'mW');
      g.curves.push(
        { id: 'cv-1', name: 'X Scan', layerId: g.layers[0].id, chartType: 'line_symbol', workbookId: wb.id, sheetId: wb.sheets[0].id, xColId: 'c-x', yColId: 'c-px', color: '#1d4ed8', lineWidth: 2, lineOpacity: 1, linePattern: 'solid', symbol: 'circle', symbolSize: 4, symbolFill: '#1d4ed8', symbolBorder: '#fff', symbolOpacity: 1, visible: true, order: 0, errorBar: { mode: 'none', capSize: 4, lineWidth: 1 } },
        { id: 'cv-2', name: 'Y Scan', layerId: g.layers[0].id, chartType: 'line_symbol', workbookId: wb.id, sheetId: wb.sheets[0].id, xColId: 'c-y', yColId: 'c-py', color: '#dc2626', lineWidth: 2, lineOpacity: 1, linePattern: 'solid', symbol: 'square', symbolSize: 4, symbolFill: '#dc2626', symbolBorder: '#fff', symbolOpacity: 1, visible: true, order: 1, errorBar: { mode: 'none', capSize: 4, lineWidth: 1 } },
      );
      p.graphs.push(g);
      applyNewProject(p);
    } else if (id === 'rc_bode_circuit') {
      const p = createEmptyProject('Lab: RC Filter Bode Response');
      const wb = p.workbooks[0];
      const fc = 1591.5; // R=1k, C=100nF
      const freqs = Array.from({ length: 35 }, (_, i) => Number(Math.pow(10, 1 + (i / 34) * 4).toFixed(2)));
      const magDb = freqs.map((f) => Number((-10 * Math.log10(1 + (f / fc) ** 2)).toFixed(3)));
      const phaseDeg = freqs.map((f) => Number((-(Math.atan(f / fc) * 180) / Math.PI).toFixed(2)));
      wb.name = 'RC Frequency Sweep';
      wb.sheets[0].rowCount = freqs.length;
      wb.sheets[0].columns = [
        { id: 'c-f', name: 'Frequency', description: 'AC excitation', units: 'Hz', role: 'Frequency', dataType: 'float', width: 120, values: freqs },
        { id: 'c-mag', name: 'Magnitude', description: 'Gain dB', units: 'dB', role: 'Y', dataType: 'float', width: 120, values: magDb },
        { id: 'c-ph', name: 'Phase', description: 'Phase lag', units: 'deg', role: 'Z', dataType: 'float', width: 120, values: phaseDeg },
      ];
      const g = createGraphTemplate('Bode Diagram', 'RC Low-Pass Magnitude & Phase', 'bode', 'Frequency', 'Hz', 'Gain', 'dB');
      g.axes[0].scale = 'log';
      g.curves.push({ id: 'cv-bode', name: 'H(jω)', layerId: g.layers[0].id, chartType: 'bode', workbookId: wb.id, sheetId: wb.sheets[0].id, xColId: 'c-f', yColId: 'c-mag', zColId: 'c-ph', color: '#1d4ed8', lineWidth: 2.2, lineOpacity: 1, linePattern: 'solid', symbol: 'none', symbolSize: 3, symbolFill: '#1d4ed8', symbolBorder: '#fff', symbolOpacity: 1, visible: true, order: 0, errorBar: { mode: 'none', capSize: 4, lineWidth: 1 } });
      p.graphs.push(g);
      applyNewProject(p);
    } else if (id === 'first_order_kinetics') {
      const p = createEmptyProject('Lab: First-Order Reaction Kinetics');
      const wb = p.workbooks[0];
      const ts = Array.from({ length: 30 }, (_, i) => i * 2);
      const conc = ts.map((t, idx) => Number((2.5 * Math.exp(-0.08 * t) + 0.03 * Math.sin(idx)).toFixed(4)));
      wb.name = 'Kinetics Decay';
      wb.sheets[0].rowCount = ts.length;
      wb.sheets[0].columns = [
        { id: 'c-t', name: 'Time', description: 'Reaction time', units: 'min', role: 'Time', dataType: 'float', width: 110, values: ts },
        { id: 'c-c', name: '[Reactant A]', description: 'Absorbance concentration', units: 'mM', role: 'Y', dataType: 'float', width: 130, values: conc },
      ];
      p.workflows = [
        {
          id: `wf-${crypto.randomUUID().slice(0, 6)}`,
          name: 'Kinetics Clean -> Decay Fit -> Plot',
          sourceWorkbookId: wb.id,
          sourceSheetId: wb.sheets[0].id,
          xColId: 'c-t',
          yColId: 'c-c',
          steps: [
            { id: 'st-1', kind: 'clean', title: 'Impute Missing & Deduplicate', params: { method: 'linear', removeDuplicates: true }, status: 'idle' },
            { id: 'st-2', kind: 'fit', title: 'Exponential Decay Fit', params: { modelId: 'exponential_decay' }, status: 'idle' },
            { id: 'st-3', kind: 'plot', title: 'Plot Concentration Profile', params: { chartType: 'line_symbol' }, status: 'idle' },
          ],
          createdAt: now,
          updatedAt: now,
        },
      ];
      applyNewProject(p);
    } else {
      const p = createEmptyProject('Lab: 2D Vortex Velocity Field');
      const wb = p.workbooks[0];
      const xs: number[] = [];
      const ys: number[] = [];
      const us: number[] = [];
      const vs: number[] = [];
      for (let r = -3; r <= 3; r += 1) {
        for (let c = -3; c <= 3; c += 1) {
          xs.push(c);
          ys.push(r);
          us.push(Number((-r - 0.15 * c).toFixed(3)));
          vs.push(Number((c - 0.15 * r).toFixed(3)));
        }
      }
      wb.name = 'Vortex Velocity Grid';
      wb.sheets[0].rowCount = xs.length;
      wb.sheets[0].columns = [
        { id: 'c-fx', name: 'X', description: 'Coord X', units: 'm', role: 'X', dataType: 'float', width: 95, values: xs },
        { id: 'c-fy', name: 'Y', description: 'Coord Y', units: 'm', role: 'Y', dataType: 'float', width: 95, values: ys },
        { id: 'c-fu', name: 'U', description: 'Vel X', units: 'm/s', role: 'X Error', dataType: 'float', width: 95, values: us },
        { id: 'c-fv', name: 'V', description: 'Vel Y', units: 'm/s', role: 'Y Error', dataType: 'float', width: 95, values: vs },
      ];
      const g = createGraphTemplate('Fluid Streamlines', '2D Vortex Streamlines', 'streamline', 'X', 'm', 'Y', 'm');
      g.curves.push({ id: 'cv-str', name: 'Velocity Field', layerId: g.layers[0].id, chartType: 'streamline', workbookId: wb.id, sheetId: wb.sheets[0].id, xColId: 'c-fx', yColId: 'c-fy', xErrColId: 'c-fu', yErrColId: 'c-fv', color: STYLE_PRESETS.publication.palette[0], lineWidth: 1.8, lineOpacity: 1, linePattern: 'solid', symbol: 'none', symbolSize: 3, symbolFill: '#1d4ed8', symbolBorder: '#fff', symbolOpacity: 1, visible: true, order: 0, errorBar: { mode: 'none', capSize: 4, lineWidth: 1 } });
      p.graphs.push(g);
      applyNewProject(p);
    }
    logConsole('success', `Loaded Experimental Lab template '${id}'.`);
    onClose();
  };

  return (
    <div className="modal-backdrop">
      <div className="modal-window wide">
        <div className="modal-header">
          <h3 className="modal-title"><FlaskConical size={16} style={{ verticalAlign: 'text-bottom', marginRight: 6 }} /> Experimental Research Lab Templates</h3>
          <button className="icon-btn" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          {LAB_TEMPLATES.map((tpl) => (
            <div key={tpl.id} style={{ padding: 14, border: '1px solid var(--border-subtle)', borderRadius: 6, background: 'var(--bg-surface)', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 10 }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <strong style={{ fontSize: 13 }}>{tpl.title}</strong>
                  <span className="badge">{tpl.discipline}</span>
                </div>
                <p style={{ margin: 0, fontSize: 12, color: 'var(--text-secondary)' }}>{tpl.description}</p>
              </div>
              <button className="btn btn-primary" onClick={() => instantiateTemplate(tpl.id)}>
                Launch Experiment Workspace
              </button>
            </div>
          ))}
        </div>
        <div className="modal-footer">
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
};
