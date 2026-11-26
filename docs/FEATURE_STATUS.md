# GRAPHORA STUDIO — Feature Status Matrix

Updated: 2026-11-26. Statuses strictly reflect executed tests and observed output.

| Feature | Status | Implementation | Testing | Issues |
|---|---|---|---|---|
| Audit & Documentation | Verified | `PRODUCT.md`, `docs/*.md` | Files verified on disk | None |
| Project System (`.graphora`, Checksum, Autosave, Recovery) | Verified | `projectManager.ts`, `desktopStorage.ts`, `src-tauri/src/lib.rs` | `core.test.ts` round-trip + tamper check + workflow normalization | Native Tauri save dialog manual runtime |
| Scientific Kernel (`engine/graphora_engine`) | Verified | `engine/graphora_engine/*.py` (21 modules incl. `numerical_lab.py`) | 19 Python `unittest` suites passing (`--self-test`) | None |
| Application Shell & Command Palette (`Ctrl+K`) | Verified | `TitleBar`, `CommandPaletteModal`, `CommandRibbon`, `ProjectExplorer`, `PropertiesInspector`, `BottomPanels`, `SettingsModal` | Playwright E2E Light/Dark theme, `Ctrl+K` palette, Explorer Workflows | None |
| Tauri v2 Windows Desktop Host (`src-tauri`) | Implemented | `src-tauri/src/lib.rs`, `tauri.conf.json`, `Cargo.toml` | `cargo clippy --offline -- -D warnings` (0 warnings) & `cargo build --offline` | Release installer + frozen Python sidecar remain for distribution |
| Scientific Workbook, Cleaning & Formula Engine | Verified | `WorkbookView.tsx`, `DataCleaningModal.tsx`, `dataEngine.ts`, `formulaEngine.ts` | Vitest (12 tests) + Playwright E2E formulas, Find/Replace/Impute Modal, Outliers | None |
| Multi-Format & Batch Data Importer | Verified | `importer.py`, `ImportWizardModal.tsx` | Python tests (CSV/EU/XLSX/ASC/XML/Batch) + Playwright CSV paste | Legacy `.xls` unsupported |
| Graph Engine, Axes & Interactive Editor | Verified | `GraphView.tsx`, `axisMath.ts`, `advancedPlots.ts`, `lttb.ts`, `exporter.py` | Vitest (`engineering` SI ticks, date/time, Pareto, P-P, Rose, RK2 Streamline) + Python SVG export across all chart types + Playwright Box Zoom, `Zoom Back`, Sec Y, SVG export | None |
| Curve Fitting, Regression & Simulation Lab | Verified | `fitting.py`, `regression_advanced.py`, `numerical_lab.py`, `FittingModal`, `NumericalSolverModal` | Python tests (95% fit CI/PI bands, Ridge, Brentq, Minimize, `solve_ivp`, Sweeps) + Playwright 3-peak Gaussian, Multiple OLS, Monte Carlo, ODE Solver | None |
| Peak, FFT & Signal Processing | Verified | `peaks.py`, `fft_signal.py`, `signal_advanced.py`, `PeakAnalysisModal`, `FFTModal`, `SignalAnalysisModal` | Python FWHM/FFT/bandstop/STFT/xcorr tests + Playwright E2E | None |
| Statistical Analysis Engine | Verified | `statistics_engine.py`, `StatisticsModal` | Python tests (Descriptive + MAD/CV%, t-tests, 1-way & 2-way ANOVA, Kruskal, Kendall, Permutation, KS Dist Fit, Chi2, MWU, Wilcoxon) + Playwright E2E | None |
| SymPy Calculator & SI Units | Verified | `symbolic_math.py`, `units.py`, `CalculatorAndUnitsModal` | Python tests (diff/integrate/solve/limit/Taylor series/units) + Playwright E2E | None |
| Physics & Dual-Axis Knife-Edge Beam Lab | Verified | `lab_physics.py`, `KnifeEdgeLabModal` | Python 1D `erf` & Dual-Axis X+Y `ellipticity` + 2D matrix reconstruction + Playwright E2E | None |
| Matrix Linear Algebra & Plotting | Verified | `matrix_ops.py`, `MatrixView.tsx` | Python `det`/`solve`/`eigen`/`svd`/`matmul` + Playwright Matrix Transpose, Eigen & Heatmap E2E | None |
| Image Filtering, Particles & Plot Digitizer | Verified | `image_ops.py`, `ImageAnalysisView.tsx` | Python Otsu/Median/Sobel/Canny/Contrast/BgSub, Particle counting, Auto-Digitize + Playwright E2E | None |
| Visual Workflow Builder & Lab Templates | Verified | `WorkflowView.tsx`, `ExperimentTemplatesModal.tsx` | Playwright E2E Workflow Execution (`DONE` badges) & Experimental Lab instantiation | None |
| Figure Composition Studio, Reports & Scripting | Verified | `FigureStudioView.tsx`, `report_export.py`, `scripting.py`, `DocumentViews.tsx` | Python wrapped PDF/HTML reports & AST security tests + Playwright E2E | None |
