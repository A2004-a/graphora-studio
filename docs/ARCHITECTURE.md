# GRAPHORA STUDIO — System Architecture

## 1. High-Level Architecture

GRAPHORA STUDIO uses a **three-tier desktop scientific workstation architecture**:

```text
+-------------------------------------------------------------------------+
|                    Tauri v2 Native Desktop Shell (Rust)                 |
|  - Native Windows window & menu integration                             |
|  - Native Open/Save/Export file dialogs                                 |
|  - Project (.graphora) file I/O, atomic writes, autosave & crash recovery|
|  - Scientific Engine sidecar process lifecycle & health monitoring      |
+------------------------------------+------------------------------------+
                                     | IPC (Tauri Commands / Local HTTP Bridge)
+------------------------------------v------------------------------------+
|              Frontend Workstation UI (React + TypeScript + Vite)        |
|  - Title Bar, Command Ribbon, Project Explorer, Document Tabs           |
|  - Virtualized Scientific Workbook + Formula Engine + Role Badges       |
|  - Interactive Graph Engine & Editor (Hybrid High-DPI Canvas + SVG)     |
|  - Properties Inspector, Bottom Console / History / Diagnostics Panels  |
|  - Figure Composition Studio, Matrix Viewer, Image ROI Inspector        |
|  - Analysis Wizards (Fitting, Peaks, FFT, Stats, Knife-Edge Beam Lab)   |
|  - Theme Engine (Light / Dark / System) & Persistent Settings           |
+------------------------------------+------------------------------------+
                                     | JSON-RPC / Local HTTP API (/api/v1/*)
+------------------------------------v------------------------------------+
|              Scientific Computation Kernel (Python 3.14)                |
|  - Importer: pandas + stdlib zipfile/lxml XLSX + delimiter/encoding     |
|  - Fitting: scipy.optimize.curve_fit / least_squares + sympy custom eq  |
|  - Peaks & Signal: scipy.signal (find_peaks, peak_widths, savgol, butter)|
|  - FFT: scipy.fft + Hann/Hamming/Blackman/Kaiser windowing              |
|  - Statistics: scipy.stats (t-test, ANOVA, chi2, MWU, Shapiro, normality)|
|  - Calculus & Math: numpy/scipy (derivative, cumulative/trapz, spline)  |
|  - Matrix & Image: numpy/contourpy/pillow/scipy.ndimage                 |
|  - Export: matplotlib (SVG, PDF, PNG, JPEG, TIFF) + xlsxwriter (XLSX)   |
+-------------------------------------------------------------------------+
```

## 2. Architectural Rationale

1. **Tauri v2 over Electron:** `rustc 1.100.0`, VS 2022 MSVC BuildTools, and Edge WebView2 `158.0.4370.33` are natively present. Tauri v2 produces a ~10-20 MB native Windows binary instead of bundling Chromium, with native file dialogs, OS window controls, and clean sidecar supervision.
2. **Python Scientific Kernel over Pure-JS Math Reimplementation:** `numpy 2.5.2`, `scipy 1.18.1`, `pandas 3.1.1`, `sympy 1.14.0`, `matplotlib 3.11.2`, `contourpy 1.4.0`, `pillow 12.3.0`, and `xlsxwriter 3.3.1` provide numerically stable LAPACK/MINPACK/QUADPACK implementations rather than fragile ad-hoc JS approximations.
3. **Fast Client-Side TypeScript Numerical Path:** Worksheet formula evaluation (`=A1*2 + SIN(B1)`), selection summary stats, live axis auto-ranging, LTTB point decimation for interactive 100k+ point panning, and interactive object dragging execute locally in TypeScript without round-trip UI lag.
4. **Unified Transport Contract:** Both the Tauri desktop runtime and the Vite development / Playwright E2E test harness invoke the **exact same Python Scientific Kernel** via a strongly typed JSON protocol (`src/services/engineClient.ts`), eliminating mock paths or split implementations.

## 3. Logical Module Separation

- `src/types/` — Canonical TypeScript schemas for `GraphoraProject`, `Workbook`, `Worksheet`, `Column`, `GraphDocument`, `GraphLayer`, `CurveSeries`, `AxisConfig`, `Annotation`, `MatrixDocument`, `ImageDocument`, `FigureDocument`, `AnalysisRecord`, `TemplatePreset`, `AppSettings`.
- `src/store/` — Undo/redo command-history-backed application state, document tabs, selection state, dirty tracking, autosave & recovery manager (`IndexedDB` / Tauri filesystem).
- `src/core/formula/` — Safe deterministic spreadsheet tokenizer, parser, AST evaluator, dependency graph & cycle detector, and scientific/statistical formula registry.
- `src/core/data/` — Client-side sorting, filtering, masking, derived column calculations, and quick descriptive stats.
- `src/core/graph/` — Interactive 2D/3D-projection/Polar/Ternary Canvas renderer, hit-testing geometry, tick & scale calculation (linear, log10, date, time, category), error bar bounds, and SVG scene serializer.
- `src/components/` — Modular UI shell: TitleBar, CommandRibbon, ProjectExplorer, DocumentWorkspace, WorkbookView (virtualized), GraphView + GraphEditor overlay, MatrixView, ImageAnalysisView, FigureStudioView, ReportView, PropertiesInspector, BottomPanels (Console, Results, History, Diagnostics, Script Editor), and modal/non-blocking wizards (Import Wizard, Fitting Dialog, Peak Analyzer, FFT Analyzer, Stats Dialog, Knife-Edge Lab, Export Dialog, Settings Dialog).
- `engine/graphora_engine/` — Pure Python scientific modules (`importer.py`, `fitting.py`, `peaks.py`, `fft_signal.py`, `calculus.py`, `statistics_engine.py`, `matrix_ops.py`, `image_ops.py`, `lab_physics.py`, `exporter.py`, `scripting.py`, `server.py`).
- `src-tauri/` — Native Windows desktop host (`main.rs`, `lib.rs`, project file I/O, autosave/recovery folder management, Python sidecar bridge, Windows file associations).

## 4. `.graphora` Project File Format

Projects serialize as structured, versioned UTF-8 JSON (or ZIP container `.graphora` when binary assets like scientific images are attached) containing:
- `manifest`: `formatVersion`, `appVersion`, `projectId`, `name`, `createdAt`, `updatedAt`, `checksum`
- `folders` & `treeOrder`: Project Explorer hierarchy
- `workbooks`: Sheets, columns (name, units, description, `role`, `dataType`, `values`, `formulas`, `mask`), column widths, row heights
- `graphs`: Layers, axes, linked axes, curves (bound by `workbookId`/`sheetId`/column IDs so data edits stay live), error bars, styles, annotations, fit overlays
- `matrices`: 2D numerical arrays, x/y coordinate ranges, units, display colormap/levels
- `images`: Embedded or referenced lossless image payload + spatial calibration (`pixelsPerUnit`, `unitName`) + ROIs
- `figures`: Multi-panel layouts placing live graph/image/text/shape items
- `analyses` & `history`: Provenance records (`operation`, `inputs`, `parameters`, `method`, `timestamp`, `outputs`, `diagnostics`)
- `scripts` & `reports`: Saved Python/workflow scripts and structured markdown/table reports
- `templates`: Saved reusable graph/style/figure presets
- `settings`: Project-level units, notation, and defaults
