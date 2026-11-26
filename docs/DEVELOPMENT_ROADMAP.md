# GRAPHORA STUDIO — Development Roadmap

## Priority 0 — Stability, Project Integrity & Scientific Kernel Foundation
- [x] Phase Zero workspace audit & full documentation suite (`docs/*.md`, `PRODUCT.md`)
- [x] Initialize Git repository and baseline project configuration
- [x] Implement Python Scientific Kernel (`engine/graphora_engine/`) with strict input validation and zero fabricated outputs
- [x] Verify kernel numerical correctness via automated `unittest` suite (12 suites passing)
- [x] Implement `.graphora` project schema, integrity checksum, atomic save, autosave, and crash recovery

## Priority 1 — Application Workspace & Shell
- [x] Establish cohesive GRAPHORA STUDIO design system tokens (Light, Dark, System themes)
- [x] Build Title Bar (branding, editable project name, dirty indicator, quick undo/redo, command search, kernel status, settings)
- [x] Build organized Command Ribbon (Home, Data, Plot, Analysis, Statistics, Matrix, Image, Tools, View, Export)
- [x] Build Project Explorer tree (search, expand/collapse, folders, rename, duplicate, delete)
- [x] Build Multi-tab Document Workspace (Workbook, Graph, Matrix, Image, Figure, Analysis, Report, Script tabs)
- [x] Build contextual Properties Inspector and collapsible Bottom Panels (Console, Results, Diagnostics, Analysis History)
- [ ] Verify full Tauri v2 Windows Desktop build (`cargo check` / `cargo tauri build`)

## Priority 2 — Scientific Workbook & Data System
- [x] Build virtualized scientific spreadsheet (keyboard nav, multi-selection, cut/copy/paste, fill, sort, filter, row masking)
- [x] Implement explicit Column Roles (`X`, `Y`, `Z`, `X Error`, `Y Error`, `Label`, `Category`, `Time`, `Date`, `Weight`, `Frequency`, `Mask`, `Ignore`) and Data Types
- [x] Build deterministic Formula Engine (`=`, cell/range/column refs, arithmetic, math, stats, logical functions, dependency tracking, cycle/error reporting)
- [x] Build Data Import Wizard (CSV, TXT, TSV, XLSX, JSON, Clipboard with delimiter/encoding/decimal/header/missing-data detection, preview, role mapping)
- [x] Implement non-destructive Data Management & Derived Transformations

## Priority 3 — Graph Engine, Interactive Editor & Axis System
- [x] Implement Core, Scientific, and Specialized graphs on High-DPI Canvas with LTTB decimation
- [x] Build interactive Graph Editor (object selection, draggable legend, text/reference annotations, wheel zoom, drag pan, 3D surface rotation)
- [x] Build Axis Engine (linear, log10 with domain validation, date/time/category, auto/manual bounds, reversed, ticks, formatting, gridlines)
- [x] Implement publication styling presets (Academic, Lab Report, Presentation, Publication, Technical)

## Priority 4 — Scientific Computation Engines
- [x] Curve Fitting Engine (18 built-in linear/nonlinear/multi-peak models + Custom SymPy equations, bounds, weights, residuals, uncertainty, AIC/BIC)
- [x] Peak Analysis (ALS/linear/minimum/poly baseline, prominence detection, FWHM, trapezoidal area, Gaussian/Lorentzian deconvolution)
- [x] Mathematical & Signal Analysis (1st/2nd derivatives, definite/cumulative integration, SavGol/moving-avg/Gaussian smoothing, spline/PCHIP interpolation, Butterworth filtering)
- [x] FFT & Spectral Analysis (amplitude/power/PSD/phase spectra, Hann/Hamming/Blackman/Kaiser/Rectangular windows, sampling validation)
- [x] Statistical Engine (descriptive, 1-sample/paired/Welch t-tests, one-way ANOVA, Chi-square, Mann-Whitney, Wilcoxon, correlation/OLS, Shapiro-Wilk & Q-Q distribution)
- [x] Physics & Lab Workspace (Knife-edge laser beam profiling via exact erf + |dP/dx| Gaussian fit, symbolic uncertainty propagation)

## Priority 5 — Matrix, Image, Figure Studio, Export, History & Automation
- [x] Matrix Document Engine (2D editing, transpose, normalize, smooth, gradient, SymPy formula transform, XYZ conversion, contour/heatmap/3D surface plotting)
- [x] Scientific Image Analysis (metadata, spatial calibration, line profile bilinear sampling, rectangle/circle/polygon ROIs)
- [x] Figure Composition Studio (multi-panel live SVG previews, panel labels, dragging, Auto-Grid layout)
- [x] Export Engine (genuine SVG, PDF, PNG, JPEG, TIFF vector/high-DPI export + CSV, TSV, TXT, XLSX, JSON data export)
- [x] Analysis History provenance ledger & confirmed Python Automation Script runner

## Priority 6 — Performance, Validation, Onboarding & Windows Packaging
- [x] 4 built-in verified Sample Projects (Gaussian Laser Beam, Multi-Peak Fluorescence, FFT Vibration, Assay Calibration + 2D Thermal Matrix)
- [x] Performance benchmarks executed (100k CSV: 0.694s, 100k FFT: 0.113s, 5k Gaussian Fit: 0.015s)
- [x] Vitest + Python unittest + Playwright E2E UI verification
- [ ] Windows standalone installer generation (`cargo tauri build` + bundled Python sidecar)
