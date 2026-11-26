"""Controlled Python automation script runner for Graphora Studio workflows."""

from __future__ import annotations

import contextlib
import io
import math
from typing import Any

import numpy as np
from scipy import integrate, signal, stats

from .fitting import fit_curve
from .fft_signal import compute_fft
from .peaks import analyze_peaks
from .statistics_engine import descriptive_stats
from .validation import ValidationError


class ProjectScriptAPI:
    """Safe project helper object exposed to user automation scripts."""

    def __init__(self, workbooks: list[dict[str, Any]]) -> None:
        self._workbooks = workbooks
        self.logs: list[str] = []
        self.created_columns: list[dict[str, Any]] = []

    def log(self, *args: Any) -> None:
        self.logs.append(" ".join(str(a) for a in args))

    def list_sheets(self) -> list[dict[str, str]]:
        out = []
        for wb in self._workbooks:
            for sh in wb.get("sheets") or []:
                out.append({"workbook": wb.get("name", "Workbook"), "sheet": sh.get("name", "Sheet")})
        return out

    def get_column(self, sheet_name: str, column_name: str) -> list[Any]:
        for wb in self._workbooks:
            for sh in wb.get("sheets") or []:
                if sh.get("name") == sheet_name:
                    for col in sh.get("columns") or []:
                        if col.get("name") == column_name:
                            return list(col.get("values") or [])
        raise ValidationError(f"Column '{column_name}' in sheet '{sheet_name}' not found.")

    def add_derived_column(self, sheet_name: str, column_name: str, values: list[Any], role: str = "Y", units: str = "") -> None:
        self.created_columns.append(
            {
                "sheetName": sheet_name,
                "columnName": column_name,
                "role": role,
                "units": units,
                "values": list(values),
            }
        )

    def fit(self, model: str, x: list[Any], y: list[Any], **kwargs: Any) -> dict[str, Any]:
        return fit_curve({"model": model, "x": x, "y": y, **kwargs})

    def peaks(self, x: list[Any], y: list[Any], **kwargs: Any) -> dict[str, Any]:
        return analyze_peaks({"x": x, "y": y, **kwargs})

    def fft(self, x: list[Any], y: list[Any], **kwargs: Any) -> dict[str, Any]:
        return compute_fft({"x": x, "y": y, **kwargs})

    def describe(self, values: list[Any], name: str = "Series") -> dict[str, Any]:
        return descriptive_stats(values, name=name)


_BLOCKED_AST_NAMES = {
    "open",
    "eval",
    "exec",
    "compile",
    "__import__",
    "input",
    "breakpoint",
    "getattr",
    "setattr",
    "delattr",
    "globals",
    "locals",
    "vars",
    "dir",
    "type",
    "object",
}


def execute_automation_script(payload: dict[str, Any]) -> dict[str, Any]:
    """Execute user-confirmed Python automation script with captured output and derived columns."""
    if not payload.get("confirmed", False):
        raise ValidationError("Script execution requires explicit user confirmation.")
    code = payload.get("code") or ""
    if not code.strip():
        raise ValidationError("Script cannot be empty.")

    import ast

    tree = ast.parse(code, mode="exec")
    for node in ast.walk(tree):
        if isinstance(node, (ast.Import, ast.ImportFrom)):
            raise ValidationError("Direct imports inside automation scripts are blocked; use provided np, scipy, math, and project APIs.")
        if isinstance(node, ast.Name) and node.id in _BLOCKED_AST_NAMES:
            raise ValidationError(f"Disallowed builtin '{node.id}' in automation script.")
        if isinstance(node, ast.Attribute) and node.attr.startswith("__"):
            raise ValidationError("Dunder attribute access is disallowed in automation scripts.")

    api = ProjectScriptAPI(payload.get("workbooks") or [])
    safe_builtins = {
        "abs": abs,
        "all": all,
        "any": any,
        "bool": bool,
        "dict": dict,
        "enumerate": enumerate,
        "float": float,
        "int": int,
        "len": len,
        "list": list,
        "max": max,
        "min": min,
        "pow": pow,
        "print": api.log,
        "range": range,
        "round": round,
        "set": set,
        "sorted": sorted,
        "str": str,
        "sum": sum,
        "tuple": tuple,
        "zip": zip,
    }
    env = {
        "__builtins__": safe_builtins,
        "np": np,
        "numpy": np,
        "math": math,
        "stats": stats,
        "signal": signal,
        "integrate": integrate,
        "project": api,
    }

    stdout_buf = io.StringIO()
    with contextlib.redirect_stdout(stdout_buf):
        exec(compile(tree, filename="<graphora-script>", mode="exec"), env, env)

    stdout_text = stdout_buf.getvalue()
    if stdout_text.strip():
        api.logs.append(stdout_text.strip())

    return {
        "logs": api.logs,
        "createdColumns": api.created_columns,
    }
