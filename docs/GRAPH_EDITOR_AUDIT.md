# GRAPHORA STUDIO — Graph Editor & Vector Figure Composer Audit

**Audit Date:** 2026-11-26  
**Baseline Commit:** `286818a`  
**Audited Components:** `GraphView.tsx`, `FigureStudioView.tsx`, `PropertiesInspector.tsx`, `WorkspaceModals.tsx`, `axisMath.ts`, `projectManager.ts`, `project.ts`, `exporter.py`.

---

## 1. Existing Inspected Capabilities (Preserved)
- **Single-Graph Canvas (`GraphView.tsx`):** High-DPI canvas rendering 40+ chart families (Cartesian, Bar/Stacked/Grouped, ECDF, KDE, Q-Q, P-P, Pareto, Strip, Rose, Residuals, Bode, Nyquist, Streamline RK2, Vector Quiver, Polar/Radar/Ternary, Pie/Doughnut, Heatmap/Contour/Spectrogram, 3D Surface/Scatter/Line), LTTB decimation (`4,000 -> 2,500` pts without mutating source data), rubber-band Box Zoom, `Zoom Back` stack, draggable Legend, `Ref Line`/`Text`/`Arrow`/`Rect`/`Band` placement, point click inspection & Workbook sync.
- **Figure Studio (`FigureStudioView.tsx`):** Multi-panel placement of live linked graph SVG previews + panel labels `A, B, ...` + captions + uniform 2-column Auto-Grid rearrangement.
- **Properties Inspector (`PropertiesInspector.tsx`):** Context-sensitive editing of Graph style presets, Axis scale/range/ticks/minor gridlines/rotation/axis break, Curve colors/line patterns/symbols/error bars/secondary Y assignment, and Annotation text/color/lock/XY.
- **Publication Export Engine (`exporter.py`, `ExportGraphModal`):** Native Matplotlib export to SVG, PDF, PNG, JPEG, and TIFF for single graphs and multi-panel figures with DPI, width/height (inches), font scale, and transparent background.

---

## 2. Audited Gaps & Architectural Limitations

| Area | Current State | Specific Gaps Blocking Publication-Grade Editing |
|---|---|---|
| Workspace & Panels (Sec 1, 29) | Toolbar + canvas only | No left Object Explorer / Layer drawer inside Graph/Figure views; no horizontal/vertical rulers (`px`/`in`/`cm`/`mm`), draggable guides, snapping options, or workspace layout persistence |
| Canvas & Selection (Sec 2, 6, 7, 30) | Single-item drag for legend & annotation text/coords | Missing multi-selection (`Shift+Click` / marquee box), bounding-box resize & rotation handles, nudge via arrow keys, smart alignment guides, and object-specific right-click context menus |
| Object Explorer & Layers (Sec 4, 5, 9) | Top-level `ProjectExplorer` lists documents only | Missing object-level hierarchy (Figure -> Panels -> Layers -> Axes/Curves/Legend/Colorbar/Annotations/Shapes/Groups), visibility toggle, lock toggle, z-order controls (`Forward`/`Backward`/`Front`/`Back`), and grouping/ungrouping |
| Precision Alignment & Dimensions (Sec 3, 8, 28) | Pixel `width`/`height` only in Figure Studio | Missing physical units (`in`, `cm`, `mm`, `px`), DPI scaling, journal presets (Nature/Science/IEEE/A4/Letter), aspect lock, and `Align`/`Distribute`/`Match Size` tools |
| Multi-Panel & Linked Axes (Sec 10, 11) | Uniform 2-col Auto-Grid only | Missing 1/2/3/4/6/8/9 panel layout templates, resizable/bordered panels, and configurable Linked Axes (`X`, `Y`, `Both`) syncing range/zoom/pan across panels |
| Axes, Series, Error Bars, Legend, Colorbar & Rich Text (Sec 12–25) | Basic single color/line/symbol/legend | Missing `star`/`hexagon` symbols, curve baseline fill (`fillTo`), asymmetric error (`yErrLowColId`), extended legend Styling (columns, bg, border, title), Color Bar editor, Axis prefix/suffix/thousands/tick-dir/length/offset/color, Greek/Sub/Superscript rich math text, EPS export & Print Preview |
