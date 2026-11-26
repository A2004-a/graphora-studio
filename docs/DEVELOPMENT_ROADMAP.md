# GRAPHORA STUDIO — Development Roadmap

Updated: 2026-11-26. Tracks completion across P0 through P6.

---

## Phase 0 — Audit, Architecture & Scientific Kernel Baseline [DONE]
- [x] Deep workspace audit & 5-document architectural specification (`docs/*.md`)
- [x] `.graphora` schema with deterministic checksum, atomic save, autosave & crash recovery
- [x] Python Scientific Kernel (`engine/graphora_engine/`) + unified `launch_graphora.py` IPv4 launcher

## Phase 1 — Data Workspace, Cleaning & Multi-Format Import [DONE]
- [x] Virtualized Workbook Grid, AST Formula Engine, Column Roles, Sort, Filter, Masking
- [x] `.dat`/`.asc` comment headers (`#`, `;`, `%`, `//`), `.xml` table reader, and multi-file `/api/v1/import/batch`
- [x] `DataCleaningModal` & `dataEngine.ts`: Find & Replace, Duplicate Detection/Removal, Missing-Value Imputation (`mean`/`median`/`linear`/`ffill`/`bfill`/`constant`), Domain-Guarded Math (`ln`/`log10`/`exp`/`sqrt`/`1/x`/`zscore`/`minmax`), Equal-Width/Quantile Binning, Row Insert/Delete, Column Reorder/Rename/Delete, and IQR/Z Outlier Highlighting

## Phase 2 — Graph Engine, Axis System & Interactive Graph Editor [DONE]
- [x] Core, Scientific, Statistical & 3D charts + **`streamline`**, **`pareto`**, **`strip`**, **`pp_plot`**, **`rose`**, **`residuals`**, **`bode`**, **`nyquist`** rendered on High-DPI Canvas and exported cleanly via Matplotlib SVG/PDF/PNG/TIFF/JPEG
- [x] Complete Axis Engine: `minorGridlines`, `tickRotation`, visual `axisBreak`, SI `engineering` formatting (`k/M/G/m/µ`), and Date/Time X coercion
- [x] Interactive Graph Editor: Box Zoom + `Zoom Back` history stack, point inspection + Workbook Source Column sync, interactive `Text`/`Arrow`/`Rect`/`Band`/`RefLine` placement, and annotation position/lock inspector controls

## Phase 3 — Scientific Computing, Matrix Linear Algebra & Numerical Solvers [DONE]
- [x] Curve Fitting (18 models + SymPy) with numerical 95% Confidence/Prediction bands
- [x] Multiple OLS (VIF, Durbin-Watson, Leverage, Cook's Distance, 95% CI/PI), Huber, Ridge & Lasso
- [x] Statistics (`mad`, `cvPercent`, Two-Way ANOVA, Kruskal-Wallis, Kendall's Tau, Permutation Test, KS Distribution Fit, Bootstrap/Monte Carlo)
- [x] Symbolic Limits & Taylor Series (`symbolic_math.py`) + Numerical Solvers (`numerical_lab.py`: Brentq Roots, Minimize Optimization, Coupled `solve_ivp` ODEs)
- [x] Matrix Linear Algebra (`det`, `rank`, `trace`, `inverse`/`pinv`, `eigen`, `svd`, `Ax=b` solve, binary matrix math)

## Phase 4 — Image Processing, Auto-Digitizer & Dual-Axis Beam Lab [DONE]
- [x] Image ROI Inspector & Processing (`grayscale`, `rotate`, `crop`, `resize`, `threshold`, `otsu`, `median`, `sobel`, `canny`, `contrast_stretch`, `background_subtract`)
- [x] Connected-component Particle Counting & Auto-Trace Curve Digitizer + Undo Point
- [x] Dual-Axis X+Y Knife-Edge Beam Profiler with Ellipticity & 2D Gaussian Fluence Matrix Reconstruction

## Phase 5 — Simulation, Visual Workflows, Templates & Command Palette [DONE]
- [x] Simulation & Parameter Sweep Lab (parametric expression & ODE trajectory sweeps to Workbook + Plot)
- [x] Visual Scientific Workflow Pipeline Builder (`WorkflowView.tsx` persisted inside `.graphora`)
- [x] Experimental Research Lab Templates (`ExperimentTemplatesModal.tsx`: Dual-Axis Beam, RC Bode, First-Order Kinetics, 2D Vortex Streamlines)
- [x] Global `Ctrl+K` Modal Command Palette (`CommandPaletteModal.tsx`) + `Ctrl+P` / quick shortcuts

## Phase 6 — Automated Verification & Release Packaging
- [x] Expanded Vitest (12 tests), Python Scientific Kernel (`19` suites), Unified Launcher (`--self-test`), Rust (`clippy` + `build --offline`), and 26-step Playwright Chromium E2E verified passing
- [ ] Windows standalone installer bundling (`cargo tauri build` + frozen Python sidecar)
