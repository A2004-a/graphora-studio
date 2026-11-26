# GRAPHORA STUDIO — Capability & Benchmark Matrix

This matrix benchmarks GRAPHORA STUDIO's target workflow coverage against established desktop scientific graphing and analysis standards while maintaining an original UI and open, non-proprietary project format.

| Capability Area | Target Workflow Standard | GRAPHORA STUDIO Design Approach | Current Status |
|---|---|---|---|
| Desktop Workspace | Multi-document MDI/tabbed shell, Project Explorer, Inspector | Unified React+Tauri tabbed workbench, resizable console/history, Light/Dark/System themes | Planned |
| Scientific Worksheets | Multi-sheet, column roles (X/Y/Z/Err/Label/Mask), long name + units + comments, formulas | Virtualized grid + role header pills + unit row + AST formula engine | Planned |
| Data Import | Delimiter/encoding/decimal/date auto-detect wizard, CSV/TXT/TSV/XLSX/JSON/Clipboard | Pandas + XML XLSX parser + preview + explicit warning report | Planned |
| Core & Scientific Plots | Line, Scatter, Bar, Histogram, Error Bars, Box, Violin, Contour, Heatmap, 3D, Polar, Ternary | High-DPI Canvas 2D/WebGL-ready interactive plot + SVG export + Matplotlib publication backend | Planned |
| Interactive Graph Editor | Select/drag curves, axes, legends, annotations, arrows, multi-layer linked axes | Object tree + direct canvas handles + Properties Inspector + Undo/Redo | Planned |
| Curve Fitting | Linear, Polynomial, Exponential, Gaussian, Lorentzian, Voigt, Sigmoid, Hill, Custom equations | SciPy `curve_fit`/`least_squares` + SymPy parser + residual plot + covariance uncertainties | Planned |
| Peak & Signal Analysis | Multi-peak find/fit, baseline subtraction, FWHM, area, FFT, smoothing, differentiation, integration | SciPy `signal` & `fft` engines with spectral windowing and sampling validation | Planned |
| Statistics & Lab Workflows | Descriptive, t-tests, ANOVA, Chi2, nonparametric, normality, knife-edge beam profiling | `scipy.stats` + dedicated Knife-Edge Beam Lab with error propagation | Planned |
| Matrix & Image Analysis | 2D matrix tables -> Heatmap/Contour/3D Surface; image ROI/line profiles/calibration | NumPy + ContourPy + Pillow ROI inspector | Planned |
| Multi-Panel Figures & Export | Layout studio combining plots/images/labels -> SVG/PDF/PNG/TIFF/JPEG/XLSX/CSV | Dedicated Figure Composition Studio + Matplotlib vector/high-DPI export | Planned |
| Reproducibility & Scripting | Operation provenance log + batch/script automation | Live Analysis History ledger + safe Python script execution console | Planned |
