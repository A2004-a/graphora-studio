"""HTTP and stdio JSON server exposing the Graphora Scientific Kernel."""

from __future__ import annotations

import argparse
import json
import sys
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable

from . import __version__
from .calculus import run_math_operation
from .data_explorer import explore_worksheet
from .exporter import export_graph_or_figure, export_workbook_data
from .fft_signal import compute_fft
from .fitting import fit_curve
from .image_ops import analyze_image_roi, auto_digitize_curve, detect_image_particles, inspect_image, process_image
from .importer import import_batch, inspect_and_import
from .lab_physics import analyze_knife_edge_beam, propagate_uncertainty
from .matrix_ops import process_matrix
from .numerical_lab import run_numerical_solver
from .peaks import analyze_peaks
from .regression_advanced import (
    compare_datasets,
    run_advanced_regression,
    run_bootstrap_or_monte_carlo,
)
from .report_export import export_scientific_report
from .scripting import execute_automation_script
from .signal_advanced import run_advanced_signal
from .statistics_engine import run_statistical_test
from .symbolic_math import run_symbolic_math
from .units import convert_units, list_supported_units
from .validation import ValidationError

ROUTES: dict[str, Callable[[dict[str, Any]], dict[str, Any]]] = {
    "/api/v1/import": inspect_and_import,
    "/api/v1/import/batch": import_batch,
    "/api/v1/fit": fit_curve,
    "/api/v1/peaks": analyze_peaks,
    "/api/v1/math": run_math_operation,
    "/api/v1/fft": compute_fft,
    "/api/v1/stats": run_statistical_test,
    "/api/v1/lab/knife-edge": analyze_knife_edge_beam,
    "/api/v1/lab/uncertainty": propagate_uncertainty,
    "/api/v1/matrix": process_matrix,
    "/api/v1/image/inspect": inspect_image,
    "/api/v1/image/roi": analyze_image_roi,
    "/api/v1/image/process": process_image,
    "/api/v1/image/particles": detect_image_particles,
    "/api/v1/image/auto-digitize": auto_digitize_curve,
    "/api/v1/numerical": run_numerical_solver,
    "/api/v1/export/graph": export_graph_or_figure,
    "/api/v1/export/data": export_workbook_data,
    "/api/v1/export/report": export_scientific_report,
    "/api/v1/script/run": execute_automation_script,
    "/api/v1/units/list": lambda _p: {"dimensions": list_supported_units()},
    "/api/v1/units/convert": convert_units,
    "/api/v1/symbolic": run_symbolic_math,
    "/api/v1/signal/advanced": run_advanced_signal,
    "/api/v1/regression/advanced": run_advanced_regression,
    "/api/v1/stats/simulate": run_bootstrap_or_monte_carlo,
    "/api/v1/compare": compare_datasets,
    "/api/v1/explore": explore_worksheet,
}


def dispatch(route: str, payload: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    if route == "/api/v1/health":
        return 200, {"ok": True, "version": __version__, "engine": "python-scipy-numpy-sympy"}
    handler = ROUTES.get(route)
    if not handler:
        return 404, {"ok": False, "error": f"Unknown route: {route}"}
    try:
        result = handler(payload)
        return 200, {"ok": True, "data": result}
    except ValidationError as exc:
        return 400, {"ok": False, "error": str(exc), "kind": "ValidationError"}
    except Exception as exc:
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

    server = ThreadingHTTPServer((args.host, args.port), _RequestHandler)
    print(f"Graphora Scientific Kernel listening on http://{args.host}:{args.port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
