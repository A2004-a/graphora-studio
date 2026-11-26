"""HTTP and stdio JSON server exposing the Graphora Scientific Kernel."""

from __future__ import annotations

import argparse
import importlib
import json
import os
import socket
import sys
import threading
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable

from . import __version__

_ROUTE_SPECS: dict[str, tuple[str, str]] = {
    "/api/v1/import": (".importer", "inspect_and_import"),
    "/api/v1/import/batch": (".importer", "import_batch"),
    "/api/v1/fit": (".fitting", "fit_curve"),
    "/api/v1/peaks": (".peaks", "analyze_peaks"),
    "/api/v1/math": (".calculus", "run_math_operation"),
    "/api/v1/fft": (".fft_signal", "compute_fft"),
    "/api/v1/stats": (".statistics_engine", "run_statistical_test"),
    "/api/v1/lab/knife-edge": (".lab_physics", "analyze_knife_edge_beam"),
    "/api/v1/lab/uncertainty": (".lab_physics", "propagate_uncertainty"),
    "/api/v1/matrix": (".matrix_ops", "process_matrix"),
    "/api/v1/image/inspect": (".image_ops", "inspect_image"),
    "/api/v1/image/roi": (".image_ops", "analyze_image_roi"),
    "/api/v1/image/process": (".image_ops", "process_image"),
    "/api/v1/image/particles": (".image_ops", "detect_image_particles"),
    "/api/v1/image/auto-digitize": (".image_ops", "auto_digitize_curve"),
    "/api/v1/numerical": (".numerical_lab", "run_numerical_solver"),
    "/api/v1/export/graph": (".exporter", "export_graph_or_figure"),
    "/api/v1/export/data": (".exporter", "export_workbook_data"),
    "/api/v1/export/report": (".report_export", "export_scientific_report"),
    "/api/v1/script/run": (".scripting", "execute_automation_script"),
    "/api/v1/units/list": (".units", "list_supported_units"),
    "/api/v1/units/convert": (".units", "convert_units"),
    "/api/v1/symbolic": (".symbolic_math", "run_symbolic_math"),
    "/api/v1/signal/advanced": (".signal_advanced", "run_advanced_signal"),
    "/api/v1/regression/advanced": (".regression_advanced", "run_advanced_regression"),
    "/api/v1/stats/simulate": (".regression_advanced", "run_bootstrap_or_monte_carlo"),
    "/api/v1/compare": (".regression_advanced", "compare_datasets"),
    "/api/v1/explore": (".data_explorer", "explore_worksheet"),
}
_ROUTE_CACHE: dict[str, Callable[[dict[str, Any]], dict[str, Any]]] = {}


def _resolve_handler(route: str) -> Callable[[dict[str, Any]], dict[str, Any]] | None:
    cached = _ROUTE_CACHE.get(route)
    if cached is not None:
        return cached
    spec = _ROUTE_SPECS.get(route)
    if spec is None:
        return None
    mod_rel, attr_name = spec
    module = importlib.import_module(mod_rel, package=__package__ or "graphora_engine")
    target = getattr(module, attr_name)
    handler: Callable[[dict[str, Any]], dict[str, Any]]
    if route == "/api/v1/units/list":
        def _units_list(_payload: dict[str, Any]) -> dict[str, Any]:
            return {"dimensions": target()}

        handler = _units_list
    else:
        handler = target
    _ROUTE_CACHE[route] = handler
    return handler


def _is_validation_error(exc: Exception) -> bool:
    val_mod = sys.modules.get("graphora_engine.validation")
    val_cls = getattr(val_mod, "ValidationError", None) if val_mod is not None else None
    return isinstance(val_cls, type) and isinstance(exc, val_cls)


def _prewarm_modules() -> None:
    pkg = __package__ or "graphora_engine"
    for mod_rel in (".importer", ".fitting", ".statistics_engine", ".exporter"):
        try:
            importlib.import_module(mod_rel, package=pkg)
        except Exception:
            pass


class _KernelHTTPServer(ThreadingHTTPServer):
    """HTTP server with exclusive address binding on Windows to prevent silent port shadowing."""

    allow_reuse_address = False

    def server_bind(self) -> None:
        if os.name == "nt":
            exclusive_opt = getattr(socket, "SO_EXCLUSIVEADDRUSE", None)
            if isinstance(exclusive_opt, int):
                self.socket.setsockopt(socket.SOL_SOCKET, exclusive_opt, 1)
        super().server_bind()


def dispatch(route: str, payload: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    if route == "/api/v1/health":
        return 200, {"ok": True, "version": __version__, "engine": "python-scipy-numpy-sympy"}
    handler = _resolve_handler(route)
    if not handler:
        return 404, {"ok": False, "error": f"Unknown route: {route}"}
    try:
        result = handler(payload)
        return 200, {"ok": True, "data": result}
    except Exception as exc:
        if _is_validation_error(exc):
            return 400, {"ok": False, "error": str(exc), "kind": "ValidationError"}
        return 500, {
            "ok": False,
            "error": str(exc),
            "kind": type(exc).__name__,
            "traceback": traceback.format_exc(limit=6),
        }


class _RequestHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:
        return  # suppress noisy stderr logging in background server

    def _send_json(self, code: int, body: dict[str, Any]) -> None:
        raw = json.dumps(body, allow_nan=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self) -> None:
        self._send_json(204, {})

    def do_GET(self) -> None:
        if self.path == "/api/v1/health":
            code, body = dispatch("/api/v1/health", {})
            self._send_json(code, body)
        else:
            self._send_json(404, {"ok": False, "error": f"Not found: {self.path}"})

    def do_POST(self) -> None:
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            payload = json.loads(raw.decode("utf-8"))
        except Exception as exc:
            self._send_json(400, {"ok": False, "error": f"Invalid JSON request body: {exc}"})
            return
        code, body = dispatch(self.path, payload if isinstance(payload, dict) else {})
        self._send_json(code, body)


def run_self_test() -> int:
    """Execute built-in scientific kernel self-test across all analytical modules."""
    import unittest
    from pathlib import Path

    tests_dir = Path(__file__).resolve().parents[1] / "tests"
    suite = unittest.defaultTestLoader.discover(str(tests_dir))
    runner = unittest.TextTestRunner(verbosity=2)
    result = runner.run(suite)
    return 0 if result.wasSuccessful() else 1


def main() -> None:
    parser = argparse.ArgumentParser(description="Graphora Studio Scientific Kernel")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--stdio", action="store_true", help="Run single-shot JSON-RPC over stdin/stdout")
    parser.add_argument("--self-test", action="store_true", help="Run full scientific engine self-test and exit")
    args = parser.parse_args()

    if args.self_test:
        sys.exit(run_self_test())

    if args.stdio:
        for line in sys.stdin:
            line = line.strip()
            if not line:
                continue
            req = json.loads(line)
            code, body = dispatch(req.get("route", ""), req.get("payload", {}))
            sys.stdout.write(json.dumps({"id": req.get("id"), "status": code, **body}, allow_nan=False) + "\n")
            sys.stdout.flush()
        return

    server = _KernelHTTPServer((args.host, args.port), _RequestHandler)
    threading.Thread(target=_prewarm_modules, daemon=True, name="graphora-prewarm").start()
    print(f"Graphora Scientific Kernel listening on http://{args.host}:{args.port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
