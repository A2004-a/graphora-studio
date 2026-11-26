"""Unified launcher for GRAPHORA STUDIO (Scientific Kernel + Vite UI + Desktop Shell)."""

from __future__ import annotations

import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ENGINE_ENTRY = ROOT / "engine" / "main.py"
TAURI_DEBUG_EXE = ROOT / "src-tauri" / "target" / "debug" / "graphora-studio.exe"
TAURI_RELEASE_EXE = ROOT / "src-tauri" / "target" / "release" / "graphora-studio.exe"


def wait_for_http(url: str, timeout_s: float = 30.0) -> bool:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=2) as resp:
                if resp.status == 200:
                    return True
        except Exception:
            time.sleep(0.25)
    return False


def main() -> int:
    if "--check" in sys.argv:
        print("Launcher check OK:", ROOT)
        return 0

    if TAURI_RELEASE_EXE.exists():
        print(f"Launching release desktop binary: {TAURI_RELEASE_EXE}")
        return subprocess.call([str(TAURI_RELEASE_EXE)], cwd=str(ROOT))

    env = os.environ.copy()
    env["PYTHONPATH"] = str(ROOT / "engine")

    print("Starting GRAPHORA STUDIO Scientific Kernel (port 8765)...")
    kernel = subprocess.Popen(
        [sys.executable, str(ENGINE_ENTRY), "--port", "8765"],
        cwd=str(ROOT),
        env=env,
    )

    print("Starting GRAPHORA STUDIO Vite Frontend (port 1420)...")
    vite_cmd = ["cmd", "/c", "npm", "run", "dev"] if os.name == "nt" else ["npm", "run", "dev"]
    vite = subprocess.Popen(vite_cmd, cwd=str(ROOT))

    try:
        if not wait_for_http("http://127.0.0.1:8765/api/v1/health", 30.0):
            print("Error: Scientific Kernel failed to respond on port 8765.", file=sys.stderr)
            return 1
        if not wait_for_http("http://127.0.0.1:1420/", 30.0):
            print("Error: Vite dev server failed to respond on port 1420.", file=sys.stderr)
            return 1

        if TAURI_DEBUG_EXE.exists():
            print(f"Launching GRAPHORA STUDIO Desktop Window: {TAURI_DEBUG_EXE}")
            return subprocess.call([str(TAURI_DEBUG_EXE)], cwd=str(ROOT))

        print("GRAPHORA STUDIO running at http://127.0.0.1:1420 (Ctrl+C to stop)")
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        return 0
    finally:
        for proc in (vite, kernel):
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()


if __name__ == "__main__":
    raise SystemExit(main())
