# GRAPHORA STUDIO — Phase Zero Project Audit

**Audit Date:** 2026-11-26  
**Workspace Audited:** `c:\Users\amiyo garai\graphora studio`

## 1. Executive Summary

A full filesystem and toolchain inspection of `c:\Users\amiyo garai\graphora studio` confirmed that the workspace is currently **empty (greenfield)**:
- **Existing source files:** 0
- **Existing Git history:** None (`git init` required)
- **Existing package/build manifests:** None (`package.json`, `Cargo.toml`, `pyproject.toml` absent)
- **Existing tests or documentation:** None

Because no pre-existing codebase, user project files, or legacy code exist in the workspace, there are **no pre-existing broken features to preserve** and **no risk of overwriting existing user data**. Instead, the project requires clean foundational engineering from Priority 0 onward while satisfying every architectural, scientific, UX, testing, and Windows desktop packaging requirement.

## 2. Host Environment & Toolchain Audit

Inspected local Windows environment capabilities:

| Component | Detected Status | Notes |
|---|---|---|
| OS | Windows (x64) | Target platform for desktop build |
| Node.js / npm | `v26.5.0` / `npm 11.17.0` | Working; offline npm cache lacks React/Vite/Tauri packages (requires network permission for `npm install`) |
| Rust / Cargo | `rustc 1.100.0` / `cargo 1.100.0` (`x86_64-pc-windows-msvc`) | Verified compiling & linking native Windows `.exe` binaries |
| MSVC Build Tools | VS 2022 `BuildTools` (`VC`, `Windows Kits 10`) | Present and functional with `rustc` |
| WebView2 Runtime | Microsoft Edge WebView2 `158.0.4370.33` | Installed; enables lightweight Tauri v2 desktop shell |
| Python | `3.14.6` (`C:\Python314\python.exe`) | Installed with core scientific stack |
| Python Scientific Packages | `numpy 2.5.2`, `scipy 1.18.1`, `pandas 3.1.1`, `sympy 1.14.0`, `scikit-learn 1.9.1`, `matplotlib 3.11.2`, `contourpy 1.4.0`, `pillow 12.3.0`, `h5py 3.16.0`, `xlsxwriter 3.3.1`, `pypdf 7.0.1`, `lxml 6.1.1`, `pydantic 2.13.4` | All pre-installed and immediately runnable offline |
| Browser Automation | `playwright 1.64.1` + local Chromium binaries (`chromium-1248`) | Ready for automated UI & E2E verification |
| Missing Local Python Packages | `openpyxl`, `fastapi`, `pywebview` | Not installed; `.xlsx` reading can be implemented cleanly via stdlib `zipfile` + `lxml`/`xml.etree.ElementTree`, and IPC can use stdlib `http.server` / JSON-RPC over stdio without extra Python dependencies |

## 3. Identified Risks, Gaps & Mitigations

1. **Greenfield Complexity Risk:** Building an end-to-end scientific workstation across worksheets, graphing, fitting, signal/peak/stats/matrix/image analysis, figure composition, export, and packaging requires disciplined milestone sequencing.
   - *Mitigation:* Follow the Priority 0 -> Priority 6 sequence strictly, maintaining a single clean data model and verifying every feature with unit, scientific validation, and Playwright UI tests before marking status `Verified`.
2. **Offline / Network Permission Boundary:** Installing npm packages (`react`, `vite`, `typescript`, `vitest`, `lucide-react`, `@tauri-apps/*`) and Rust Tauri crates requires network access outside the sandbox.
   - *Mitigation:* Keep the Python scientific engine (`engine/`) 100% dependency-free beyond already-installed packages (`numpy`, `scipy`, `pandas`, `sympy`, `matplotlib`, `contourpy`, `pillow`, `xlsxwriter`, `lxml`, stdlib), build & validate the scientific kernel first, and isolate npm/Cargo fetches to explicit install commands.
3. **Numerical & Data Integrity Risks:** Hand-rolled JS curve fitting or naive CSV parsing silently corrupts edge cases (comma decimals, missing values, collinear fits, log-zero axes).
   - *Mitigation:* Route fitting, ODE/signal/FFT/stats/matrix/image/vector-export operations through verified Python `scipy`/`numpy`/`sympy`/`pandas`/`matplotlib` kernels with strict input validation, convergence diagnostics, and analytical unit test vectors.
4. **Standalone Windows Packaging Risk:** End-user Windows machines may not have Python installed.
   - *Mitigation:* Design the Tauri desktop host to communicate with a single-protocol scientific engine sidecar (`stdin`/`stdout` JSON-RPC or local loopback HTTP) that supports both local Python runtime in development and frozen/bundled executable packaging (`PyInstaller` / embeddable Python) for release builds.

## 4. Immediate Next Actions

1. Initialize Git checkpoints and author complete Phase Zero engineering documentation (`docs/*.md`).
2. Implement **Priority 0 & 4 Foundation (`engine/`)**: the verified Python Scientific Kernel covering project validation, data import (CSV/TSV/TXT/JSON/XLSX), data transforms, curve fitting, peak analysis, FFT/signal processing, descriptive & inferential statistics, matrix/contour ops, image ROI analysis, knife-edge beam analysis, and publication export (SVG/PDF/PNG/JPEG/TIFF/XLSX/CSV).
3. Scaffold the React + TypeScript + Vite frontend and Tauri v2 Windows desktop shell (`src/`, `src-tauri/`).
4. Progressively wire and verify the complete workspace, workbook, graph editor, analysis tools, figure studio, automation, and packaging.
