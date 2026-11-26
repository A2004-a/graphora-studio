# GRAPHORA STUDIO — Comprehensive Feature Gap Analysis

**Audit Date:** 2026-11-26  
**Audited Commit:** `9c12e5c`  
**Audit Scope:** Line-by-line comparison of existing `src/`, `engine/`, and `src-tauri/` modules against the 70-section Master Specification.

## 1. Summary of Current Verified Capabilities

- **Desktop Shell & Project System:** Title bar, 10-section ribbon, Project Explorer, Properties Inspector, Bottom Panels, `.graphora` checksum serialization, autosave/recovery, Light/Dark/System themes, Tauri v2 `graphora-studio.exe`, and `launch_graphora.py`.
- **Workbook & Data System:** Virtualized grid, column roles, formula bar + AST evaluator, CSV/TSV/TXT/JSON/XLSX/Clipboard import wizard, sorting, filtering, masking, derived column math.
- **Graphing & Analysis:** 2D Canvas plotting (Line, Scatter, Line+Symbol, Area, Bar, Column, Horizontal Bar, Histogram, Box, Violin, Stem, Step, Bubble, Polar, Radar, Ternary, Pie, Doughnut, Heatmap, Contour, Matrix Surface3D), Curve Fitting (18 models + SymPy custom), Peak Analysis, FFT, Descriptive & Inferential Stats, Knife-Edge Laser Beam Lab, Matrix Ops, Image ROIs, Figure Composition Studio, SVG/PDF/PNG/TIFF/JPEG/XLSX/CSV export, confirmed Python Scripting.

## 2. Identified Gaps & Missing/Partial Features

| Section | Feature Area | Current State | Specific Gap to Implement | Priority |
|---|---|---|---|---|
| 13 | Data Exploration | Quick selection summary only | Missing multi-column correlation matrix, outlier audit, missingness matrix, pairwise/histogram explorer, data-driven plot suggestions | P2 |
| 14 | Graph Types | Stacked bar draws single series; no ECDF, KDE Density, Q-Q, Vector, Spectrogram, 3D Scatter/Line, Waterfall | Implement genuine Grouped/Stacked Bar, Stacked Area, Waterfall, ECDF, KDE Density, Q-Q, Vector arrows, Spectrogram, 3D Scatter & 3D Line | P3 |
| 16-21 | Graph Editor, Axes, Interaction & Multi-Layer | Primary X/Y axes only; no box-zoom or data point click inspection | Add secondary Top/Right axes rendering, multi-layer overlay support, rubber-band box zoom, point inspection/workbook highlight, shape annotations (rect/circle/band/arrowheads) | P3 |
| 26 | Regression Analysis | Basic linear & nonlinear fit | Missing Multiple Linear Regression (VIF, Durbin-Watson, Cook's D), Robust Huber Regression, Confidence/Prediction bands | P4 |
| 28, 30-31 | Advanced Signal Processing | FFT, SavGol, MovingAvg, Gaussian, Butter LP/HP/BP | Missing Moving Median, Band-stop/Notch filter, STFT Spectrogram, Autocorrelation, Cross-correlation, RMS/Crest/SNR/Zero-crossings | P4 |
| 32-34 | Advanced Stats, Comparison & Monte Carlo | Single-sample/two-sample/ANOVA/Chi2 + 1st-order uncertainty | Missing Bootstrap CI, Monte Carlo uncertainty simulation, Dataset/Curve Comparison (diff, ratio, RMSE, residual overlay) | P4 |
| 35 | Scientific Unit Management | Plain text `units` field | Missing SI/Lab unit registry, dimensional compatibility check, and column unit conversion | P5 |
| 41 | Graph Image Digitizer | Not implemented | Missing image axis calibration (Linear/Log X1-X2, Y1-Y2) & curve point extraction into Workbook | P5 |
| 42-43 | Scientific Calculator & Symbolic Math | SymPy used only internally in fitting/uncertainty | Missing dedicated safe SymPy Calculator & Symbolic Algebra workbench (simplify, factor, diff, integrate, solve) | P5 |
| 46-47 | Templates & Report Generation | Templates saved but no apply/manage UI; Markdown-only ReportView | Missing Template Browser/Apply/Delete UI; Report insertion of Graphs/Tables + HTML & PDF report export | P6 |
| 51 | Batch Analysis | Not implemented | Missing multi-column/multi-dataset batch fitting/peaks/stats runner with per-item diagnostics | P6 |
| 54-56 | Shortcuts & Explorer Polish | Fixed shortcuts (`Ctrl+S/O/Z/Y`) | Add customizable shortcut editor in Settings and Explorer folder assignment/context actions | P7 |
| 40 | Live Data Acquisition | Not implemented | Architectural adapter interface documented; real hardware drivers out of scope without physical instruments (documented honestly) | P7 (Deferred) |
| 64-65 | Standalone Windows Installer | Debug `.exe` built; Python required on PATH | Release NSIS/MSI installer (`tauri build`) & PyInstaller sidecar bundling | P7 |
