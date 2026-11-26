# GRAPHORA STUDIO — Development Roadmap

## Priority 0 — Stability, Project Integrity & Scientific Kernel Foundation
- [x] Phase Zero workspace audit & full documentation suite (`docs/*.md`, `PRODUCT.md`)
- [ ] Initialize Git repository and baseline project configuration
- [ ] Implement Python Scientific Kernel (`engine/graphora_engine/`) with strict input validation and zero fabricated outputs
- [ ] Verify kernel numerical correctness via automated `unittest` suite against analytical ground truth
- [ ] Implement `.graphora` project schema, validation, atomic save, autosave, and crash recovery

## Priority 1 — Application Workspace & Shell
- [ ] Establish cohesive GRAPHORA STUDIO design system tokens (Light, Dark, System themes)
- [ ] Build Title Bar (branding, project name, dirty indicator, quick undo/redo, command search, settings)
- [ ] Build organized Command Ribbon (Home, Data, Plot, Analysis, Statistics, Matrix, Image, Tools, View, Export)
- [ ] Build Project Explorer tree (search, expand/collapse, folders, rename, duplicate, delete, context menus, reordering)
- [ ] Build Multi-tab Document Workspace (Workbook, Graph, Matrix, Image, Figure, Report, Script tabs + unsaved prompts)
- [ ] Build contextual Properties Inspector and resizable Bottom Panels (Console, Results, Diagnostics, Analysis History)
- [ ] Wire Tauri v2 desktop shell (`src-tauri/`) with native dialogs and sidecar engine supervision

## Priority 2 — Scientific Workbook & Data System
- [ ] Build virtualized scientific spreadsheet (100k+ row readiness, keyboard nav, multi-selection, cut/copy/paste, fill, sort, filter)
- [ ] Implement explicit Column Roles (`X`, `Y`, `Z`, `X Error`, `Y Error`, `Label`, `Category`, `Time`, `Date`, `Weight`, `Frequency`, `Mask`, `Ignore`) and Data Types
- [ ] Build deterministic Formula Engine (`=`, cell/range/column refs, arithmetic, math, stats, logical functions, dependency tracking, cycle/error reporting)
- [ ] Build Data Import Wizard (CSV, TXT, TSV, XLSX, JSON, Clipboard with delimiter/encoding/decimal/header/missing-data detection, preview, role mapping, non-destructive warnings)
- [ ] Implement non-destructive Data Management & Derived Datasets (duplicate, normalize, standardize, scale, offset, smooth, interpolate, resample, merge, split, mask)

## Priority 3 — Graph Engine, Interactive Editor & Axis System
- [ ] Implement core graphs: Line, Scatter, Line+Symbol, Area, Bar, Column, Horizontal Bar, Stacked Bar, Histogram
- [ ] Implement scientific graphs: Error Bar (symmetric/asymmetric X/Y/XY), Box, Violin, Waterfall, Stem, Step, Density, Contour, Heatmap, 3D Scatter/Line/Surface
- [ ] Implement specialized graphs: Polar, Radar, Ternary, Bubble, Vector, Streamline, Pie, Doughnut
- [ ] Build interactive Graph Editor (curve/axis/legend/annotation/layer selection, drag/resize/align, undo/redo, context menus)
- [ ] Build Axis Engine (linear, log10 with validation, date, time, category, secondary/multiple/linked axes, major/minor ticks, rotation, titles, units, gridlines, axis breaks)
- [ ] Implement publication styling presets (Academic, Lab Report, Presentation, Publication, Technical) & annotation primitives (text, arrows, shapes, reference lines/bands)
- [ ] Implement Multi-layer graphing (overlay, shared/independent axes, multi-panel grid layouts)

## Priority 4 — Scientific Computation Engines
- [ ] Curve Fitting Engine: Basic (Linear, Polynomial, Quadratic, Cubic), Nonlinear (Exponential decay/growth, Power, Log, Gaussian, Multi-Gaussian, Lorentzian, Multi-Lorentzian, Voigt, Logistic, Sigmoid, Hill, Michaelis-Menten, Sinusoidal, Damped Oscillation), Custom SymPy equations, bounds, weights, initial estimates, residual plot, SSE/RMSE/R²/Adj-R²/DoF/covariance uncertainty/convergence diagnostics
- [ ] Peak Analysis: baseline estimation, auto/manual multi-peak detection, height, center, FWHM, area integration, Gaussian/Lorentzian/Voigt peak fitting, graph annotations
- [ ] Mathematical & Signal Analysis: 1st/2nd derivatives, numerical/cumulative integration, Savitzky-Golay/moving-average smoothing, spline/linear interpolation, resampling, Butterworth filtering
- [ ] FFT & Spectral Analysis: FFT amplitude/power/phase spectra, Hann/Hamming/Blackman/Kaiser/Rectangular windows, sampling rate validation, missing-data checks
- [ ] Statistical Engine: full descriptive stats, correlation (Pearson/Spearman), linear/multiple regression, 1-sample/paired/independent t-tests, one-way ANOVA, Chi-square, Mann-Whitney/Wilcoxon, Shapiro-Wilk normality & Q-Q probability plots, distribution fitting
- [ ] Physics & Experimental Lab Workspace: Knife-edge laser beam profiling (dI/dx derivative, absolute profile, Gaussian fit, 1/e² beam radius $w$, FWHM, $R^2$ & fit diagnostics), diffraction/interference & error propagation helpers

## Priority 5 — Matrix, Image, Figure Studio, Export, History & Automation
- [ ] Matrix Document Engine: creation, import, editing, resizing, transpose/stats/math transforms, heatmap/contour/3D surface plotting, matrix-to-worksheet conversion
- [ ] Scientific Image Analysis: PNG/TIFF/BMP/JPEG loading, pixel inspector, intensity stats, spatial calibration (px -> µm/mm), line profile, rectangle/circle/polygon ROIs, annotations
- [ ] Figure Composition Studio: multi-panel canvas combining live graphs, images, labels (A, B, C...), shapes, alignment/spacing guides, grouping, layer ordering, unified export
- [ ] Template & Preset System: save/load/preview/edit/duplicate/delete graph, figure, style, and analysis presets
- [ ] Export Engine: genuine vector (`SVG`, `PDF`) and high-DPI raster (`PNG`, `JPEG`, `TIFF`) graph/figure export with custom DPI/size/font scaling/transparency + data export (`CSV`, `TXT`, `TSV`, `XLSX`, `JSON`)
- [ ] Analysis History & Reproducibility: automatic provenance log with replayable parameters
- [ ] Automation & Scripting: safe Python script editor/runner bound to active project API with explicit execution confirmation and console output

## Priority 6 — Performance, Validation, Onboarding & Windows Packaging
- [ ] Built-in verified Sample Projects (Gaussian Laser Beam, Linear Regression, Multi-Peak Spectroscopy, FFT Vibration Spectrum, ANOVA/t-test, Multi-Panel Publication Figure, Error Bar Dataset, 2D Matrix Heatmap)
- [ ] Performance benchmarks on 100k-row workbooks & 100k-point scatter/line rendering with LTTB decimation & virtualization
- [ ] Comprehensive Vitest unit tests, Python `unittest` scientific validation, and Playwright E2E UI tests
- [ ] Windows desktop build verification (`cargo tauri build` -> `.exe` / NSIS / MSI installer + bundled scientific engine)
