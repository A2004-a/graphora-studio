# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

delegated: Tauri v2 (Windows native desktop shell with WebView2) + React + TypeScript + Vite frontend + Python 3.14 Scientific Kernel (`numpy`, `scipy`, `pandas`, `sympy`, `matplotlib`, `contourpy`, `pillow`, `xlsxwriter`) + fast in-process TypeScript numerical/spreadsheet helpers.

## Users

Scientists, laboratory researchers, physicists, engineers, and quantitative analysts working on Windows desktops who import experimental datasets, organize worksheets, compute derived signals, generate publication-grade graphs, fit physical/statistical models, analyze peaks/FFTs/images/matrices, and export reproducible figures and datasets.

## Product Purpose

GRAPHORA STUDIO is an independent, integrated scientific graphing, data visualization, data analysis, numerical computing, and research desktop workspace built around the continuous workflow:
Import Data -> Organize Data -> Explore Data -> Plot Data -> Analyze Data -> Validate Results -> Refine Figures -> Export -> Reproduce.

## Positioning

A unified scientific workbench where worksheets, column roles, formulas, multi-layer interactive graphs, SciPy/SymPy numerical fitting, signal/peak/image/matrix analysis, figure composition, analysis history, and reproducible scripts operate on one live linked data model rather than disconnected single-purpose utilities.

## Operating Context

Windows desktop laboratory and research workstations (local `.graphora` project files, crash recovery, autosave, offline scientific computing, native file dialogs, high-DPI SVG/PDF/TIFF/PNG vector and raster export, CSV/TSV/TXT/XLSX/JSON data interoperability).

## Capabilities and Constraints

- Must prioritize numerical accuracy, data integrity (preserve source datasets; never silently reinterpret inputs or fabricate numbers), responsiveness (background execution for heavy analysis), and full offline standalone Windows execution.
- Must expose real validation diagnostics (convergence status, residuals, parameter uncertainties, degrees of freedom, assumptions, and error handling).

## Brand Commitments

- Name: **GRAPHORA STUDIO**
- Personality: Premium, precise, scientific, professional, modern, technical, reliable, intelligent, efficient, independent.
- Visual identity: Original scientific precision workbench identity; no copied trade dress or proprietary assets from commercial competitors.
- Themes: Light, Dark, and System themes applied consistently across UI chrome, worksheets, graphs, and inspectors.

## Evidence on Hand

- Workspace inspected on 2026-11-26 contained 0 pre-existing source files; all sample datasets, reference benchmarks, and automated test suites are authored with verifiable analytical ground truth.

## Product Principles

1. **Scientific Truth First:** Real algorithms (`scipy`, `numpy`, `sympy`, validated formulas), explicit assumptions, transparent uncertainties, and explicit error reporting.
2. **Non-Destructive Provenance:** Source datasets stay intact; transformations produce derived datasets with full analysis history logging.
3. **Integrated Live Document Graph:** Workbook columns, graphs, curve fits, statistics, and multi-panel figures remain structured and linked inside `.graphora` projects.
4. **Publication-Ready Precision:** Interactive editing in Canvas/SVG with crisp vector (`SVG`, `PDF`) and high-DPI raster (`PNG`, `JPEG`, `TIFF`) export.
5. **Responsive Desktop Craft:** Virtualized data views for large tables, background workers for heavy fits/FFTs/exports, and Light/Dark/System clarity.
