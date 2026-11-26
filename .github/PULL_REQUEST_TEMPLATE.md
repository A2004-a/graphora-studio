## Summary

Describe the feature, scientific engine change, UI improvement, or bug fix and link related issues or design docs.

## Scope & Component Areas

- [ ] Frontend React / Canvas / Inspector (`src/`)
- [ ] Scientific Kernel Engine (`engine/`)
- [ ] Desktop Shell (`src-tauri/`)
- [ ] Tests & Documentation (`tests/`, `docs/`)

## Verification Checklist

- [ ] `npm run self-test` passes (`tsc --noEmit`, `vite build`, `vitest run`, `python engine/main.py --self-test`)
- [ ] `python launch_graphora.py --self-test` passes
- [ ] `python tests/e2e/test_app_e2e.py --cleanup` passes (for UI or end-to-end changes)
- [ ] `cd src-tauri && cargo clippy -- -D warnings` passes (for Rust changes)
- [ ] Relevant docs updated cleanly without unverified claims
