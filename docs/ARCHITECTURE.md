# GRAPHORA STUDIO — System Architecture

Updated: 2026-11-26. Describes the three-tier desktop architecture, module boundaries, transport contract, `.graphora` storage container, and security model.

---

## 1. Three-Tier Desktop Architecture

```text
+-------------------------------------------------------------------------+
|                    Tauri v2 Native Desktop Shell (Rust)                 |
|  src-tauri/src/{main.rs,lib.rs}                                         |
|  - Native Windows window shell & OS open/save/export dialogs            |
|  - Atomic .graphora file I/O, binary export writes, crash recovery      |
|  - Scientific Kernel sidecar spawn, port discovery & lifecycle guard    |
+------------------------------------+------------------------------------+
                                     | IPC (Tauri invoke / 127.0.0.1 HTTP)
+------------------------------------v------------------------------------+
|              Frontend Workstation UI (React 18 + TypeScript + Vite)     |
|  - Shell: TitleBar (Ctrl+K Palette), CommandRibbon, ProjectExplorer,    |
|    Multi-tab Workspace, PropertiesInspector, BottomPanels               |
|  - Editors: Virtualized Workbook + Formula Engine, Canvas Graph Engine, |
|    Matrix View, Image ROI & Digitizer, Figure Studio, Visual Workflow,  |
|    Simulation Lab, Reports & Script Editor                              |
|  - Store: React Context + 40-snapshot Undo/Redo + Autosave + Provenance |
+------------------------------------+------------------------------------+
                                     | Typed JSON over HTTP /api/v1/* or stdio
+------------------------------------v------------------------------------+
|              Scientific Computation Kernel (Python 3.14)                |
|  engine/graphora_engine/                                                |
|  - Importer: CSV/TSV/TXT/DAT/ASC/XML/XLSX/JSON + batch multi-sheet     |
|  - Fitting & Regression: scipy.optimize, Multiple OLS, Huber, Ridge/Lasso|
|  - Peaks, Signal & FFT: scipy.signal, scipy.fft, STFT spectrogram       |
|  - Calculus & Numerical Lab: derivative, trapz, spline, ODE solve_ivp,  |
|    root finding, minimize, SymPy limits/Taylor/algebra/units            |
|  - Statistics & Physics: ANOVA, Kruskal, Kendall, PermTest, KS fit,     |
|    Bootstrap/Monte Carlo, Single/Dual-Axis Knife-Edge Beam Profiler     |
|  - Matrix & Image: numpy/linalg, contourpy, scipy.ndimage, PIL, Otsu,   |
|    Sobel/Canny, connected components, auto curve digitizer tracer       |
|  - Export: matplotlib (SVG/PDF/PNG/JPEG/TIFF), xlsxwriter, HTML/PDF rep |
+-------------------------------------------------------------------------+
```

---

## 2. Module Responsibilities

### Frontend (`src/`)
- `src/types/project.ts` — Canonical `.graphora` document schemas (`GraphoraProject`, `WorkbookDocument`, `GraphDocument`, `MatrixDocument`, `ImageDocument`, `FigureDocument`, `WorkflowDocument`, `AnalysisResultDoc`, `ReportDocument`, `ScriptDocument`, `AppPreferences`).
- `src/store/useAppStore.tsx` — Centralized state management, 40-snapshot undo/redo stack, project dirty tracking, recovery checkpoints, and engine health checks.
- `src/services/engineClient.ts` — Unified HTTP/stdio Tauri bridge guaranteeing both browser dev mode and packaged Tauri runtime execute the identical Python backend.
- `src/services/desktopStorage.ts` — Native Tauri save/open/binary export dialogs with clean browser fallback and `localStorage` preferences.
- `src/core/formula/` — Deterministic AST tokenizer/evaluator with cycle/domain guards (`=`, cell/range/column refs, scientific functions).
- `src/core/data/` — High-speed client-side data cleaning, sorting, range/text filtering, Find & Replace, duplicate removal, imputation, domain transforms, binning, and quick stats.
- `src/core/graph/` — LTTB point decimation, axis domain/tick math (linear, log10, date, time, category, minor ticks, SI/engineering formatting, axis breaks).
- `src/core/project/` — Serialization + SHA-256-like deterministic integrity hash, graph templates, and built-in scientific sample projects.
- `src/components/` — Modular React components cleanly separated by workspace domain (`layout/`, `workbook/`, `graph/`, `matrix/`, `image/`, `figure/`, `workflow/`, `documents/`, `modals/`).

