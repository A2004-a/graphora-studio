"""Numerical validation and array cleaning helpers."""

from __future__ import annotations

import math
from typing import Any, Sequence

import numpy as np


class ValidationError(ValueError):
    """Raised when scientific inputs fail domain or numerical assumptions."""


def to_finite_float_array(
    values: Sequence[Any],
    name: str = "data",
    *,
    allow_empty: bool = False,
) -> tuple[np.ndarray, int]:
    """Convert a sequence to a 1D float64 array, filtering non-finite entries.

    Returns `(clean_array, dropped_count)` without mutating caller data.
    """
    arr = np.asarray([_coerce_float(v) for v in values], dtype=np.float64)
    finite_mask = np.isfinite(arr)
    dropped = int(arr.size - np.count_nonzero(finite_mask))
    clean = arr[finite_mask]
    if not allow_empty and clean.size == 0:
        raise ValidationError(f"Column '{name}' contains no valid finite numeric values.")
    return clean, dropped


def align_xy_pairs(
    x_values: Sequence[Any],
    y_values: Sequence[Any],
    sigma_values: Sequence[Any] | None = None,
    *,
    min_points: int = 2,
    sort_by_x: bool = False,
) -> tuple[np.ndarray, np.ndarray, np.ndarray | None, int]:
    """Extract pairwise finite (x, y[, sigma]) vectors preserving original inputs."""
    if len(x_values) != len(y_values):
        raise ValidationError(
            f"X length ({len(x_values)}) does not match Y length ({len(y_values)})."
        )
    if sigma_values is not None and len(sigma_values) != len(x_values):
        raise ValidationError(
            f"Error/weight length ({len(sigma_values)}) does not match X length ({len(x_values)})."
        )

    x_arr = np.asarray([_coerce_float(v) for v in x_values], dtype=np.float64)
    y_arr = np.asarray([_coerce_float(v) for v in y_values], dtype=np.float64)
    mask = np.isfinite(x_arr) & np.isfinite(y_arr)

    s_arr: np.ndarray | None = None
    if sigma_values is not None:
        s_arr = np.asarray([_coerce_float(v) for v in sigma_values], dtype=np.float64)
        mask = mask & np.isfinite(s_arr) & (s_arr > 0)

    dropped = int(len(x_values) - np.count_nonzero(mask))
    x_clean = x_arr[mask]
    y_clean = y_arr[mask]
    s_clean = s_arr[mask] if s_arr is not None else None

    if x_clean.size < min_points:
        raise ValidationError(
            f"Insufficient valid data points ({x_clean.size}); at least {min_points} required."
        )

    if sort_by_x:
        order = np.argsort(x_clean, kind="mergesort")
        x_clean = x_clean[order]
        y_clean = y_clean[order]
        if s_clean is not None:
            s_clean = s_clean[order]

    return x_clean, y_clean, s_clean, dropped


def check_uniform_sampling(x: np.ndarray, rel_tol: float = 0.02) -> tuple[bool, float, float]:
    """Check whether sorted X spacing is uniform within `rel_tol`.

    Returns `(is_uniform, median_dx, max_rel_deviation)`.
    """
    if x.size < 2:
        raise ValidationError("At least 2 points are required to inspect sampling spacing.")
    diffs = np.diff(x)
    if np.any(diffs <= 0):
        return False, float(np.median(diffs)), float("inf")
    med = float(np.median(diffs))
    if med <= 0:
        return False, med, float("inf")
    max_dev = float(np.max(np.abs(diffs - med)) / med)
    return max_dev <= rel_tol, med, max_dev


def safe_json_float(val: Any) -> float | None:
    """Convert numeric scalar to JSON-safe finite float or None."""
    try:
        f = float(val)
        return f if math.isfinite(f) else None
    except (TypeError, ValueError):
        return None


def safe_json_list(arr: Sequence[Any] | np.ndarray) -> list[float | None]:
    """Convert numeric array to JSON-safe list preserving NaNs as None."""
    return [safe_json_float(v) for v in arr]


def _coerce_float(val: Any) -> float:
    if val is None or isinstance(val, bool):
        return math.nan
    if isinstance(val, (int, float, np.number)):
        return float(val)
    if isinstance(val, str):
        s = val.strip()
        if not s or s.lower() in {"na", "nan", "null", "none", "-", "--"}:
            return math.nan
        try:
            return float(s)
        except ValueError:
            return math.nan
    return math.nan
