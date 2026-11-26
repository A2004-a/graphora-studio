"""Unified launcher for GRAPHORA STUDIO (Scientific Kernel + Vite UI + Desktop Shell)."""

from __future__ import annotations

import os
import shutil
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ENGINE_ENTRY = ROOT / "engine" / "main.py"
TAURI_DEBUG_EXE = ROOT / "src-tauri" / "target" / "debug" / "graphora-studio.exe"
TAURI_RELEASE_EXE = ROOT / "src-tauri" / "target" / "release" / "graphora-studio.exe"


def _is_port_listening(host: str, port: int) -> bool:
    family = socket.AF_INET6 if ":" in host else socket.AF_INET
    with socket.socket(family, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.4)
        return sock.connect_ex((host, port)) == 0


def _http_ok(url: str) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=1.5) as resp:
            return resp.status == 200
    except Exception:
        return False


def wait_for_service(
    url: str,
    proc: subprocess.Popen | None,
    name: str,
    timeout_s: float = 30.0,
) -> bool:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        if proc is not None and proc.poll() is not None:
            print(
                f"Error: {name} exited unexpectedly with code {proc.returncode}.",
                file=sys.stderr,
            )
            return False
        if _http_ok(url):
            return True
        time.sleep(0.25)
    print(f"Error: {name} failed to respond at {url}.", file=sys.stderr)
    return False


def _terminate_tree(proc: subprocess.Popen | None) -> None:
    if proc is None or proc.poll() is not None:
        return
    proc.terminate()
    try:
        proc.wait(timeout=3)
        return
    except subprocess.TimeoutExpired:
        pass
    if os.name == "nt":
        try:
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                timeout=4,
                check=False,
            )
        except Exception:
            pass
    try:
        proc.kill()
        proc.wait(timeout=2)
    except Exception:
        pass


def main() -> int:
    if "--check" in sys.argv:
        print("Launcher check OK:", ROOT)
        return 0

    if TAURI_RELEASE_EXE.exists():
        print(f"Launching release desktop binary: {TAURI_RELEASE_EXE}")
        return subprocess.call([str(TAURI_RELEASE_EXE)], cwd=str(ROOT))

    env = os.environ.copy()
    env["PYTHONPATH"] = str(ROOT / "engine")

    kernel: subprocess.Popen | None = None
    vite: subprocess.Popen | None = None

    try:
        if _http_ok("http://127.0.0.1:8765/api/v1/health"):
            print("Reusing running GRAPHORA STUDIO Scientific Kernel (port 8765).")
        else:
            print("Starting GRAPHORA STUDIO Scientific Kernel (port 8765)...")
            kernel = subprocess.Popen(
                [sys.executable, str(ENGINE_ENTRY), "--port", "8765"],
                cwd=str(ROOT),
                env=env,
            )
            if not wait_for_service("http://127.0.0.1:8765/api/v1/health", kernel, "Scientific Kernel", 30.0):
                return 1

        if _http_ok("http://127.0.0.1:1420/"):
            print("Reusing running GRAPHORA STUDIO Vite Frontend (port 1420).")
        elif _is_port_listening("::1", 1420) and not _is_port_listening("127.0.0.1", 1420):
            print(
                "Error: Port 1420 is occupied on IPv6 [::1] by a stale Vite instance. "
                "Stop the old Node/Vite process and relaunch.",
                file=sys.stderr,
            )
            return 1
        else:
            print("Starting GRAPHORA STUDIO Vite Frontend (http://127.0.0.1:1420)...")
            vite_bin = ROOT / "node_modules" / "vite" / "bin" / "vite.js"
            node_exe = shutil.which("node")
            if vite_bin.exists() and node_exe:
                vite_cmd = [node_exe, str(vite_bin), "--host", "127.0.0.1"]
            elif os.name == "nt":
                vite_cmd = ["cmd", "/c", "npm", "run", "dev", "--", "--host", "127.0.0.1"]
            else:
                vite_cmd = ["npm", "run", "dev", "--", "--host", "127.0.0.1"]
            vite = subprocess.Popen(vite_cmd, cwd=str(ROOT))
            if not wait_for_service("http://127.0.0.1:1420/", vite, "Vite dev server", 30.0):
                return 1

        if TAURI_DEBUG_EXE.exists() and "--self-test" not in sys.argv:
            print(f"Launching GRAPHORA STUDIO Desktop Window: {TAURI_DEBUG_EXE}")
            return subprocess.call([str(TAURI_DEBUG_EXE)], cwd=str(ROOT))

        if "--self-test" in sys.argv:
            if not _http_ok("http://127.0.0.1:1420/api/v1/health"):
                print("Error: Vite /api proxy to kernel port 8765 failed.", file=sys.stderr)
                return 1
            print("Launcher self-test OK: Kernel + Vite IPv4 + /api proxy verified.")
            return 0

        print("GRAPHORA STUDIO running at http://127.0.0.1:1420 (Ctrl+C to stop)")
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        return 0
    finally:
        _terminate_tree(vite)
        _terminate_tree(kernel)


if __name__ == "__main__":
    exit_code = main()
    if exit_code != 0:
        sys.exit(exit_code)
