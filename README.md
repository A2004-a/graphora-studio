# GRAPHORA STUDIO

**Scientific Graphing, Data Analysis, Numerical Computing, and Publication Figure Desktop Application**

GRAPHORA STUDIO is an independent desktop scientific workbench combining interactive worksheets, precision multi-layer graphing, SciPy/SymPy numerical analysis, image/matrix diagnostics, vector multi-panel figure composition, and publication-grade export in one unified `.graphora` project model.

---

## Downloads

Standalone desktop applications (with the Python/SciPy/SymPy/Matplotlib Scientific Kernel bundled — no separate Python installation required) are available on [GitHub Releases](https://github.com/A2004-a/graphora-studio/releases/latest) and built via [GitHub Actions](https://github.com/A2004-a/graphora-studio/actions/workflows/build-apps.yml):

| Platform | Architecture | Package / Format | Download Link |
|---|---|---|---|
| **Windows** | `x64` (`Windows 10/11`) | NSIS Setup Installer (`.exe`) | [Graphora-Studio-windows-x64-setup.exe](https://github.com/A2004-a/graphora-studio/releases/latest/download/Graphora-Studio-windows-x64-setup.exe) |
| **Windows** | `x64` (`Windows 10/11`) | Windows Installer (`.msi`) | [Graphora-Studio-windows-x64.msi](https://github.com/A2004-a/graphora-studio/releases/latest/download/Graphora-Studio-windows-x64.msi) |
| **macOS** | `arm64` (`Apple Silicon`) | Disk Image (`.dmg`) | [Graphora-Studio-macos-arm64.dmg](https://github.com/A2004-a/graphora-studio/releases/latest/download/Graphora-Studio-macos-arm64.dmg) |
| **macOS** | `arm64` (`Apple Silicon`) | App Bundle Archive (`.app.tar.gz`) | [Graphora-Studio-macos-arm64.app.tar.gz](https://github.com/A2004-a/graphora-studio/releases/latest/download/Graphora-Studio-macos-arm64.app.tar.gz) |
| **Linux** | `x64` (`Portable`) | AppImage (`.AppImage`) | [Graphora-Studio-linux-x64.AppImage](https://github.com/A2004-a/graphora-studio/releases/latest/download/Graphora-Studio-linux-x64.AppImage) |
| **Linux** | `amd64` (`Debian / Ubuntu`) | Debian Package (`.deb`) | [Graphora-Studio-linux-amd64.deb](https://github.com/A2004-a/graphora-studio/releases/latest/download/Graphora-Studio-linux-amd64.deb) |
| **Linux** | `x86_64` (`Fedora / RHEL`) | RPM Package (`.rpm`) | [Graphora-Studio-linux-x86_64.rpm](https://github.com/A2004-a/graphora-studio/releases/latest/download/Graphora-Studio-linux-x86_64.rpm) |

> **Releases & CI Builds:** View release notes on the [Releases Page](https://github.com/A2004-a/graphora-studio/releases/latest) or download latest branch artifacts from [Build Desktop Applications](https://github.com/A2004-a/graphora-studio/actions/workflows/build-apps.yml).

---

## Key Capabilities

- **Scientific Workbooks & Data Cleaning:** Spreadsheet grid with column roles (`X`, `Y`, `Z`, `Y Error`, `X Error`, `Label`), formula evaluation (`POWER`, `CEILING`, column formulas), find/replace, missing-value imputation, deduplication, safe domain transforms, binning, outlier detection, and multi-format import (`CSV`, `TSV`, `TXT`, `JSON`, `XLSX`, Clipboard).
- **40+ Scientific Chart Types:** Line, Scatter, Line + Symbol, Area, Stacked Area, Column/Bar/Horizontal Bar, Stacked & Grouped Bars, Histogram, ECDF, KDE Density, Normal Q-Q & P-P Plots, Waterfall, Error Bar, Box, Violin, Stem, Step, Bubble, 2D Vector Quiver, RK2 Streamline Flow, Pareto, Strip/Swarm, Rose, Residuals, Bode, Nyquist, Polar, Radar, Ternary, Pie/Doughnut, Heatmap, Contour, Spectrogram, and interactive 3D Surface/Scatter/Trajectory views.
- **Precision Graph Editor & Figure Composer:** Collapsible Object Explorer & Layer Hierarchy, horizontal/vertical unit rulers (`px`/`in`/`cm`/`mm`), draggable guides, workspace grid & smart snapping, multi-selection with 8-handle resize, align & distribute tools, grouping, optical/scientific vector shapes (`rect`, `circle`, `ellipse`, `line`, `arrow`, `bracket`, `scalebar`, `colorbar`), opt-in cross-panel Linked Axes (`X`, `Y`, `Both`), WCAG 2.1 contrast checking, and TeX-style Greek/superscript/subscript typography.
- **Computational Scientific Kernel (Python):**
  - Nonlinear & linear curve fitting (`curve_fit`, multi-Gaussian, polynomial, custom SymPy models) with confidence bands and fit reports.
  - Peak detection & FWHM integration, FFT / power spectra, Butterworth digital filtering, derivative/integral calculus, and symbolic algebra/calculus.
  - Inferential statistics (parametric, Kruskal-Wallis, Kendall, permutation, two-way ANOVA, distribution fitting), Ridge regression, bootstrap/Monte Carlo simulation, and knife-edge Gaussian laser beam profiling.
  - ODE / Root / Parameter Sweep numerical solvers and matrix linear algebra / 2D heatmap reconstruction.
  - Scientific image processing (grayscale, filters, edge detection, particle detection, physical scale calibration, interactive Plot Digitizer).
- **Publication Export & Reproducibility:** Native Matplotlib vector & high-DPI export (`SVG`, `PDF`, `EPS`, `PNG`, `TIFF`, `JPEG`), single-panel cropping, live render preview, print layout sheets, tabular export (`CSV`, `TSV`, `TXT`, `XLSX`, `JSON`), HTML lab reports, and sandboxed Python automation scripts.

---

## Architecture

| Layer | Technology | Location |
|---|---|---|
| Desktop Shell | Tauri v2 (Rust + WebView2) | [`src-tauri/`](src-tauri/) |
| Frontend & Canvas Engine | React 18, TypeScript 5, Vite 6, HTML5 Canvas/SVG | [`src/`](src/) |
| Scientific Kernel | Python 3, NumPy, SciPy, SymPy, Matplotlib, Pillow, scikit-learn, XlsxWriter | [`engine/`](engine/) |
| Unified Launcher | Python process supervisor (Kernel + Vite / Tauri) | [`launch_graphora.py`](launch_graphora.py) |
| Automated Verification | Vitest + Python `unittest` + Playwright E2E + Cargo | [`tests/`](tests/), [`engine/tests/`](engine/tests/) |

---

## Prerequisites

- **Node.js** >= 20 and **npm**
- **Python** >= 3.11 (tested on Python 3.14)
- **Rust** toolchain (`cargo`, `rustc`) — only needed for building/running the native Tauri desktop shell

---

## Quick Start

### 1. Install Dependencies

```bash
npm install
pip install -r engine/requirements.txt
```

Optional (for running Playwright browser end-to-end tests):

```bash
pip install -r tests/requirements-e2e.txt
python -m playwright install chromium
```

### 2. Run the Application

Run via the unified launcher (starts the Python Scientific Kernel on port `8765`, Vite frontend on `http://127.0.0.1:1420`, and launches the Tauri desktop binary if built):

```bash
python launch_graphora.py
```

Or run Tauri development mode directly:

```bash
npm run tauri:dev
```

Or build the production Windows installer/binary:

```bash
npm run tauri:build
```

---

## Verification & Testing

Run the full TypeScript check, production frontend bundle, Vitest unit suites, and Python scientific kernel test suite:

```bash
npm run self-test
```

Run individual verification suites:

```bash
# Launcher + Kernel + Vite proxy health verification
python launch_graphora.py --self-test

# Rust clippy & check
cd src-tauri && cargo clippy --offline -- -D warnings && cargo check --offline --all-targets

# End-to-end browser workflow suite (27 steps)
python tests/e2e/test_app_e2e.py --cleanup
```

---

## Documentation Index

- [`PRODUCT.md`](PRODUCT.md) — Product charter, scientific truth principles, and positioning
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) & [`docs/GRAPH_EDITOR_ARCHITECTURE.md`](docs/GRAPH_EDITOR_ARCHITECTURE.md) — System and Figure/Graph object architecture
- [`docs/FEATURE_STATUS.md`](docs/FEATURE_STATUS.md) & [`docs/GRAPH_EDITOR_FEATURE_STATUS.md`](docs/GRAPH_EDITOR_FEATURE_STATUS.md) — Verified feature matrix
- [`docs/SCIENTIFIC_VALIDATION.md`](docs/SCIENTIFIC_VALIDATION.md) & [`docs/TESTING_PLAN.md`](docs/TESTING_PLAN.md) — Validation methodology and test coverage

---

## Contributing & Security

- Please read [`CONTRIBUTING.md`](CONTRIBUTING.md) and [`CODE_OF_CONDUCT.md`](CODE_OF_CONDUCT.md) before opening a pull request.
- For security disclosures, see [`SECURITY.md`](SECURITY.md).
- Licensed under the [`MIT License`](LICENSE).
