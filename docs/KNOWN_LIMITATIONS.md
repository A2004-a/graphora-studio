# GRAPHORA STUDIO — Known Limitations

*Updated: 2026-11-26 (Post-Implementation Baseline)*

1. **Tauri Native Windows Binary & Standalone Installer:** `src-tauri/` Rust host code, capabilities, icons, and sidecar orchestration are implemented, and `cargo check` is downloading/compiling dependencies. Full `cargo tauri build` (NSIS/MSI installer) and PyInstaller sidecar bundling for Python-free distribution on target machines remain to be completed in the final Release Engineering milestone.
2. **Legacy `.xls` Binary Format:** The custom `zipfile` + `ElementTree` XLSX importer handles modern `.xlsx` multi-sheet workbooks accurately without requiring `openpyxl`, but legacy binary `.xls` (BIFF8) files are not supported.
3. **3D Visualization Backend:** `surface3d` uses an interactive Canvas isometric/perspective software projection with drag yaw/pitch rotation (and Matplotlib publication export) rather than WebGL GPU shaders, which keeps bundle size light while capping ultra-dense real-time 3D meshes to moderate grid sizes.
4. **In-Memory Undo Granularity on Large Imports:** Undo/redo clones project snapshots (capped at 40 history entries); for extremely large multi-million-cell workbooks, structural diffing rather than snapshot cloning would further reduce memory footprint.
5. **Dual-Axis / Multi-Layer UI Controls:** While `GraphDocument` schemas support multiple layers and secondary axes (`secondaryXAxisId`, `secondaryYAxisId`, `linkedToLayerId`), the Canvas renderer and Graph Wizard currently focus on primary Cartesian X/Y axes plus overlay curves and multi-panel layouts in Figure Studio.
