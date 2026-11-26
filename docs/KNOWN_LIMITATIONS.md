# GRAPHORA STUDIO — Known Limitations

Updated: 2026-11-26.

1. **Tauri Standalone Release Installer & Bundled Python Sidecar:** `src-tauri/` passes `cargo clippy --offline -- -D warnings` and `cargo build --offline` (producing debug `graphora-studio.exe`), while `launch_graphora.py` launches Kernel + Vite IPv4 + desktop shell cleanly during development. End-user distribution without Python on `PATH` requires freezing `engine/` with PyInstaller as a bundled sidecar and running `cargo tauri build`.
2. **Legacy `.xls` Binary Files:** `.xlsx`, `.xml`, `.json`, `.csv`, `.tsv`, `.txt`, `.dat`, and `.asc` are fully supported; legacy BIFF8 binary `.xls` is not supported without adding external converters.
3. **3D Canvas Projection Backend:** `surface3d`, `scatter3d`, and `line3d` render interactively via Canvas 3D projection (mouse yaw/pitch orbit + Matplotlib high-DPI export) rather than WebGL GPU shaders, trading ultra-dense mesh shaders for zero WebGL context dependency.
4. **In-Memory Undo Snapshot Granularity:** History keeps up to 40 full `.graphora` snapshots; structural diffing would reduce memory footprint on multi-million-cell imports.
5. **Direct DAQ Instrument Drivers:** Live physical hardware drivers (VISA/Serial/USB oscilloscopes) are out of scope without connected devices; external recordings import cleanly from files/clipboard.
