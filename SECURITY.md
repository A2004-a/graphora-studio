# Security Policy

## Architecture Security Model

- **Local Execution:** GRAPHORA STUDIO executes locally on desktop workstations; `.graphora` project files include integrity checksum verification on load.
- **Localhost IPC Only:** The Python Scientific Kernel binds to `127.0.0.1` loopback interfaces (`launch_graphora.py` / Tauri sidecar) without exposing external network listeners.
- **Expression & Script Guardrails:** Symbolic formula parsing and automation script execution restrict unsafe builtins and code-injection vectors (`engine/graphora_engine/symbolic_math.py`, `engine/graphora_engine/scripting.py`).

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities involving arbitrary code execution, path traversal, or privilege escalation.

Instead, report suspected vulnerabilities privately via GitHub Security Advisories (**Security → Advisories → Report a vulnerability**) with:
- A clear description of the affected component and attack surface.
- Minimal reproduction steps or proof-of-concept payload.
- Suggested remediation if known.
