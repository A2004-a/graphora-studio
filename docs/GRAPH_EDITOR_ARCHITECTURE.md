# GRAPHORA STUDIO — Graph Editor & Vector Figure Architecture

Describes the upgraded object model, rendering pipeline, state interactions, and vector export contract.

---

## 1. Hierarchical Object & Layer Architecture

```text
FigureDocument / GraphDocument
 ├── Dimensions & Workspace: physicalWidth, physicalHeight, unit (px|in|cm|mm), dpi, aspectLocked, margins, grid, guides, rulers
 ├── Layers (ordered bottom -> top via `order`)
 │    ├── visible, locked, isolated, opacity, name
 │    └── Items / Curves / Annotations bound via `layerId` and optional `groupId` / `parentGroupId`
 ├── Linked Axis Groups (LinkedAxisConfig[])
 │    └── mode ('x'|'y'|'both'), memberGraphIds[] -> explicit opt-in synchronization of range/zoom/pan
 ├── Axes (AxisConfig[]) & ColorBar (ColorBarConfig)
 ├── Curves / Series (CurveSeries[]) — non-destructive reference to Workbook columns + LTTB view decimation
 ├── Legend (LegendConfig inside GraphStyle)
 └── Annotations & Vector Shapes (GraphAnnotation[] / FigureItem[])
```

## 2. Key Architectural Contracts

1. **Zero Data Mutation on Style/Decimation/Transform:** Visually smoothing, step-rendering, filling areas, or LTTB view-decimating never alters Workbook source arrays; Matplotlib vector exports (`SVG`, `PDF`, `EPS`) render full un-decimated scientific vectors.
2. **Bidirectional Explorer <-> Canvas Synchronization:** Selecting or multi-selecting objects (`selectedObject` + `selectedIds`) via canvas click, Shift-click, marquee, or `GraphObjectPanel` updates a unified selection state driving `PropertiesInspector`, Context Menus, Resize/Rotate handles, Alignment tools, and Layer z-ordering.
3. **Physical Unit Determinism:** Physical units (`in`, `cm`, `mm`) convert to canonical canvas/export dimensions cleanly via `toPixels(val, unit, dpi)` and `toInches(val, unit, dpi)` so Canvas preview proportions and Matplotlib vector `figsize` match strictly.
4. **Opt-In Axis Linking:** Panel axes only link when explicitly bound to a `LinkedAxisGroup` (`x`, `y`, or `both`), preventing silent unwanted rescaling of unrelated graphs.
5. **Unified History:** All object creation, move, resize, rotate, group, layer reorder, align, distribute, and style changes commit clean immutable snapshots to `useAppStore` undo/redo stacks (`recordUndo: true`).
