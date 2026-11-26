# GRAPHORA STUDIO — Known Limitations

*Updated: 2026-11-26 (Post-Implementation Baseline)*

1. **Tauri Native Windows Release Installer & Sidecar Bundling:** `src-tauri/` Rust host code passes `cargo clippy --offline -- -D warnings` and `cargo build --offline` (producing debug `graphora-studio.exe`). Full release NSIS/MSI packaging (`cargo tauri build`) and PyInstaller sidecar bundling for Python-free end-user distribution remain for the Release Engineering milestone.
2. **Legacy `.xls` Binary Format:** The custom `zipfile` + `ElementTree` XLSX importer handles modern `.xlsx` multi-sheet workbooks accurately without requiring `openpyxl`, but legacy binary `.xls` (BIFF8) files are not supported.
3. **3D Visualization Backend:** `surface3d`, `scatter3d`, and `line3d` use an interactive Canvas perspective projection with mouse drag yaw/pitch rotation (and Matplotlib publication export) rather than WebGL GPU shaders, which keeps bundle size light while capping ultra-dense real-time 3D meshes to moderate grid sizes.
4. **In-Memory Undo Granularity on Large Imports:** Undo/redo clones project snapshots (capped at 40 history entries); for extremely large multi-million-cell workbooks, structural diffing rather than snapshot cloning would further reduce memory footprint.
5. **Multi-Layer Stacked Panels vs Single-Layer Dual Axes:** Single-layer graphs support Primary Bottom/Left plus Secondary Right Y and Top X axes with per-curve Y-axis binding and Box Zoom directly on the Graph canvas; independent multi-panel stacked/bridged grid layouts are composed in `Figure Studio` (`FigureStudioView`) rather than nested sub-layers on a single Graph canvas.
6. **Hardware Live Data Acquisition (Section 40):** Direct real-time DAQ hardware drivers (VISA/Serial/USB oscilloscopes or DAQ cards) are out of scope in this desktop release without attached physical instruments; external recordings import cleanly via CSV/TSV/XLSX/JSON/Clipboard.
