"""Unified launcher for GRAPHORA STUDIO (Scientific Kernel + Vite UI + Desktop Shell)."""

from __future__ import annotations

import json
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
_EXE_NAME = "graphora-studio.exe" if os.name == "nt" else "graphora-studio"
TAURI_DEBUG_EXE = ROOT / "src-tauri" / "target" / "debug" / _EXE_NAME
TAURI_RELEASE_EXE = ROOT / "src-tauri" / "target" / "release" / _EXE_NAME


def _is_port_listening(host: str, port: int) -> bool:
    family = socket.AF_INET6 if ":" in host else socket.AF_INET
    with socket.socket(family, socket.SOCK_STREAM) as sock:
        sock.settimeout(0.4)
        return sock.connect_ex((host, port)) == 0


_DIRECT_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _http_ok(url: str) -> bool:
    try:
        with _DIRECT_OPENER.open(url, timeout=1.5) as resp:
            return resp.status == 200
    except Exception:
        return False


def _is_kernel_healthy(url: str) -> bool:
    try:
        with _DIRECT_OPENER.open(url, timeout=1.5) as resp:
            if resp.status != 200:
                return False
            data = json.loads(resp.read().decode("utf-8"))
            return isinstance(data, dict) and data.get("ok") is True and "engine" in data
    except Exception:
        return False


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def wait_for_service(
    url: str,
    proc: subprocess.Popen | None,
    name: str,
    timeout_s: float = 45.0,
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


def _is_graphora_ui(url: str) -> bool:
    try:
        with _DIRECT_OPENER.open(url, timeout=1.5) as resp:
            if resp.status != 200:
                return False
            html = resp.read(8192).decode("utf-8", errors="ignore")
            return "GRAPHORA STUDIO" in html or "root" in html
    except Exception:
        return False


def main() -> int:
    if "--check" in sys.argv:
        print("Launcher check OK:", ROOT)
        return 0

    self_test = "--self-test" in sys.argv
    web_mode = "--web" in sys.argv
    desktop_mode = TAURI_DEBUG_EXE.exists() and not self_test and not web_mode
    if TAURI_RELEASE_EXE.exists() and not self_test and not web_mode:
        print(f"Launching release desktop binary: {TAURI_RELEASE_EXE}", flush=True)
        return subprocess.call([str(TAURI_RELEASE_EXE)], cwd=str(ROOT))

    kernel_port = _find_free_port() if self_test else 8765
    vite_port = _find_free_port() if self_test else 1420

    env = os.environ.copy()
    env["PYTHONPATH"] = str(ROOT / "engine")
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    env["GRAPHORA_PYTHON"] = sys.executable

    kernel: subprocess.Popen | None = None
    vite: subprocess.Popen | None = None
    desktop: subprocess.Popen | None = None

    try:
        if not self_test and _is_kernel_healthy(f"http://127.0.0.1:{kernel_port}/api/v1/health"):
            print(f"Reusing running GRAPHORA STUDIO Scientific Kernel (port {kernel_port}).", flush=True)
        else:
            if not self_test and (_is_port_listening("127.0.0.1", kernel_port) or _is_port_listening("::1", kernel_port)):
                fallback_port = _find_free_port()
                print(
                    f"Port {kernel_port} is busy or unresponsive; starting Scientific Kernel on port {fallback_port}...",
                    flush=True,
                )
                kernel_port = fallback_port
            env["GRAPHORA_API_PORT"] = str(kernel_port)
            env["GRAPHORA_EXTERNAL_KERNEL_PORT"] = str(kernel_port)
            print(f"Starting GRAPHORA STUDIO Scientific Kernel (port {kernel_port})...", flush=True)
            kernel = subprocess.Popen(
                [sys.executable, "-B", str(ENGINE_ENTRY), "--port", str(kernel_port)],
                cwd=str(ROOT),
                env=env,
                stdin=subprocess.DEVNULL,
            )
            if not wait_for_service(f"http://127.0.0.1:{kernel_port}/api/v1/health", kernel, "Scientific Kernel", 45.0):
                return 1

        env["GRAPHORA_API_PORT"] = str(kernel_port)
        env["GRAPHORA_EXTERNAL_KERNEL_PORT"] = str(kernel_port)

        vite_live = not self_test and _is_graphora_ui(f"http://127.0.0.1:{vite_port}/")
        if vite_live and (desktop_mode or _is_kernel_healthy(f"http://127.0.0.1:{vite_port}/api/v1/health")):
            print(f"Reusing running GRAPHORA STUDIO Vite Frontend (port {vite_port}).", flush=True)
        else:
            if not self_test and (
                _http_ok(f"http://127.0.0.1:{vite_port}/")
                or _is_port_listening("127.0.0.1", vite_port)
                or _is_port_listening("::1", vite_port)
            ):
                if desktop_mode:
                    print(
                        f"Error: Port {vite_port} is occupied by an incompatible or unresponsive process. "
                        "Close the conflicting process or pass --web to launch browser UI on a free port.",
                        file=sys.stderr,
                    )
                    return 1
                fallback_vite = _find_free_port()
                print(
                    f"Port {vite_port} is occupied; starting Vite Frontend on http://127.0.0.1:{fallback_vite}...",
                    flush=True,
                )
                vite_port = fallback_vite

            print(f"Starting GRAPHORA STUDIO Vite Frontend (http://127.0.0.1:{vite_port})...", flush=True)
            vite_bin = ROOT / "node_modules" / "vite" / "bin" / "vite.js"
            node_exe = shutil.which("node")
            if vite_bin.exists() and node_exe:
                vite_cmd = [node_exe, str(vite_bin), "--host", "127.0.0.1", "--port", str(vite_port), "--strictPort"]
            elif os.name == "nt":
                vite_cmd = ["cmd", "/c", "npm", "run", "dev", "--", "--host", "127.0.0.1", "--port", str(vite_port), "--strictPort"]
            else:
                vite_cmd = ["npm", "run", "dev", "--", "--host", "127.0.0.1", "--port", str(vite_port), "--strictPort"]
            vite = subprocess.Popen(
                vite_cmd,
                cwd=str(ROOT),
                env=env,
                stdin=subprocess.DEVNULL,
            )
            if not wait_for_service(f"http://127.0.0.1:{vite_port}/", vite, "Vite dev server", 45.0):
                return 1

        if desktop_mode:
            print(f"Launching GRAPHORA STUDIO Desktop Window: {TAURI_DEBUG_EXE}", flush=True)
            print(
                f"GRAPHORA STUDIO active (Kernel :{kernel_port}, UI :{vite_port}). Close the desktop window or press Ctrl+C to stop.",
                flush=True,
            )
            desktop = subprocess.Popen([str(TAURI_DEBUG_EXE)], cwd=str(ROOT), env=env)
            return desktop.wait()

        if self_test:
            if not wait_for_service(
                f"http://127.0.0.1:{vite_port}/api/v1/health",
                vite,
                f"Vite /api proxy to kernel port {kernel_port}",
                15.0,
            ):
                return 1
            print(f"Launcher self-test OK: Kernel :{kernel_port} + Vite :{vite_port} + /api proxy verified.")
            return 0

        print(f"GRAPHORA STUDIO running at http://127.0.0.1:{vite_port} (Ctrl+C to stop)")
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        return 0
    finally:
        _terminate_tree(desktop)
        _terminate_tree(vite)
        _terminate_tree(kernel)


if __name__ == "__main__":
    exit_code = main()
    if exit_code != 0:
        sys.exit(exit_code)
