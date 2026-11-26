# GRAPHORA STUDIO — Feature Status Matrix

Updated: 2026-11-26 (Post-verification milestone snapshot). Statuses strictly reflect executed tests and observed output.

| Feature | Status | Implementation | Testing | Issues |
|---|---|---|---|---|
| Phase Zero Audit & Documentation | Verified | `PRODUCT.md`, `docs/*.md` | Files verified on disk | None |
| Project System (`.graphora`, Checksum, Autosave, Recovery) | Verified | `src/core/project/projectManager.ts`, `src/services/desktopStorage.ts`, `src-tauri/src/lib.rs` | `core.test.ts` serialization + tamper checksum test | Native Tauri save/recovery pending desktop bundle run |
| Scientific Kernel (`engine/graphora_engine`) | Verified | `engine/graphora_engine/*.py` (13 modules) | 12 Python `unittest` suites passing | None |
| Application Shell & Design System (Light/Dark/System) | Verified | `src/styles/tokens.css`, `app.css`, `TitleBar`, `CommandRibbon`, `ProjectExplorer`, `PropertiesInspector`, `BottomPanels` | Playwright E2E verified Light & Dark themes, tabs, explorer, inspector, 0 console errors | None |
| Tauri v2 Windows Desktop Host (`src-tauri`) | Implemented | `src-tauri/src/lib.rs`, `tauri.conf.json`, `Cargo.toml`, icons | `cargo check` and `cargo build --offline` compiled `graphora-studio.exe` (0 errors) | Standalone release NSIS/MSI installer (`cargo tauri build`) & PyInstaller sidecar bundling remain for release packaging |
| Scientific Workbook, Virtualized Grid & Column Roles | Verified | `src/components/workbook/WorkbookView.tsx` | Formula bar, roles, sorting, copy/cut/paste, masking verified in Vitest + Playwright | 100k-row UI scroll frame timing not separately profiled |
| Formula Engine | Verified | `src/core/formula/formulaEngine.ts` | `formulaEngine.test.ts` (4 tests: arithmetic, ranges, `#DIV/0!`, `#CYCLE!`, column formulas) | None |
| Data Import Wizard (CSV/TXT/TSV/XLSX/JSON/Clipboard) | Verified | `engine/graphora_engine/importer.py`, `ImportWizardModal.tsx` | Python tests (CSV, EU decimal, XLSX round-trip) + Playwright CSV paste import + 100k CSV benchmark (`0.694 s`) | Legacy binary `.xls` unsupported |
| Data Management & Derived Transformations | Verified | `src/core/data/dataEngine.ts`, `calculus.py`, `MathTransformModal` | `core.test.ts` + Python calculus/filter/normalize unit tests | None |
| Core, Scientific & Specialized Graph Engine + Editor | Verified | `src/components/graph/GraphView.tsx`, `axisMath.ts`, `lttb.ts` | `core.test.ts` (log validation, LTTB) + Playwright Canvas rendering | Polar/Ternary/3D Surface exercised via code & matrix views, not separate Playwright screenshot tests |
| Curve Fitting Engine (Linear, Nonlinear, Multi-peak, Custom SymPy) | Verified | `engine/graphora_engine/fitting.py`, `FittingModal.tsx` | Python Gaussian & SymPy custom tests + Playwright 3-Gaussian fit (`R²=0.99757`) + 5k fit benchmark (`0.015 s`) | None |
| Peak Analysis & Baseline Integration | Verified | `engine/graphora_engine/peaks.py`, `PeakAnalysisModal` | Python FWHM/area test + Playwright 3-peak fluorescence detection | None |
| FFT & Spectral Analysis | Verified | `engine/graphora_engine/fft_signal.py`, `FFTModal` | Python coherent tone & non-uniform guard test + Playwright 35 Hz FFT E2E + 100k FFT benchmark (`0.113 s`) | None |
| Statistical Analysis | Verified | `engine/graphora_engine/statistics_engine.py`, `StatisticsModal` | Python tests (descriptive, t-tests, ANOVA, chi2, MWU, Wilcoxon, correlation, Shapiro-Wilk Q-Q) + Playwright descriptive E2E | None |
| Physics & Knife-Edge Laser Beam Lab | Verified | `engine/graphora_engine/lab_physics.py`, `KnifeEdgeLabModal`, `UncertaintyModal` | Python `erf` & uncertainty tests + Playwright Knife-Edge (`w=1.24942 mm`, `R²=0.999974`) | None |
| Matrix Engine & Contour/Heatmap/3D | Verified | `engine/graphora_engine/matrix_ops.py`, `MatrixView.tsx` | Python `contourpy` & gradient tests + Playwright Matrix create, transpose & heatmap plot E2E | None |
| Image Analysis (ROI, Line Profile, Spatial Calibration) | Verified | `engine/graphora_engine/image_ops.py`, `ImageAnalysisView.tsx` | Python rect/circle/polygon/line profile tests | None |
| Figure Composition Studio | Verified | `src/components/figure/FigureStudioView.tsx` | Playwright live panel insertion, SVG preview, Auto-Grid verified | None |
| Export Engine (SVG, PDF, PNG, JPEG, TIFF, CSV, TSV, XLSX, JSON) | Verified | `engine/graphora_engine/exporter.py`, `ExportGraphModal` | Python verified valid SVG, `%PDF-`, PNG, JPEG, TIFF, CSV, XLSX round-trip | None |
| Analysis History & Automation Scripting | Verified | `src/components/layout/BottomPanels.tsx`, `scripting.py`, `ScriptEditorView` | Python AST guardrail & execution test + Playwright History logging verified | None |
| Onboarding & Sample Projects | Verified | `src/core/project/sampleProjects.ts`, `WelcomeModal` | Playwright verified loading Laser Beam & Spectroscopy samples | None |
| Windows Packaging & Installer | Planned | `src-tauri/tauri.conf.json`, icons | Pending `cargo check` & `cargo tauri build` | Requires PyInstaller/bundled sidecar step for Python-free distribution |
