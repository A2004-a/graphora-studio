# Contributing to GRAPHORA STUDIO

Thank you for contributing to GRAPHORA STUDIO. Please follow the guidelines below to keep numerical reliability, UI responsiveness, and code quality high.

## Development Workflow

1. Fork or branch from `main`.
2. Install frontend and Python dependencies:
   ```bash
   npm install
   pip install -r engine/requirements.txt
   ```
3. Make focused, well-tested changes without breaking existing `.graphora` project schema backward compatibility.
4. Keep source workbook datasets immutable during visualization decimation, plotting, and analysis transforms.

## Engineering Standards

- **Scientific Accuracy:** Prefer established algorithms (`scipy`, `numpy`, `sympy`, `scikit-learn`) and surface explicit diagnostics (uncertainties, residuals, warnings, convergence flags) rather than silent fallbacks.
- **UI & Canvas Precision:** Keep Graph/Figure editors responsive, avoid duplicated geometry/selection helpers (share logic via `src/core/graph/editorEngine.ts`), and support Light, Dark, and System themes via CSS tokens.
- **No Unverified Claims:** Document only implemented, tested functionality.

## Required Checks Before Opening a Pull Request

Run all checks after your final edit:

```bash
npm run self-test
python launch_graphora.py --self-test
```

If you modify Rust code in `src-tauri/`, also verify:

```bash
cd src-tauri && cargo clippy -- -D warnings && cargo check --all-targets
```

If you modify interactive workflows or UI views, also verify:

```bash
python tests/e2e/test_app_e2e.py --cleanup
```
