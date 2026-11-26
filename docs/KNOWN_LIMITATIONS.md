# GRAPHORA STUDIO — Known Limitations

*Updated: 2026-11-26 (Phase Zero Baseline)*

1. **Greenfield State:** No application modules exist yet; every module is starting implementation from Priority 0.
2. **Network-Gated Package Installation:** Installing frontend dependencies (`react`, `vite`, `typescript`, `vitest`, `lucide-react`, `@tauri-apps/*`) and Rust Tauri crates requires network access (`BypassSandbox: true` in this environment).
3. **Standalone Packaging Dependency:** While Python `3.14.6` and scientific libraries (`numpy`, `scipy`, `pandas`, `sympy`, `matplotlib`, `contourpy`, `pillow`, `xlsxwriter`) are pre-installed on this machine, bundling them for a Python-free end-user installer requires `PyInstaller` or an embeddable Python runtime during Release Engineering (Milestone 8).
4. **3D Surface/Scatter Rendering:** Initial 3D visualization will use an interactive isometric/orthographic software projection in Canvas with rotation/elevation controls (and Matplotlib 3D export) rather than requiring heavy WebGL shader dependencies unless workload benchmarks demonstrate a need.
5. **XLSX Import without `openpyxl`:** Because `openpyxl` is not pre-installed, `.xlsx` import uses a custom Python `zipfile` + `lxml` XML workbook reader (supports `.xlsx` shared strings, numeric/boolean/date cells, and multi-sheet selection; legacy binary `.xls` is not supported without additional binary parsers).
