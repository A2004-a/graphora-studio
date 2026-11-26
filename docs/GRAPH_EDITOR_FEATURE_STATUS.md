# GRAPHORA STUDIO — Graph Editor Feature Status Matrix

*Updated post-implementation and verification.*

| Capability Area | Implementation Modules | Verification Evidence | Status |
|---|---|---|---|
| Graph Workspace, Rulers, Guides, Grid & Smart Snap | `GraphView.tsx`, `PrecisionRulers.tsx`, `editorEngine.ts` | `editorEngine.test.ts` + E2E Step 27 (`Objects`, `Rulers`, `Grid`, `Snap`) | Verified |
| Physical Dimensions, Units (`px/in/cm/mm`), DPI, Aspect Lock & Presets | `project.ts`, `editorEngine.ts`, `stylePresets.ts`, `FigureStudioView.tsx`, `WorkspaceModals.tsx` | `editorEngine.test.ts` unit conversion (`in`/`cm`/`mm`/`px` @ 300 DPI) + modal sync | Verified |
| Hierarchical Object Explorer, Layers & Z-Order | `GraphObjectPanel.tsx`, `GraphView.tsx`, `FigureStudioView.tsx` | `editorEngine.test.ts` (`reorderZOrder`) + E2E Step 27 drawers | Verified |
| Multi-Select, 8-Handle Resize, Align, Distribute, Grouping & Arrow Nudge | `editorEngine.ts`, `GraphView.tsx`, `FigureStudioView.tsx` | `editorEngine.test.ts` (`alignBoxes`, `distributeBoxes` w/ lock) + E2E | Verified |
| Multi-Panel Composer (`1x1..3x3`), Borders & Vector Shapes | `FigureStudioView.tsx`, `exporter.py` | Python `test_v2_scientific_numerical_linalg_image_stats_and_exports` + E2E Step 5 & 27 | Verified |
| Opt-In Linked Axes Across Figure Panels (`X`/`Y`/`Both`) | `FigureStudioView.tsx`, `project.ts` | Typechecked + E2E Step 27 (`Link Axes`) | Verified |
| Extended Axes, Symbols (`star`/`hexagon`), Asymmetric Errors, Fill, Legend & ColorBar | `axisMath.ts`, `GraphView.tsx`, `PropertiesInspector.tsx`, `projectManager.ts`, `exporter.py` | `editorEngine.test.ts` + Python EPS/colorbar/asymmetric error test | Verified |
| Rich Sci-Text & TeX Macros (`\alpha`, `^2`, `_max`), Palettes & WCAG Contrast | `editorEngine.ts`, `stylePresets.ts`, `PropertiesInspector.tsx`, `exporter.py` | `editorEngine.test.ts` (`parseRichSciText`, `computeContrastRatio`) + Python SVG/EPS | Verified |
| Context Menus, EPS/SVG/PDF Export, CSS RGBA Parity & Print Layout Preview | `GraphContextMenu.tsx`, `WorkspaceModals.tsx`, `exporter.py` | Python EPS + `rgba()` rect test + E2E Step 27 `Preview Render` & `eps` export | Verified |
