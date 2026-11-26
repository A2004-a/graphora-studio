"""Numerical calculus, smoothing, filtering, interpolation, and signal transforms."""

from __future__ import annotations

import math
from typing import Any

import numpy as np
from scipy import integrate, interpolate, ndimage, signal

from .validation import ValidationError, align_xy_pairs, check_uniform_sampling, safe_json_float, safe_json_list


def run_math_operation(payload: dict[str, Any]) -> dict[str, Any]:
    """Perform non-destructive numerical math/signal operations on an XY dataset."""
    op = (payload.get("operation") or "").lower()
    x, y, _, dropped = align_xy_pairs(payload.get("x") or [], payload.get("y") or [], min_points=2, sort_by_x=True)
    warnings: list[str] = []
    if dropped > 0:
        warnings.append(f"Excluded {dropped} invalid/missing points.")

    out_x = x.copy()
    out_y = y.copy()
    summary: dict[str, Any] = {}

    if op == "normalize":
        mode = (payload.get("mode") or "minmax").lower()
        if mode == "minmax":
            ymin, ymax = float(np.min(y)), float(np.max(y))
            span = ymax - ymin
            if span == 0:
                raise ValidationError("Cannot min-max normalize a constant signal (range is 0).")
            out_y = (y - ymin) / span
        elif mode == "zscore":
            std = float(np.std(y, ddof=1))
            if std == 0:
                raise ValidationError("Cannot z-score normalize a constant signal (std is 0).")
            out_y = (y - np.mean(y)) / std
        elif mode == "max":
            m = float(np.max(np.abs(y)))
            if m == 0:
                raise ValidationError("Cannot max-normalize an all-zero signal.")
            out_y = y / m
        elif mode == "area":
            area = float(integrate.trapezoid(y, x))
            if area == 0:
                raise ValidationError("Cannot area-normalize a curve with zero integral.")
            out_y = y / area
        else:
            raise ValidationError(f"Unsupported normalize mode '{mode}'.")

    elif op == "scale_offset":
        scale = float(payload.get("scale", 1.0))
        offset = float(payload.get("offset", 0.0))
        out_y = y * scale + offset

    elif op == "derivative":
        order = int(payload.get("order") or 1)
        if order not in {1, 2}:
            raise ValidationError("Derivative order must be 1 or 2.")
        method = (payload.get("method") or "central").lower()
        if method == "savgol":
            is_uni, dx, _ = check_uniform_sampling(x, rel_tol=0.05)
            if not is_uni:
                warnings.append("X spacing is non-uniform; Savitzky-Golay derivative uses median delta-x.")
            win = int(payload.get("windowLength") or 7)
            if win % 2 == 0:
                win += 1
            win = max(5, min(win, x.size if x.size % 2 == 1 else x.size - 1))
            poly = min(int(payload.get("polyOrder") or 3), win - 1)
            out_y = signal.savgol_filter(y, window_length=win, polyorder=poly, deriv=order, delta=dx)
        else:
            if np.any(np.diff(x) <= 0):
                raise ValidationError("Derivative requires strictly increasing X values (duplicate X detected).")
            d1 = np.gradient(y, x)
            out_y = np.gradient(d1, x) if order == 2 else d1

    elif op == "integrate":
        if np.any(np.diff(x) < 0):
            raise ValidationError("Integration requires sorted X values.")
        baseline = float(payload.get("baseline") or 0.0)
        y_adj = y - baseline
        total = float(integrate.trapezoid(y_adj, x))
        cum = integrate.cumulative_trapezoid(y_adj, x, initial=0.0)
        out_y = cum
        summary["definiteIntegral"] = safe_json_float(total)
        summary["finalCumulativeArea"] = safe_json_float(cum[-1])

    elif op == "smooth":
        method = (payload.get("method") or "savgol").lower()
        if method == "savgol":
            win = int(payload.get("windowLength") or 9)
            if win % 2 == 0:
                win += 1
            if x.size < 5:
                raise ValidationError("Savitzky-Golay smoothing requires at least 5 points.")
            win = max(5, min(win, x.size if x.size % 2 == 1 else x.size - 1))
            poly = min(int(payload.get("polyOrder") or 3), win - 1)
            out_y = signal.savgol_filter(y, window_length=win, polyorder=poly)
        elif method == "moving_average":
            win = max(2, int(payload.get("windowLength") or 5))
            kernel = np.ones(win) / win
            pad_left = win // 2
            pad_right = win - 1 - pad_left
            y_pad = np.pad(y, (pad_left, pad_right), mode="edge")
            out_y = np.convolve(y_pad, kernel, mode="valid")
        elif method == "gaussian":
            sigma_pts = max(0.5, float(payload.get("sigmaPoints") or 2.0))
            out_y = ndimage.gaussian_filter1d(y, sigma=sigma_pts, mode="nearest")
        else:
            raise ValidationError(f"Unsupported smoothing method '{method}'.")

    elif op in {"interpolate", "resample"}:
        if np.any(np.diff(x) <= 0):
            raise ValidationError("Interpolation/resampling requires strictly increasing unique X values.")
        method = (payload.get("method") or "cubic").lower()
        n_pts = max(10, int(payload.get("numPoints") or max(len(x), 100)))
        out_x = np.linspace(float(x[0]), float(x[-1]), n_pts)
        if method == "linear":
            out_y = np.interp(out_x, x, y)
        elif method == "pchip":
            out_y = interpolate.PchipInterpolator(x, y)(out_x)
        elif method == "cubic":
            if x.size < 4:
                raise ValidationError("Cubic spline interpolation requires at least 4 points.")
            out_y = interpolate.CubicSpline(x, y)(out_x)
        else:
            raise ValidationError(f"Unsupported interpolation method '{method}'.")

    elif op == "filter":
        is_uni, dx, max_dev = check_uniform_sampling(x, rel_tol=0.05)
        if not is_uni:
            raise ValidationError(
                f"Frequency filtering requires uniform sampling (max spacing deviation {max_dev:.1%}). Resample uniformly first."
            )
        if x.size <= 15:
            raise ValidationError("Zero-phase Butterworth filtering requires at least 16 samples.")
        fs = 1.0 / dx
        nyq = 0.5 * fs
        ftype = (payload.get("filterType") or "lowpass").lower()
        cutoff = float(payload.get("cutoffHz") or (0.2 * nyq))
        order = max(1, min(int(payload.get("filterOrder") or 4), 10))
        if ftype in {"bandpass", "bandstop"}:
            low = float(payload.get("lowCutoffHz") or (0.05 * nyq))
            high = float(payload.get("highCutoffHz") or (0.35 * nyq))
            if not (0 < low < high < nyq):
                raise ValidationError(f"Filter cutoffs must satisfy 0 < low < high < Nyquist ({nyq:.4g}).")
            sos = signal.butter(order, [low / nyq, high / nyq], btype=ftype, output="sos")
        elif ftype in {"lowpass", "highpass"}:
            if not (0 < cutoff < nyq):
                raise ValidationError(f"Cutoff frequency must satisfy 0 < cutoff < Nyquist ({nyq:.4g}).")
            sos = signal.butter(order, cutoff / nyq, btype=ftype, output="sos")
        else:
            raise ValidationError(f"Unsupported Butterworth filter type '{ftype}'.")
        out_y = signal.sosfiltfilt(sos, y)
        summary["samplingRate"] = safe_json_float(fs)
        summary["nyquist"] = safe_json_float(nyq)

    else:
        raise ValidationError(f"Unknown mathematical operation '{op}'.")

    return {
        "operation": op,
        "x": safe_json_list(out_x),
        "y": safe_json_list(out_y),
        "summary": summary,
        "warnings": warnings,
    }