### Python Scientific Kernel (`engine/graphora_engine/`)
- `server.py` — HTTP + stdio dispatcher exposing `/api/v1/*` routes cleanly with JSON `allow_nan=False` enforcement.
- `validation.py` — Finite float coercion, strictly paired non-NaN extraction, array length & bounds guards (`ValidationError` -> HTTP 400).
- `importer.py` — Delimiter/encoding/EU-decimal detection, `.xlsx` (`zipfile` + `ElementTree`), `.dat`/`.asc`, `.xml`, JSON, and batch ingest.
- `fitting.py`, `regression_advanced.py` — Nonlinear least squares (`curve_fit`/`least_squares`), SymPy custom formulas, Confidence/Prediction bands, Multiple OLS, Huber, Ridge/Lasso, Cook's Distance, Bootstrap, Monte Carlo.
- `peaks.py`, `fft_signal.py`, `signal_advanced.py` — Baseline subtraction (ALS/linear/min/poly), prominence/FWHM/area, windowing FFT, STFT, filters, autocorrelation, cross-correlation.
- `calculus.py`, `symbolic_math.py`, `numerical_lab.py`, `units.py` — Derivatives, integrals, splines, SymPy algebra/limits/Taylor, `solve_ivp` ODEs, `brentq` roots, `minimize`, dimensional SI conversions, parameter sweeps.
- `statistics_engine.py`, `data_explorer.py` — Descriptive stats (IQR, MAD, CV%, skew, kurtosis), t-tests, 1-way & 2-way ANOVA, Kruskal-Wallis, Mann-Whitney, Wilcoxon, Chi2, Pearson/Spearman/Kendall, Permutation test, KS distribution fit, Q-Q, dataset comparison.
- `lab_physics.py` — 1D & Dual-Axis X+Y Knife-Edge beam waist profiling, astigmatism, ellipticity, 2D Gaussian spot synthesis, SymPy uncertainty propagation.
- `matrix_ops.py`, `image_ops.py` — Matrix transforms & `numpy.linalg` (`det`, `inv`, `rank`, `eig`, `svd`, `solve`, binary ops), `contourpy`, image ROI & filtering (`median`, `sobel`, `canny`, `otsu`, `contrast`, `bg_sub`, connected-component particle counting), auto-curve digitizer tracing.
- `exporter.py`, `report_export.py` — High-DPI Matplotlib chart & SVG/PDF/raster renderer, multi-sheet XLSX/CSV/TSV/JSON writer, standalone HTML & wrapped PDF reports.
- `scripting.py` — Restricted AST sandbox executing automation pipelines against workbook snapshots.

---

## 3. `.graphora` File Format & Security Boundaries

- **Format:** Versioned UTF-8 JSON (`formatVersion: "1.0.0"`) containing `checksum` over payload body so file corruption is detected and warned on load. Backward-compatible defaults normalize optional collections (`workflows`, `templates`, `images`, `figures`, `reports`, `scripts`).
- **Security Rules:**
  - `scripting.py` parses ASTs before execution and forbids imports, dunder attribute traversal, `getattr`/`setattr`/`exec`/`eval`/`open`, and OS/network access.
  - All SymPy user equations parse strictly through explicit whitelists (`local_dict` + controlled `global_dict`) avoiding arbitrary code eval.
  - All server JSON serialization uses `allow_nan=False` after finite sanitization so `NaN`/`Infinity` never corrupt frontend parsing.
