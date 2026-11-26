import React, { useEffect, useRef, useState } from 'react';
import { Circle, Crosshair, Minus, MousePointer, RotateCw, Ruler, Square } from 'lucide-react';
import type { ImageDocument, ImageROI } from '../../types/project';
import { createGraphTemplate } from '../../core/project/projectManager';
import { callEngine } from '../../services/engineClient';
import { useAppStore } from '../../store/useAppStore';

interface Props {
  imageDoc: ImageDocument;
}

export const ImageAnalysisView: React.FC<Props> = ({ imageDoc }) => {
  const { updateProject, addWorkbook, addGraph, appendHistory, logConsole } = useAppStore();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgObjRef = useRef<HTMLImageElement | null>(null);

  const [workspaceMode, setWorkspaceMode] = useState<'roi' | 'digitizer'>('roi');
  const [tool, setTool] = useState<'inspect' | 'line' | 'rectangle' | 'circle'>('rectangle');
  const [drawing, setDrawing] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [pixelProbe, setPixelProbe] = useState('');
  const [roiResult, setRoiResult] = useState<Record<string, unknown> | null>(imageDoc.lastStats ?? null);
  const [error, setError] = useState<string | null>(null);

  // Graph Image Digitizer state
  const [digStep, setDigStep] = useState<'x1' | 'x2' | 'y1' | 'y2' | 'points'>('x1');
  const [calPts, setCalPts] = useState<{
    x1?: { px: number; py: number };
    x2?: { px: number; py: number };
    y1?: { px: number; py: number };
    y2?: { px: number; py: number };
  }>({});
  const [calVals, setCalVals] = useState({ x1: 0, x2: 10, y1: 0, y2: 100, logX: false, logY: false });
  const [pickedPts, setPickedPts] = useState<{ px: number; py: number }[]>([]);

  const mutateImage = (fn: (im: ImageDocument) => ImageDocument) => {
    updateProject((p) => ({
      ...p,
      images: p.images.map((i) => (i.id === imageDoc.id ? fn(i) : i)),
    }));
  };

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      imgObjRef.current = img;
      drawCanvas();
    };
    img.src = imageDoc.previewDataUrl;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageDoc.previewDataUrl]);

  const drawCanvas = () => {
    const canvas = canvasRef.current;
    const img = imgObjRef.current;
    if (!canvas || !img) return;
    canvas.width = imageDoc.width;
    canvas.height = imageDoc.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);

    if (workspaceMode === 'roi') {
      for (const roi of imageDoc.rois) {
        ctx.save();
        ctx.strokeStyle = roi.color || '#38bdf8';
        ctx.lineWidth = 2;
        if (roi.type === 'rectangle' && roi.x !== undefined && roi.y !== undefined && roi.width && roi.height) {
          ctx.strokeRect(roi.x, roi.y, roi.width, roi.height);
        } else if (roi.type === 'circle' && roi.cx !== undefined && roi.cy !== undefined && roi.radius) {
          ctx.beginPath();
          ctx.arc(roi.cx, roi.cy, roi.radius, 0, Math.PI * 2);
          ctx.stroke();
        } else if (roi.type === 'line' && roi.x1 !== undefined && roi.y1 !== undefined && roi.x2 !== undefined && roi.y2 !== undefined) {
          ctx.beginPath();
          ctx.moveTo(roi.x1, roi.y1);
          ctx.lineTo(roi.x2, roi.y2);
          ctx.stroke();
        }
        ctx.restore();
      }
      if (drawing) {
        ctx.save();
        ctx.strokeStyle = '#f59e0b';
        ctx.setLineDash([5, 4]);
        ctx.lineWidth = 2;
        if (tool === 'line') {
          ctx.beginPath();
          ctx.moveTo(drawing.x0, drawing.y0);
          ctx.lineTo(drawing.x1, drawing.y1);
          ctx.stroke();
        } else if (tool === 'rectangle') {
          ctx.strokeRect(
            Math.min(drawing.x0, drawing.x1),
            Math.min(drawing.y0, drawing.y1),
            Math.abs(drawing.x1 - drawing.x0),
            Math.abs(drawing.y1 - drawing.y0),
          );
        } else if (tool === 'circle') {
          const r = Math.hypot(drawing.x1 - drawing.x0, drawing.y1 - drawing.y0);
          ctx.beginPath();
          ctx.arc(drawing.x0, drawing.y0, r, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }
    } else {
      // Digitizer calibration & picked curve points overlay
      const entries: [string, { px: number; py: number } | undefined, string][] = [
        ['X1', calPts.x1, '#2563eb'],
        ['X2', calPts.x2, '#2563eb'],
        ['Y1', calPts.y1, '#059669'],
        ['Y2', calPts.y2, '#059669'],
      ];
      for (const [label, pt, color] of entries) {
        if (!pt) continue;
        ctx.save();
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(pt.px - 7, pt.py);
        ctx.lineTo(pt.px + 7, pt.py);
        ctx.moveTo(pt.px, pt.py - 7);
        ctx.lineTo(pt.px, pt.py + 7);
        ctx.stroke();
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText(label, pt.px + 6, pt.py - 6);
        ctx.restore();
      }
      pickedPts.forEach((pt, idx) => {
        ctx.save();
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.arc(pt.px, pt.py, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.font = '10px sans-serif';
        ctx.fillText(String(idx + 1), pt.px + 5, pt.py - 4);
        ctx.restore();
      });
    }
  };

  useEffect(() => {
    drawCanvas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageDoc.rois, imageDoc.width, imageDoc.height, drawing, workspaceMode, calPts, pickedPts]);

  const toImgCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const scaleX = imageDoc.width / Math.max(rect.width, 1);
    const scaleY = imageDoc.height / Math.max(rect.height, 1);
    return {
      x: Math.max(0, Math.min(imageDoc.width - 1, (e.clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(imageDoc.height - 1, (e.clientY - rect.top) * scaleY)),
    };
  };

  const evaluateROI = async (roi: ImageROI) => {
    setError(null);
    try {
      const res = await callEngine<Record<string, unknown>>('/api/v1/image/roi', {
        base64: imageDoc.sourceBase64,
        pixelsPerUnit: imageDoc.pixelsPerUnit,
        unitName: imageDoc.unitName,
        roi,
      });
      setRoiResult(res);
      mutateImage((im) => ({ ...im, rois: [...im.rois.slice(-9), roi], lastStats: res }));
      appendHistory({
        operation: `Image ROI (${roi.type})`,
        inputSummary: `${imageDoc.name} (${imageDoc.width}x${imageDoc.height})`,
        parameters: { pixelsPerUnit: imageDoc.pixelsPerUnit, unitName: imageDoc.unitName },
        method: 'Pillow + Calibrated ROI Engine',
        resultSummary:
          res.mean !== undefined
            ? `Mean=${Number(res.mean).toPrecision(5)}`
            : `Line Length=${Number(res.lengthCalibrated ?? 0).toPrecision(4)} ${imageDoc.unitName}`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const runImageTransform = async (operation: string, extra: Record<string, unknown> = {}) => {
    setError(null);
    try {
      const res = await callEngine<{
        sourceBase64: string;
        previewDataUrl: string;
        width: number;
        height: number;
        mode: string;
        dtype: string;
      }>('/api/v1/image/process', { base64: imageDoc.sourceBase64, operation, ...extra });
      mutateImage((im) => ({
        ...im,
        sourceBase64: res.sourceBase64,
        previewDataUrl: res.previewDataUrl,
        width: res.width,
        height: res.height,
        mode: res.mode,
        dtype: res.dtype,
      }));
      logConsole('success', `Applied image processing '${operation}'.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const computeDigitizedPoints = (): { x: number; y: number }[] => {
    if (!calPts.x1 || !calPts.x2 || !calPts.y1 || !calPts.y2) return [];
    const dxPx = calPts.x2.px - calPts.x1.px;
    const dyPx = calPts.y2.py - calPts.y1.py;
    if (Math.abs(dxPx) < 1e-6 || Math.abs(dyPx) < 1e-6) return [];

    return pickedPts.map((pt) => {
      const fx = (pt.px - calPts.x1!.px) / dxPx;
      const fy = (pt.py - calPts.y1!.py) / dyPx;
      let xVal: number;
      if (calVals.logX && calVals.x1 > 0 && calVals.x2 > 0) {
        xVal = Math.pow(10, Math.log10(calVals.x1) + fx * (Math.log10(calVals.x2) - Math.log10(calVals.x1)));
      } else {
        xVal = calVals.x1 + fx * (calVals.x2 - calVals.x1);
      }
      let yVal: number;
      if (calVals.logY && calVals.y1 > 0 && calVals.y2 > 0) {
        yVal = Math.pow(10, Math.log10(calVals.y1) + fy * (Math.log10(calVals.y2) - Math.log10(calVals.y1)));
      } else {
        yVal = calVals.y1 + fy * (calVals.y2 - calVals.y1);
      }
      return { x: Number(xVal.toPrecision(6)), y: Number(yVal.toPrecision(6)) };
    });
  };

  const exportDigitizedToProject = () => {
    const pts = computeDigitizedPoints();
    if (!pts.length) {
      setError('Complete X1/X2/Y1/Y2 calibration and pick at least one point.');
      return;
    }
    const now = new Date().toISOString();
    const wbId = `wb-${crypto.randomUUID().slice(0, 8)}`;
    const wsId = `ws-${crypto.randomUUID().slice(0, 8)}`;
    addWorkbook({
      id: wbId,
      name: `${imageDoc.name} (Digitized)`,
      activeSheetId: wsId,
      createdAt: now,
      updatedAt: now,
      sheets: [
        {
          id: wsId,
          name: 'Digitized Curve',
          rowCount: pts.length,
          defaultRowHeight: 26,
          columns: [
            { id: 'c-x', name: 'Digitized_X', description: `Extracted from ${imageDoc.name}`, units: '', role: 'X', dataType: 'float', width: 130, values: pts.map((p) => p.x) },
            { id: 'c-y', name: 'Digitized_Y', description: `Extracted from ${imageDoc.name}`, units: '', role: 'Y', dataType: 'float', width: 130, values: pts.map((p) => p.y) },
          ],
        },
      ],
    });
    const g = createGraphTemplate(`${imageDoc.name} Digitized`, `Digitized Data — ${imageDoc.name}`, 'line_symbol', 'X', '', 'Y', '');
    g.curves.push({
      id: `c-${crypto.randomUUID().slice(0, 6)}`,
      name: 'Digitized Curve',
      layerId: g.layers[0].id,
      chartType: 'line_symbol',
      workbookId: wbId,
      sheetId: wsId,
      xColId: 'c-x',
      yColId: 'c-y',
      color: '#dc2626',
      lineWidth: 2,
      lineOpacity: 1,
      linePattern: 'solid',
      symbol: 'circle',
      symbolSize: 4.5,
      symbolFill: '#dc2626',
      symbolBorder: '#fff',
      symbolOpacity: 1,
      visible: true,
      order: 0,
      errorBar: { mode: 'none', capSize: 4, lineWidth: 1 },
    });
    addGraph(g);
    logConsole('success', `Extracted ${pts.length} calibrated points from '${imageDoc.name}'.`);
  };

  const plotLineProfile = () => {
    if (!roiResult || roiResult.roiType !== 'line') return;
    const dist = (roiResult.distance as number[]) || [];
    const intensity = (roiResult.intensity as number[]) || [];
    const now = new Date().toISOString();
    const wbId = `wb-${crypto.randomUUID().slice(0, 8)}`;
    const wsId = `ws-${crypto.randomUUID().slice(0, 8)}`;
    addWorkbook({
      id: wbId,
      name: `${imageDoc.name} Profile`,
      activeSheetId: wsId,
      createdAt: now,
      updatedAt: now,
      sheets: [
        {
          id: wsId,
          name: 'Line Profile',
          rowCount: dist.length,
          defaultRowHeight: 26,
          columns: [
            { id: 'c-d', name: 'Distance', description: 'Calibrated line distance', units: imageDoc.unitName, role: 'X', dataType: 'float', width: 120, values: dist },
            { id: 'c-i', name: 'Intensity', description: 'Pixel luminance', units: 'gray', role: 'Y', dataType: 'float', width: 120, values: intensity },
          ],
        },
      ],
    });
    const g = createGraphTemplate(`${imageDoc.name} Profile`, `Intensity Line Profile — ${imageDoc.name}`, 'line', 'Distance', imageDoc.unitName, 'Intensity', 'gray');
    g.curves.push({
      id: `c-${crypto.randomUUID().slice(0, 6)}`,
      name: 'Line Profile',
      layerId: g.layers[0].id,
      chartType: 'line',
      workbookId: wbId,
      sheetId: wsId,
      xColId: 'c-d',
      yColId: 'c-i',
      color: '#1d4ed8',
      lineWidth: 2,
      lineOpacity: 1,
      linePattern: 'solid',
      symbol: 'none',
      symbolSize: 4,
      symbolFill: '#1d4ed8',
      symbolBorder: '#fff',
      symbolOpacity: 1,
      visible: true,
      order: 0,
      errorBar: { mode: 'none', capSize: 4, lineWidth: 1 },
    });
    addGraph(g);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 10px',
          borderBottom: '1px solid var(--border-subtle)',
          background: 'var(--bg-panel)',
          flexWrap: 'wrap',
        }}
      >
        <button className={`btn ${workspaceMode === 'roi' ? 'btn-primary' : ''}`} onClick={() => setWorkspaceMode('roi')}>
          ROI & Processing
        </button>
        <button className={`btn ${workspaceMode === 'digitizer' ? 'btn-primary' : ''}`} onClick={() => setWorkspaceMode('digitizer')}>
          <Crosshair size={13} /> Plot Digitizer
        </button>

        {workspaceMode === 'roi' ? (
          <>
            <button className={`btn ${tool === 'inspect' ? 'btn-primary' : ''}`} onClick={() => setTool('inspect')}>
              <MousePointer size={13} /> Inspect
            </button>
            <button className={`btn ${tool === 'line' ? 'btn-primary' : ''}`} onClick={() => setTool('line')}>
              <Minus size={13} /> Line
            </button>
            <button className={`btn ${tool === 'rectangle' ? 'btn-primary' : ''}`} onClick={() => setTool('rectangle')}>
              <Square size={13} /> Rect ROI
            </button>
            <button className={`btn ${tool === 'circle' ? 'btn-primary' : ''}`} onClick={() => setTool('circle')}>
              <Circle size={13} /> Circle ROI
            </button>
            <button className="btn" onClick={() => runImageTransform('grayscale')}>Grayscale</button>
            <button className="btn" onClick={() => runImageTransform('rotate', { angle: 90 })}><RotateCw size={13} /> Rotate 90°</button>
            <button className="btn" onClick={() => runImageTransform('threshold')}>Threshold</button>
            <button className="btn" onClick={() => runImageTransform('otsu')}>Otsu</button>
            <button className="btn" onClick={() => runImageTransform('median', { kernelSize: 3 })}>Median</button>
            <button className="btn" onClick={() => runImageTransform('sobel')}>Sobel</button>
            <button className="btn" onClick={() => runImageTransform('canny')}>Canny</button>
            <button className="btn" onClick={() => runImageTransform('contrast_stretch')}>Stretch</button>
            <button className="btn" onClick={() => runImageTransform('background_subtract')}>Bg Sub</button>
            <button
              className="btn"
              onClick={async () => {
                setError(null);
                try {
                  const res = await callEngine<Record<string, unknown>>('/api/v1/image/particles', {
                    base64: imageDoc.sourceBase64,
                    pixelsPerUnit: imageDoc.pixelsPerUnit,
                    unitName: imageDoc.unitName,
                    minAreaPx: 4,
                  });
                  setRoiResult({ roiType: 'particles', ...res });
                  if (typeof res.previewDataUrl === 'string') {
                    mutateImage((im) => ({ ...im, previewDataUrl: res.previewDataUrl as string }));
                  }
                  logConsole('success', `Detected ${res.particleCount} particles via Otsu threshold.`);
                } catch (err) {
                  setError(err instanceof Error ? err.message : String(err));
                }
              }}
            >
              Particles
            </button>
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginLeft: 6 }}>
              <Ruler size={13} />
              <input
                className="input mono"
                style={{ width: 60, height: 24 }}
                type="number"
                step="0.1"
                value={imageDoc.pixelsPerUnit}
                onChange={(e) => mutateImage((im) => ({ ...im, pixelsPerUnit: Math.max(0.0001, Number(e.target.value) || 1) }))}
              />
              <span>px /</span>
              <input
                className="input"
                style={{ width: 50, height: 24 }}
                value={imageDoc.unitName}
                onChange={(e) => mutateImage((im) => ({ ...im, unitName: e.target.value || 'px' }))}
              />
            </div>
            {roiResult?.roiType === 'line' && (
              <button className="btn btn-primary" style={{ marginLeft: 'auto' }} onClick={plotLineProfile}>
                Plot Line Profile
              </button>
            )}
          </>
        ) : (
          <>
            {(['x1', 'x2', 'y1', 'y2', 'points'] as const).map((st) => (
              <button key={st} className={`btn ${digStep === st ? 'btn-primary' : ''}`} onClick={() => setDigStep(st)}>
                {st === 'points' ? `Pick Points (${pickedPts.length})` : `Calibrate ${st.toUpperCase()}`}
              </button>
            ))}
            <button className="btn" onClick={() => setPickedPts((prev) => prev.slice(0, -1))} disabled={!pickedPts.length}>Undo Point</button>
            <button className="btn" onClick={() => setPickedPts([])}>Clear Points</button>
            <button
              className="btn"
              onClick={async () => {
                setError(null);
                if (!calPts.x1 || !calPts.x2 || !calPts.y1 || !calPts.y2) {
                  setError('Calibrate X1, X2, Y1, and Y2 axis bounds first.');
                  return;
                }
                try {
                  const res = await callEngine<{ points: { px: number; py: number; x: number; y: number }[] }>(
                    '/api/v1/image/auto-digitize',
                    {
                      base64: imageDoc.sourceBase64,
                      p1: calPts.x1,
                      p2: calPts.x2,
                      p3: calPts.y1,
                      p4: calPts.y2,
                      x1Data: calVals.x1,
                      x2Data: calVals.x2,
                      y1Data: calVals.y1,
                      y2Data: calVals.y2,
                      samples: 50,
                    },
                  );
                  setPickedPts(res.points.map((p) => ({ px: p.px, py: p.py })));
                  logConsole('success', `Auto-traced ${res.points.length} curve points.`);
                } catch (err) {
                  setError(err instanceof Error ? err.message : String(err));
                }
              }}
            >
              Auto-Trace Curve
            </button>
            <button className="btn btn-primary" style={{ marginLeft: 'auto' }} onClick={exportDigitizedToProject}>
              Extract to Workbook & Plot
            </button>
          </>
        )}
      </div>

      {error && <div className="alert alert-error" style={{ margin: 8 }}>{error}</div>}

      <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '1fr 290px', minHeight: 0 }}>
        <div style={{ overflow: 'auto', padding: 12, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg-app)' }}>
          <canvas
            ref={canvasRef}
            onMouseDown={(e) => {
              const pt = toImgCoords(e);
              if (workspaceMode === 'digitizer') {
                if (digStep === 'points') setPickedPts((prev) => [...prev, { px: pt.x, py: pt.y }]);
                else {
                  setCalPts((prev) => ({ ...prev, [digStep]: { px: pt.x, py: pt.y } }));
                  const order: ('x1' | 'x2' | 'y1' | 'y2' | 'points')[] = ['x1', 'x2', 'y1', 'y2', 'points'];
                  setDigStep(order[Math.min(order.indexOf(digStep) + 1, 4)]);
                }
                return;
              }
              if (tool === 'inspect') return;
              setDrawing({ x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y });
            }}
            onMouseMove={(e) => {
              const pt = toImgCoords(e);
              const calX = (pt.x / imageDoc.pixelsPerUnit).toFixed(2);
              const calY = (pt.y / imageDoc.pixelsPerUnit).toFixed(2);
              setPixelProbe(`px=(${Math.round(pt.x)}, ${Math.round(pt.y)}) | ${calX}, ${calY} ${imageDoc.unitName}`);
              if (drawing) setDrawing((d) => (d ? { ...d, x1: pt.x, y1: pt.y } : null));
            }}
            onMouseUp={() => {
              if (!drawing || workspaceMode !== 'roi') return;
              const d = drawing;
              setDrawing(null);
              if (Math.hypot(d.x1 - d.x0, d.y1 - d.y0) < 3) return;
              if (tool === 'line') {
                evaluateROI({ id: `roi-${Date.now()}`, name: 'Line', type: 'line', color: '#38bdf8', x1: d.x0, y1: d.y0, x2: d.x1, y2: d.y1 });
              } else if (tool === 'rectangle') {
                evaluateROI({ id: `roi-${Date.now()}`, name: 'Rectangle', type: 'rectangle', color: '#22c55e', x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1), width: Math.abs(d.x1 - d.x0), height: Math.abs(d.y1 - d.y0) });
              } else if (tool === 'circle') {
                evaluateROI({ id: `roi-${Date.now()}`, name: 'Circle', type: 'circle', color: '#f59e0b', cx: d.x0, cy: d.y0, radius: Math.hypot(d.x1 - d.x0, d.y1 - d.y0) });
              }
            }}
            style={{ maxWidth: '100%', maxHeight: '100%', border: '1px solid var(--border-strong)', cursor: 'crosshair' }}
          />
        </div>

        <div style={{ borderLeft: '1px solid var(--border-subtle)', padding: 12, overflowY: 'auto', background: 'var(--bg-panel)' }}>
          <h4 className="prop-group-title">Image Properties</h4>
          <div className="mono" style={{ fontSize: 11.5, marginBottom: 12 }}>
            <div>Dimensions: {imageDoc.width} × {imageDoc.height} px</div>
            <div>Mode / Type: {imageDoc.mode} ({imageDoc.dtype})</div>
            {pixelProbe && <div style={{ marginTop: 4, color: 'var(--accent)' }}>{pixelProbe}</div>}
          </div>

          {workspaceMode === 'digitizer' ? (
            <div>
              <h4 className="prop-group-title">Axis Calibration Values</h4>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, marginBottom: 8 }}>
                <div><label className="prop-label">X1 Value</label><input className="input mono" type="number" value={calVals.x1} onChange={(e) => setCalVals((v) => ({ ...v, x1: Number(e.target.value) }))} /></div>
                <div><label className="prop-label">X2 Value</label><input className="input mono" type="number" value={calVals.x2} onChange={(e) => setCalVals((v) => ({ ...v, x2: Number(e.target.value) }))} /></div>
                <div><label className="prop-label">Y1 Value</label><input className="input mono" type="number" value={calVals.y1} onChange={(e) => setCalVals((v) => ({ ...v, y1: Number(e.target.value) }))} /></div>
                <div><label className="prop-label">Y2 Value</label><input className="input mono" type="number" value={calVals.y2} onChange={(e) => setCalVals((v) => ({ ...v, y2: Number(e.target.value) }))} /></div>
              </div>
              <label style={{ display: 'inline-flex', gap: 5, marginRight: 10 }}><input type="checkbox" checked={calVals.logX} onChange={(e) => setCalVals((v) => ({ ...v, logX: e.target.checked }))} /> Log X</label>
              <label style={{ display: 'inline-flex', gap: 5 }}><input type="checkbox" checked={calVals.logY} onChange={(e) => setCalVals((v) => ({ ...v, logY: e.target.checked }))} /> Log Y</label>
            </div>
          ) : !roiResult ? (
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Draw a Line, Rectangle, or Circle ROI to measure calibrated values.</div>
          ) : (
            <table className="sci-table mono">
              <tbody>
                {Object.entries(roiResult)
                  .filter(([k]) => !['distance', 'distancePx', 'intensity'].includes(k))
                  .map(([k, v]) => (
                    <tr key={k}>
                      <th>{k}</th>
                      <td>{typeof v === 'number' ? Number(v.toPrecision(6)) : String(v)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
