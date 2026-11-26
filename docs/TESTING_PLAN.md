# GRAPHORA STUDIO — Comprehensive Testing & Validation Plan

Updated: 2026-11-26. Defines all automated unit, analytical ground-truth, E2E UI, performance, and build gates.

---

## 1. Python Scientific Kernel Verification (`engine/tests/` + `--self-test`)

Run command: `python engine/main.py --self-test` and `python -m unittest discover -s engine/tests -v`

### Analytical Ground-Truth & Regression Test Matrix
1. **Importer (`importer.py`)**: CSV, EU comma decimals, multi-sheet `.xlsx` round-trip, `.dat`/`.asc` comment headers, `.xml` tables, 100k-row CSV latency (`< 2s`).
2. **Data Cleaning & Transforms (`data_explorer.py`, `calculus.py`)**: Duplicate detection, `mean`/`median`/`linear` missing-value imputation, domain guards (`ln`/`sqrt` on `<= 0`), binning, bandstop/SavGol filters, spline & trapz (`∫_0^π sin(x) dx = 2.0`).
3. **Curve Fitting & Regression (`fitting.py`, `regression_advanced.py`)**: Gaussian (`sigma`, `x0`, `A`), multi-peak Gaussian, unsorted-X exponential decay, SymPy equations with `S`/`I`/`gamma`, Confidence & Prediction bands ordering (`upper >= fit >= lower`), Multiple OLS (`VIF`, `F-stat`), Ridge L2 shrinkage, Cook's Distance outlier flagging.
4. **Statistics & Simulation (`statistics_engine.py`, `regression_advanced.py`)**: Two-sample Welch t-test, 1-way & 2-way ANOVA F/p values against analytical sums of squares, Kruskal-Wallis, Kendall Tau, Permutation test, KS Normal/Exponential fit, Wilcoxon zero-diff guard, constant-array Shapiro-Wilk guard, Bootstrap & Monte Carlo bounds.
5. **Peaks, FFT & Numerical Lab (`peaks.py`, `fft_signal.py`, `signal_advanced.py`, `numerical_lab.py`, `symbolic_math.py`)**: Exact FWHM & area, exact 35 Hz sine FFT recovery, STFT spectrogram bins, exact root (`x^2 - 2 = 0 -> sqrt(2)`), Rosenbrock/quadratic minimization, ODE `dy/dt = -k*y` vs `y0 * exp(-k*t)`, SymPy limits & Taylor series.
6. **Matrix & Image & Beam Lab (`matrix_ops.py`, `image_ops.py`, `lab_physics.py`)**: `det`/`inv`/`eig`/`svd`/`Ax=b`, all-NaN matrix guard, synthetic PNG ROI + Median/Sobel/Canny/Otsu/Particle count of synthetic bright spots, Auto-Curve Digitizer recovery on known linear/sine plots, 1D & Dual-Axis X+Y Knife-Edge `erf` waist recovery (`w = 1.25 mm`).
7. **Export & Scripting (`exporter.py`, `report_export.py`, `scripting.py`)**: Valid `<svg>` XML / `%PDF-` / PIL-readable PNG for every supported `GraphType` (`streamline`, `pareto`, `bode`, `nyquist`, `strip`, `pp_plot`, `rose`, `residuals`, 3D, etc.), wrapped PDF report generation, AST block on `__import__`/`getattr`/`__class__`.

---

## 2. Frontend TypeScript Unit Tests (`src/**/*.test.ts`)

Run command: `npm run test` (`vitest run`)

- Formula AST engine: precedence, cell/range/column references, `POWER`/`CEILING`, `#CYCLE!`, `#DIV/0!`, `#NUM!`.
- Project schema & storage: `.graphora` serialization round-trip, tamper checksum warning detection, legacy file normalization (`workflows` defaults).
- Data engine: sort, range/text filter, Find & Replace, duplicate detection, missing-value imputation, domain transforms, binning.
- Axis & Graph math: linear & log10 bounds, `tickStep`, SI engineering formatting, minor ticks, LTTB point reduction fidelity.

---

## 3. End-to-End Browser UI Integration (`tests/e2e/test_app_e2e.py`)

Run command: `python tests/e2e/test_app_e2e.py --cleanup` (against live Kernel `8765` + Vite `1420`)

Verify **0 console errors**, **0 page errors**, and real DOM/canvas/download assertions across:
1. Initial boot & `Kernel Ready` indicator + Sample project load
2. Workbook workflows: formula entry, Find & Replace, Imputation / Duplicate cleaning, outlier highlight
3. Graph workflows: `streamline` / `pareto` / `ecdf`, `+ Sec Y` dual axis, Box Zoom & Zoom Back, interactive shape annotation, Inspector property edits
4. Scientific modals: Knife-Edge Laser Lab (1D & dual X+Y), Fitting + Confidence Bands, Peaks, FFT, Spectrogram/Butterworth, Multiple Regression/Ridge/Monte Carlo, Numerical Solver (ODE/Root), Symbolic/Units
5. Matrix Linear Algebra (`eig` / `svd` / `Ax=b`), Image Filtering (`Otsu` / `Particles`) & Plot Digitizer, Figure Studio Auto-Grid
6. Simulation Parameter Sweep, Visual Workflow Pipeline execution, `Ctrl+K` Command Palette, SVG/XLSX export, HTML Report export, Automation Script, Dark Theme toggle.

---

## 4. Build, Launcher & Rust Desktop Gates

- **TypeScript + Production Bundle**: `npm run build` (`tsc --noEmit && vite build`) -> 0 errors.
- **Rust Host**: `cd src-tauri && cargo clippy --offline -- -D warnings && cargo build --offline` -> 0 warnings, exit 0.
- **Unified Launcher**: `python launch_graphora.py --self-test` -> starts Kernel + Vite IPv4 `127.0.0.1:1420`, checks `/api/v1/health`, cleans process trees on exit, exit 0.
