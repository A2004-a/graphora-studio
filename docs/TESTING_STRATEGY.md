# GRAPHORA STUDIO — Testing Strategy

## 1. Testing Pyramid

1. **Scientific Engine Unit & Validation Tests (`engine/tests/` via `python -m unittest`):**
   - Analytical ground-truth tests for curve fitting, peak FWHM/area, FFT bin frequencies & amplitudes, numerical derivatives/integrals, statistics (t-test, ANOVA, chi-square, quartiles, skewness/kurtosis), knife-edge beam profiling, image ROI intensity, and matrix transforms.
   - Edge cases: empty arrays, NaNs, infinities, negative values on log/power transforms, duplicate X values, singular/ill-conditioned matrices, insufficient sample counts, non-monotonic X sampling for FFT/derivatives.
   - Export integrity tests: verify generated `.svg` contains valid `<svg>` XML, `.pdf` starts with `%PDF-`, `.png`/`.tiff`/`.jpeg` open cleanly via Pillow at requested DPI/dimensions, and `.xlsx` round-trips cleanly back through our XLSX importer.
2. **Frontend Unit & Logic Tests (`src/**/*.test.ts` via `vitest`):**
   - Formula parser & evaluator (arithmetic precedence, cell/range/column references, circular reference detection, `#DIV/0!`, `#VALUE!`, `#REF!`, `#CYCLE!`).
   - Data model transformations, undo/redo command stack, `.graphora` serialization & integrity checksum validation, axis tick/scale math, LTTB decimation fidelity.
3. **End-to-End Integration & UI Tests (`tests/e2e/` via Python `playwright` against live Vite + Python kernel):**
   - Create project -> import real CSV -> verify worksheet roles -> apply formula -> create graph -> run Gaussian/linear fit -> inspect fit diagnostics -> run peak/FFT/stats -> open Figure Studio -> export SVG/PNG/CSV -> save & reload project -> verify zero console errors and zero broken buttons.
4. **Performance Benchmarks (`tests/perf/`):**
   - Measure 100,000-row CSV import, workbook virtual scroll frame time, 100,000-point plot rendering, and nonlinear multi-peak fitting latency.
5. **Windows Desktop Build Verification:**
   - Verify `vite build`, `cargo check`, and `cargo tauri build` production bundle launch outside dev tooling.

## 2. Verification Rules

- No feature may be labeled `Verified` until its code is wired to the UI, executed against genuine data, tested after the final edit, and confirmed error-free.
- All bug fixes require an explicit regression test covering the failure mode.
