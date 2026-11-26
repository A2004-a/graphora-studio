"""Peak detection, baseline estimation, FWHM, and area integration."""

from __future__ import annotations

import math
from typing import Any

import numpy as np
from scipy import integrate, optimize, signal, sparse
from scipy.sparse.linalg import spsolve

from .validation import ValidationError, align_xy_pairs, safe_json_float, safe_json_list


def _baseline_als(y: np.ndarray, lam: float = 1e5, p: float = 0.01, niter: int = 10) -> np.ndarray:
    """Asymmetric Least Squares baseline estimation (Eilers & Boelens)."""
    n = y.size
    D = sparse.diags([1.0, -2.0, 1.0], [0, -1, -2], shape=(n, n - 2))
    w = np.ones(n)
    z = np.zeros(n)
    DTD = lam * D.dot(D.transpose())
    for _ in range(niter):
        W = sparse.spdiags(w, 0, n, n)
        Z = W + DTD
        z = spsolve(Z, w * y)
        w = p * (y > z) + (1.0 - p) * (y < z)
    return z


def estimate_baseline(x: np.ndarray, y: np.ndarray, method: str = "linear") -> np.ndarray:
    method = method.lower()
    if method == "none":
        return np.zeros_like(y)
    if method == "minimum":
        return np.full_like(y, float(np.min(y)))
    if method == "linear":
        if x[-1] == x[0]:
            return np.full_like(y, float(y[0]))
        slope = (y[-1] - y[0]) / (x[-1] - x[0])
        return y[0] + slope * (x - x[0])
    if method == "als":
        return _baseline_als(y)
    if method == "polynomial":
        coeffs = np.polyfit(x, np.minimum(y, np.percentile(y, 60)), 2)
        return np.polyval(coeffs, x)
    raise ValidationError(f"Unknown baseline method '{method}'.")


