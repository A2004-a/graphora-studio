# GRAPHORA STUDIO — Missing & Remaining Items

Updated: 2026-11-26. All P1–P5 scientific, graphing, cleaning, numerical, image, workflow, simulation, and UX upgrades have been implemented and verified. Only external release/hardware items remain:

## Remaining Out-of-Scope / Release Items

1. **Frozen Python Sidecar & NSIS/MSI Windows Installer Packaging (`cargo tauri build`)**
   - `src-tauri/` passes `cargo clippy --offline -- -D warnings` and `cargo build --offline` (producing debug `graphora-studio.exe`).
   - Standalone end-user packaging without system Python requires bundling a frozen `graphora_engine` executable (`PyInstaller` / embeddable Python) as a Tauri `externalBin` sidecar in the release pipeline.
2. **Legacy `.xls` (BIFF8) Binary Reader**
   - Modern `.xlsx` workbooks are supported losslessly via stdlib `zipfile` + `ElementTree`; legacy `.xls` remains unsupported without adding external binary readers.
3. **Direct Hardware DAQ Instrument Acquisition**
   - Live VISA/Serial/USB instrument capture requires hardware drivers outside desktop offline testing; offline acquisitions import cleanly via `.csv`, `.tsv`, `.txt`, `.dat`, `.asc`, `.xml`, `.xlsx`, and `.json`.