def analyze_peaks(payload: dict[str, Any]) -> dict[str, Any]:
    """Detect peaks, subtract baseline, compute FWHM & area, and optionally fit peaks."""
    x, y, _, dropped = align_xy_pairs(payload.get("x") or [], payload.get("y") or [], min_points=5, sort_by_x=True)
    baseline_method = (payload.get("baselineMethod") or "linear").lower()
    baseline = estimate_baseline(x, y, baseline_method)
    y_corr = y - baseline

    span_y = max(float(np.ptp(y_corr)), 1e-12)
    prominence = payload.get("minProminence")
    if prominence is None:
        prominence = 0.05 * span_y
    min_height = payload.get("minHeight")
    min_dist = max(1, int(payload.get("minDistancePoints") or 2))

    polarity = (payload.get("polarity") or "positive").lower()
    signal_for_search = -y_corr if polarity == "negative" else y_corr

    manual_indices: list[int] | None = payload.get("manualIndices")
    if manual_indices is not None:
        peak_indices = np.asarray(sorted({i for i in manual_indices if 0 <= i < x.size}), dtype=int)
    else:
        kwargs: dict[str, Any] = {"prominence": float(prominence), "distance": min_dist}
        if min_height is not None:
            kwargs["height"] = float(min_height)
        peak_indices, _ = signal.find_peaks(signal_for_search, **kwargs)

    max_peaks = int(payload.get("maxPeaks") or 25)
    if peak_indices.size > max_peaks:
        order = np.argsort(signal_for_search[peak_indices])[::-1][:max_peaks]
        peak_indices = np.sort(peak_indices[order])

    peaks_out: list[dict[str, Any]] = []
    fit_model = (payload.get("peakFitModel") or "none").lower()

    if peak_indices.size > 0:
        widths_half, _, left_ips, right_ips = signal.peak_widths(signal_for_search, peak_indices, rel_height=0.5)
        _, _, left_base_ips, right_base_ips = signal.peak_widths(signal_for_search, peak_indices, rel_height=0.995)
        idx_axis = np.arange(x.size, dtype=np.float64)

        for k, pk_idx in enumerate(peak_indices):
            x_left_half = float(np.interp(left_ips[k], idx_axis, x))
            x_right_half = float(np.interp(right_ips[k], idx_axis, x))
            fwhm = abs(x_right_half - x_left_half)

            b_left_idx = max(0, int(math.floor(left_base_ips[k])))
            b_right_idx = min(x.size - 1, int(math.ceil(right_base_ips[k])))
            if b_right_idx <= b_left_idx:
                b_left_idx = max(0, pk_idx - 1)
                b_right_idx = min(x.size - 1, pk_idx + 1)

            area = float(integrate.trapezoid(y_corr[b_left_idx : b_right_idx + 1], x[b_left_idx : b_right_idx + 1]))
            pk_height = float(y_corr[pk_idx])
            pk_center = float(x[pk_idx])

            fit_params: dict[str, Any] | None = None
            if fit_model in {"gaussian", "lorentzian"} and (b_right_idx - b_left_idx + 1) >= 4:
                xs = x[b_left_idx : b_right_idx + 1]
                ys = y_corr[b_left_idx : b_right_idx + 1]
                w0 = max(fwhm, (xs[-1] - xs[0]) * 0.25, 1e-6)
                try:
                    if fit_model == "gaussian":
                        s0 = w0 / (2.0 * math.sqrt(2.0 * math.log(2.0)))
                        fit_pk: Any = optimize.curve_fit(
                            lambda xv, a, xc, s: a * np.exp(-0.5 * ((xv - xc) / s) ** 2),
                            xs,
                            ys,
                            p0=[pk_height, pk_center, s0],
                            maxfev=5000,
                        )
                        popt, _ = fit_pk
                        fit_params = {
                            "model": "gaussian",
                            "amplitude": safe_json_float(popt[0]),
                            "center": safe_json_float(popt[1]),
                            "fwhm": safe_json_float(2.0 * math.sqrt(2.0 * math.log(2.0)) * abs(popt[2])),
                            "area": safe_json_float(popt[0] * abs(popt[2]) * math.sqrt(2.0 * math.pi)),
                        }
                    else:
                        fit_pk2: Any = optimize.curve_fit(
                            lambda xv, a, xc, w: (2.0 * a / np.pi) * (w / (4.0 * (xv - xc) ** 2 + w ** 2)),
                            xs,
                            ys,
                            p0=[pk_height * math.pi * w0 / 2.0, pk_center, w0],
                            bounds=([-np.inf, xs[0], 1e-12], [np.inf, xs[-1], (xs[-1] - xs[0]) * 4.0]),
                            maxfev=5000,
                        )
                        popt, _ = fit_pk2
                        fit_params = {
                            "model": "lorentzian",
                            "area": safe_json_float(popt[0]),
                            "center": safe_json_float(popt[1]),
                            "fwhm": safe_json_float(abs(popt[2])),
                        }
                except Exception:
                    fit_params = None

            peaks_out.append(
                {
                    "peakIndex": int(pk_idx),
                    "center": safe_json_float(pk_center),
                    "height": safe_json_float(pk_height),
                    "rawHeight": safe_json_float(y[pk_idx]),
                    "fwhm": safe_json_float(fwhm),
                    "area": safe_json_float(area),
                    "leftBoundX": safe_json_float(x[b_left_idx]),
                    "rightBoundX": safe_json_float(x[b_right_idx]),
                    "fit": fit_params,
                }
            )

    total_area = float(integrate.trapezoid(y_corr, x))
    return {
        "pointsDropped": dropped,
        "baselineMethod": baseline_method,
        "peakCount": len(peaks_out),
        "totalIntegratedArea": safe_json_float(total_area),
        "x": safe_json_list(x),
        "baseline": safe_json_list(baseline),
        "baselineSubtractedY": safe_json_list(y_corr),
        "peaks": peaks_out,
    }
