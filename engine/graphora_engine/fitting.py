"""Scientific curve fitting engine backed by SciPy and SymPy."""

from __future__ import annotations

import math
from typing import Any, Callable

import numpy as np
from scipy import optimize, special
import sympy as sp
from sympy.parsing.sympy_parser import (
    convert_xor,
    implicit_multiplication_application,
    parse_expr,
    standard_transformations,
)

from .validation import ValidationError, align_xy_pairs, safe_json_float, safe_json_list

_SAFE_SYMPY_GLOBALS = {
    "__builtins__": {},
    "Integer": sp.Integer,
    "Float": sp.Float,
    "Rational": sp.Rational,
    "Symbol": sp.Symbol,
    "Function": sp.Function,
}

_SAFE_SYMPY_LOCALS = {
    "x": sp.Symbol("x", real=True),
    "sin": sp.sin,
    "cos": sp.cos,
    "tan": sp.tan,
    "exp": sp.exp,
    "log": sp.log,
    "ln": sp.log,
    "sqrt": sp.sqrt,
    "abs": sp.Abs,
    "erf": sp.erf,
    "pi": sp.pi,
    "E": sp.E,
}


def _estimate_peak_guesses(x: np.ndarray, y: np.ndarray) -> tuple[float, float, float, float]:
    y0 = float(np.percentile(y, 10))
    idx_max = int(np.argmax(y))
    amp = float(y[idx_max] - y0)
    if amp <= 0:
        idx_min = int(np.argmin(y))
        y0 = float(np.percentile(y, 90))
        amp = float(y[idx_min] - y0)
        xc = float(x[idx_min])
    else:
        xc = float(x[idx_max])
    span = max(float(np.ptp(x)), 1e-6)
    half_lvl = y0 + 0.5 * amp
    above = np.where((y - half_lvl) * (1 if amp >= 0 else -1) >= 0)[0]
    if above.size >= 2:
        fwhm = max(float(x[above[-1]] - x[above[0]]), span * 0.02)
    else:
        fwhm = span * 0.15
    sigma = max(fwhm / (2.0 * math.sqrt(2.0 * math.log(2.0))), 1e-6)
    return y0, amp, xc, sigma


def _build_builtin_model(
    model_id: str,
    x: np.ndarray,
    y: np.ndarray,
    degree: int = 2,
    num_peaks: int = 2,
) -> tuple[str, list[str], Callable[..., np.ndarray], list[float], tuple[list[float], list[float]]]:
    span_x = max(float(np.ptp(x)), 1e-9)
    span_y = max(float(np.ptp(y)), 1e-9)
    x_min, x_max = float(np.min(x)), float(np.max(x))
    y_min, y_max = float(np.min(y)), float(np.max(y))
    y_at_xmin = float(y[int(np.argmin(x))])
    y_at_xmax = float(y[int(np.argmax(x))])

    if model_id == "linear":
        slope = (y_at_xmax - y_at_xmin) / span_x if x_max != x_min else 0.0
        intercept = float(np.mean(y) - slope * np.mean(x))
        return (
            "y = m * x + c",
            ["m", "c"],
            lambda xv, m, c: m * xv + c,
            [float(slope), intercept],
            ([-np.inf, -np.inf], [np.inf, np.inf]),
        )

    if model_id in {"polynomial", "quadratic", "cubic"}:
        deg = 2 if model_id == "quadratic" else (3 if model_id == "cubic" else int(degree))
        if deg < 1 or deg > 12:
            raise ValidationError("Polynomial degree must be between 1 and 12.")
        names = [f"c{i}" for i in range(deg + 1)]
        coeffs = np.polyfit(x, y, deg)[::-1]

        def poly_fn(xv: np.ndarray, *params: float) -> np.ndarray:
            out = np.zeros_like(xv, dtype=np.float64)
            for idx, p in enumerate(params):
                out += p * (xv ** idx)
            return out

        eq = "y = " + " + ".join(f"c{i}*x^{i}" if i > 1 else ("c1*x" if i == 1 else "c0") for i in range(deg + 1))
        return eq, names, poly_fn, [float(v) for v in coeffs], ([-np.inf] * (deg + 1), [np.inf] * (deg + 1))

    if model_id == "exponential":
        return (
            "y = y0 + A * exp(b * x)",
            ["y0", "A", "b"],
            lambda xv, y0, a, b: y0 + a * np.exp(np.clip(b * xv, -500, 500)),
            [y_min, span_y, 0.0],
            ([-np.inf, -np.inf, -1e6], [np.inf, np.inf, 1e6]),
        )

    if model_id == "exponential_decay":
        tau0 = max(span_x / 3.0, 1e-6)
        return (
            "y = y0 + A * exp(-(x - x0) / tau)",
            ["y0", "A", "tau"],
            lambda xv, y0, a, tau: y0 + a * np.exp(-np.clip((xv - x_min) / tau, -500, 500)),
            [y_at_xmax, y_at_xmin - y_at_xmax, tau0],
            ([-np.inf, -np.inf, 1e-12], [np.inf, np.inf, np.inf]),
        )

    if model_id == "exponential_growth":
        tau0 = max(span_x / 3.0, 1e-6)
        return (
            "y = y0 + A * exp((x - x0) / tau)",
            ["y0", "A", "tau"],
            lambda xv, y0, a, tau: y0 + a * np.exp(np.clip((xv - x_min) / tau, -500, 500)),
            [y_at_xmin, max(span_y * 0.1, 1e-3), tau0],
            ([-np.inf, -np.inf, 1e-12], [np.inf, np.inf, np.inf]),
        )

    if model_id == "power":
        if np.any(x <= 0):
            raise ValidationError("Power law model requires strictly positive X values (x > 0).")
        return (
            "y = y0 + a * x^b",
            ["y0", "a", "b"],
            lambda xv, y0, a, b: y0 + a * np.power(xv, b),
            [0.0, 1.0, 1.0],
            ([-np.inf, -np.inf, -50.0], [np.inf, np.inf, 50.0]),
        )

    if model_id == "logarithmic":
        if np.any(x <= 0):
            raise ValidationError("Logarithmic model requires strictly positive X values (x > 0).")
        return (
            "y = a * ln(x) + b",
            ["a", "b"],
            lambda xv, a, b: a * np.log(xv) + b,
            [1.0, float(np.mean(y))],
            ([-np.inf, -np.inf], [np.inf, np.inf]),
        )

    if model_id == "gaussian":
        y0, amp, xc, sigma = _estimate_peak_guesses(x, y)
        return (
            "y = y0 + A * exp(-((x - xc)^2) / (2 * sigma^2))",
            ["y0", "A", "xc", "sigma"],
            lambda xv, y0_, a_, xc_, s_: y0_ + a_ * np.exp(-0.5 * ((xv - xc_) / s_) ** 2),
            [y0, amp, xc, sigma],
            ([-np.inf, -np.inf, x_min - span_x, 1e-12], [np.inf, np.inf, x_max + span_x, span_x * 10.0]),
        )

    if model_id == "multi_gaussian":
        from scipy import signal as sp_signal

        m = max(1, min(int(num_peaks), 8))
        y0 = float(np.percentile(y, 10))
        y_det = y - np.linspace(float(y[0]), float(y[-1]), y.size)
        det_span = max(float(np.ptp(y_det)), 1e-9)
        pk_idx, _ = sp_signal.find_peaks(y_det, prominence=0.05 * det_span, distance=max(2, y.size // (m * 4)))
        if pk_idx.size >= m:
            top_order = np.argsort(y_det[pk_idx])[::-1][:m]
            chosen = np.sort(pk_idx[top_order])
            centers = x[chosen]
        else:
            centers = np.linspace(x_min + 0.15 * span_x, x_max - 0.15 * span_x, m)
        sigma0 = max(span_x / (6.0 * m), 1e-6)
        p0 = [y0]
        lb = [-np.inf]
        ub = [np.inf]
        names = ["y0"]
        for k in range(m):
            nearest_idx = int(np.argmin(np.abs(x - centers[k])))
            amp_k = max(float(y[nearest_idx] - y0), 1e-3)
            p0.extend([amp_k, float(centers[k]), sigma0])
            lb.extend([0.0, x_min - 0.25 * span_x, 1e-12])
            ub.extend([np.inf, x_max + 0.25 * span_x, span_x * 2.0])
            names.extend([f"A{k+1}", f"xc{k+1}", f"sigma{k+1}"])

        def multi_gauss(xv: np.ndarray, *params: float) -> np.ndarray:
            out = np.full_like(xv, params[0], dtype=np.float64)
            for k in range(m):
                a_k, xc_k, s_k = params[1 + 3 * k : 1 + 3 * (k + 1)]
                out += a_k * np.exp(-0.5 * ((xv - xc_k) / s_k) ** 2)
            return out

        return f"y = y0 + sum_{{k=1..{m}}} Ak * exp(-((x-xck)^2)/(2*sigmak^2))", names, multi_gauss, p0, (lb, ub)

    if model_id == "lorentzian":
        y0, amp, xc, sigma = _estimate_peak_guesses(x, y)
        gamma = max(2.0 * sigma, 1e-6)
        return (
            "y = y0 + (2*A/pi) * (w / (4*(x - xc)^2 + w^2))",
            ["y0", "A", "xc", "w"],
            lambda xv, y0_, a_, xc_, w_: y0_ + (2.0 * a_ / np.pi) * (w_ / (4.0 * (xv - xc_) ** 2 + w_ ** 2)),
            [y0, amp * math.pi * gamma / 2.0, xc, gamma],
            ([-np.inf, -np.inf, x_min - span_x, 1e-12], [np.inf, np.inf, x_max + span_x, span_x * 10.0]),
        )

    if model_id == "multi_lorentzian":
        from scipy import signal as sp_signal

        m = max(1, min(int(num_peaks), 8))
        y0 = float(np.percentile(y, 10))
        y_det = y - np.linspace(float(y[0]), float(y[-1]), y.size)
        det_span = max(float(np.ptp(y_det)), 1e-9)
        pk_idx, _ = sp_signal.find_peaks(y_det, prominence=0.05 * det_span, distance=max(2, y.size // (m * 4)))
        if pk_idx.size >= m:
            top_order = np.argsort(y_det[pk_idx])[::-1][:m]
            chosen = np.sort(pk_idx[top_order])
            centers = x[chosen]
        else:
            centers = np.linspace(x_min + 0.15 * span_x, x_max - 0.15 * span_x, m)
        w0 = max(span_x / (5.0 * m), 1e-6)
        p0 = [y0]
        lb = [-np.inf]
        ub = [np.inf]
        names = ["y0"]
        for k in range(m):
            nearest_idx = int(np.argmin(np.abs(x - centers[k])))
            amp_k = max(float(y[nearest_idx] - y0) * math.pi * w0 / 2.0, 1e-3)
            p0.extend([amp_k, float(centers[k]), w0])
            lb.extend([0.0, x_min - 0.25 * span_x, 1e-12])
            ub.extend([np.inf, x_max + 0.25 * span_x, span_x * 2.0])
            names.extend([f"A{k+1}", f"xc{k+1}", f"w{k+1}"])

        def multi_lor(xv: np.ndarray, *params: float) -> np.ndarray:
            out = np.full_like(xv, params[0], dtype=np.float64)
            for k in range(m):
                a_k, xc_k, w_k = params[1 + 3 * k : 1 + 3 * (k + 1)]
                out += (2.0 * a_k / np.pi) * (w_k / (4.0 * (xv - xc_k) ** 2 + w_k ** 2))
            return out

        return f"y = y0 + sum_{{k=1..{m}}} (2*Ak/pi)*(wk/(4*(x-xck)^2+wk^2))", names, multi_lor, p0, (lb, ub)

    if model_id == "voigt":
        y0, amp, xc, sigma = _estimate_peak_guesses(x, y)
        gamma = sigma
        area0 = amp * sigma * math.sqrt(2.0 * math.pi)
        return (
            "y = y0 + A * Voigt(x - xc; sigma, gamma)",
            ["y0", "A", "xc", "sigma", "gamma"],
            lambda xv, y0_, a_, xc_, s_, g_: y0_ + a_ * special.voigt_profile(xv - xc_, s_, g_),
            [y0, area0, xc, sigma, gamma],
            ([-np.inf, -np.inf, x_min - span_x, 1e-12, 1e-12], [np.inf, np.inf, x_max + span_x, span_x * 5.0, span_x * 5.0]),
        )

    if model_id == "sigmoid":
        x0 = float(np.median(x))
        k0 = 4.0 / span_x * (1.0 if y_at_xmax >= y_at_xmin else -1.0)
        return (
            "y = ymin + (ymax - ymin) / (1 + exp(-k * (x - x0)))",
            ["ymin", "ymax", "x0", "k"],
            lambda xv, ymin_, ymax_, x0_, k_: ymin_ + (ymax_ - ymin_) / (1.0 + np.exp(-np.clip(k_ * (xv - x0_), -500, 500))),
            [y_min, y_max, x0, k0],
            ([-np.inf, -np.inf, x_min - span_x, -1e4], [np.inf, np.inf, x_max + span_x, 1e4]),
        )

    if model_id == "logistic":
        if np.any(x <= 0):
            raise ValidationError("4PL Logistic dose-response model requires x > 0 (use 'sigmoid' for unconstrained X).")
        x0 = max(float(np.median(x)), 1e-9)
        return (
            "y = A1 + (A2 - A1) / (1 + (x / x0)^p)",
            ["A1", "A2", "x0", "p"],
            lambda xv, a1, a2, x0_, p_: a1 + (a2 - a1) / (1.0 + np.power(np.maximum(xv, 1e-15) / x0_, p_)),
            [y_at_xmin, y_at_xmax, x0, 1.0],
            ([-np.inf, -np.inf, 1e-12, -20.0], [np.inf, np.inf, np.inf, 20.0]),
        )

    if model_id == "hill":
        if np.any(x < 0):
            raise ValidationError("Hill equation requires non-negative X values (x >= 0).")
        k0 = max(float(np.median(x)), 1e-9)
        return (
            "y = Vmax * x^n / (K^n + x^n)",
            ["Vmax", "K", "n"],
            lambda xv, vmax, k_, n_: vmax * np.power(xv, n_) / (np.power(k_, n_) + np.power(xv, n_)),
            [y_max, k0, 1.0],
            ([-np.inf, 1e-12, 0.01], [np.inf, np.inf, 20.0]),
        )

    if model_id == "michaelis_menten":
        if np.any(x < 0):
            raise ValidationError("Michaelis-Menten model requires non-negative substrate concentration (x >= 0).")
        km0 = max(float(np.median(x)), 1e-9)
        return (
            "y = Vmax * x / (Km + x)",
            ["Vmax", "Km"],
            lambda xv, vmax, km: vmax * xv / (km + xv),
            [y_max, km0],
            ([-np.inf, 1e-12], [np.inf, np.inf]),
        )

    if model_id == "sinusoidal":
        y0 = float(np.mean(y))
        amp = 0.5 * span_y
        # Estimate dominant frequency from FFT when sorted
        w0 = 2.0 * math.pi / span_x
        if x.size >= 8:
            order = np.argsort(x)
            xs, ys = x[order], y[order] - y0
            dx = float(np.median(np.diff(xs)))
            if dx > 0:
                freqs = np.fft.rfftfreq(xs.size, d=dx)
                spec = np.abs(np.fft.rfft(ys))
                if freqs.size > 1:
                    dom = int(np.argmax(spec[1:])) + 1
                    w0 = max(2.0 * math.pi * float(freqs[dom]), 1e-6)
        return (
            "y = y0 + A * sin(omega * x + phi)",
            ["y0", "A", "omega", "phi"],
            lambda xv, y0_, a_, w_, p_: y0_ + a_ * np.sin(w_ * xv + p_),
            [y0, amp, w0, 0.0],
            ([-np.inf, 0.0, 1e-9, -2 * math.pi], [np.inf, np.inf, np.inf, 2 * math.pi]),
        )

    if model_id == "damped_oscillation":
        y0 = float(np.mean(y))
        amp = 0.5 * span_y
        tau0 = max(span_x / 2.0, 1e-6)
        w0 = 4.0 * math.pi / span_x
        return (
            "y = y0 + A * exp(-x / tau) * sin(omega * x + phi)",
            ["y0", "A", "tau", "omega", "phi"],
            lambda xv, y0_, a_, tau_, w_, p_: y0_ + a_ * np.exp(-np.clip(xv / tau_, -500, 500)) * np.sin(w_ * xv + p_),
            [y0, amp, tau0, w0, 0.0],
            ([-np.inf, 0.0, 1e-9, 1e-9, -2 * math.pi], [np.inf, np.inf, np.inf, np.inf, 2 * math.pi]),
        )

    raise ValidationError(f"Unsupported curve fitting model: '{model_id}'.")


def _build_custom_model(
    equation: str,
    param_names: list[str] | None,
) -> tuple[str, list[str], Callable[..., np.ndarray], list[float], tuple[list[float], list[float]]]:
    if not equation or not equation.strip():
        raise ValidationError("Custom equation cannot be empty.")
    expr_txt = equation.strip()
    if "=" in expr_txt:
        lhs, rhs = expr_txt.split("=", 1)
        expr_txt = rhs.strip() if lhs.strip().lower() in {"y", "f(x)"} else expr_txt
    if "__" in expr_txt or "import" in expr_txt or ";" in expr_txt:
        raise ValidationError("Disallowed tokens in custom mathematical equation.")

    transformations = standard_transformations + (implicit_multiplication_application, convert_xor)
    try:
        expr = parse_expr(
            expr_txt,
            local_dict=_SAFE_SYMPY_LOCALS,
            global_dict=_SAFE_SYMPY_GLOBALS,
            transformations=transformations,
        )
    except Exception as exc:
        raise ValidationError(f"Invalid custom equation syntax: {exc}") from exc

    x_sym = _SAFE_SYMPY_LOCALS["x"]
    free_syms = sorted((s.name for s in expr.free_symbols if s != x_sym))
    if param_names:
        names = [p for p in param_names if p != "x"]
    else:
        names = free_syms
    if not names:
        raise ValidationError("Custom equation must include at least one parameter besides 'x'.")

    sym_list = [x_sym] + [sp.Symbol(n, real=True) for n in names]
    fn_raw = sp.lambdify(sym_list, expr, modules=["numpy"])

    def custom_fn(xv: np.ndarray, *params: float) -> np.ndarray:
        res = fn_raw(xv, *params)
        arr = np.broadcast_to(np.asarray(res, dtype=np.float64), xv.shape).copy()
        return arr

    p0 = [1.0] * len(names)
    lb = [-np.inf] * len(names)
    ub = [np.inf] * len(names)
    return f"y = {expr}", names, custom_fn, p0, (lb, ub)


def fit_curve(payload: dict[str, Any]) -> dict[str, Any]:
    """Perform bounded/weighted nonlinear or linear least-squares curve fitting."""
    model_id = (payload.get("model") or "linear").lower()
    x_raw = payload.get("x") or []
    y_raw = payload.get("y") or []
    sigma_raw = payload.get("sigma")

    x, y, sigma, dropped = align_xy_pairs(x_raw, y_raw, sigma_raw, min_points=2, sort_by_x=False)
    warnings: list[str] = []
    if dropped > 0:
        warnings.append(f"Excluded {dropped} rows with missing, non-finite, or non-positive weight values.")

    if model_id == "custom":
        eq, names, fn, p0, bounds = _build_custom_model(
            payload.get("customEquation") or "",
            payload.get("parameterNames"),
        )
    else:
        eq, names, fn, p0, bounds = _build_builtin_model(
            model_id,
            x,
            y,
            degree=int(payload.get("degree") or 2),
            num_peaks=int(payload.get("numPeaks") or 2),
        )

    user_initial: dict[str, float] = payload.get("initialParameters") or {}
    user_bounds: dict[str, list[float | None]] = payload.get("bounds") or {}
    fixed_params: dict[str, float] = payload.get("fixedParameters") or {}

    lb, ub = list(bounds[0]), list(bounds[1])
    for idx, name in enumerate(names):
        if name in user_initial and user_initial[name] is not None:
            p0[idx] = float(user_initial[name])
        if name in user_bounds and isinstance(user_bounds[name], (list, tuple)) and len(user_bounds[name]) == 2:
            if user_bounds[name][0] is not None:
                lb[idx] = float(user_bounds[name][0])
            if user_bounds[name][1] is not None:
                ub[idx] = float(user_bounds[name][1])
        # Clamp p0 strictly inside bounds
        if lb[idx] >= ub[idx]:
            raise ValidationError(f"Lower bound for '{name}' ({lb[idx]}) must be less than upper bound ({ub[idx]}).")
        if p0[idx] <= lb[idx]:
            p0[idx] = lb[idx] + 1e-6 if math.isfinite(lb[idx]) else p0[idx]
        if p0[idx] >= ub[idx]:
            p0[idx] = ub[idx] - 1e-6 if math.isfinite(ub[idx]) else p0[idx]

    free_indices = [i for i, n in enumerate(names) if n not in fixed_params]
    if not free_indices:
        raise ValidationError("At least one parameter must remain free (unfixed) for fitting.")

    n_free = len(free_indices)
    if x.size <= n_free:
        warnings.append(
            f"Degrees of freedom ({x.size - n_free}) <= 0: parameter uncertainty estimates are unavailable."
        )

    def packed_fn(xv: np.ndarray, *free_vals: float) -> np.ndarray:
        full = [0.0] * len(names)
        for i, n in enumerate(names):
            if n in fixed_params:
                full[i] = float(fixed_params[n])
        for k, idx in enumerate(free_indices):
            full[idx] = free_vals[k]
        return fn(xv, *full)

    free_p0 = [p0[i] for i in free_indices]
    free_lb = [lb[i] for i in free_indices]
    free_ub = [ub[i] for i in free_indices]
    has_bounds = any(math.isfinite(v) for v in free_lb + free_ub)
    method = "trf" if has_bounds else "lm"

    maxfev = int(payload.get("maxIterations") or 10000)
    try:
        popt_free, pcov_free, infodict, mesg, ier = optimize.curve_fit(
            packed_fn,
            x,
            y,
            p0=free_p0,
            sigma=sigma,
            absolute_sigma=bool(sigma is not None),
            bounds=(free_lb, free_ub) if has_bounds else (-np.inf, np.inf),
            method=method,
            maxfev=maxfev,
            full_output=True,
        )
        converged = True
    except Exception as exc:
        raise ValidationError(f"Curve fit failed to converge: {exc}") from exc

    full_popt = [0.0] * len(names)
    full_stderr: list[float | None] = [0.0 if n in fixed_params else None for n in names]
    for i, n in enumerate(names):
        if n in fixed_params:
            full_popt[i] = float(fixed_params[n])

    diag_cov = np.diag(pcov_free) if pcov_free is not None and pcov_free.size > 0 else np.full(n_free, np.nan)
    for k, idx in enumerate(free_indices):
        full_popt[idx] = float(popt_free[k])
        var_k = float(diag_cov[k]) if k < diag_cov.size else math.nan
        full_stderr[idx] = math.sqrt(var_k) if math.isfinite(var_k) and var_k >= 0 else None

    y_pred = fn(x, *full_popt)
    residuals = y - y_pred
    if not np.all(np.isfinite(residuals)):
        raise ValidationError("Model produced non-finite values during residual evaluation.")

    n_obs = int(x.size)
    dof = max(n_obs - n_free, 0)
    sse = float(np.sum(residuals ** 2))
    rmse = math.sqrt(sse / n_obs)
    mae = float(np.mean(np.abs(residuals)))
    sst = float(np.sum((y - np.mean(y)) ** 2))
    r_sq = 1.0 - (sse / sst) if sst > 0 else (1.0 if sse == 0 else 0.0)
    adj_r_sq = 1.0 - (1.0 - r_sq) * (n_obs - 1) / dof if dof > 0 and sst > 0 else None
    reduced_chi2 = (
        float(np.sum(((residuals / sigma) ** 2)) / dof)
        if sigma is not None and dof > 0
        else (sse / dof if dof > 0 else None)
    )
    aic = float(n_obs * math.log(max(sse / n_obs, 1e-300)) + 2 * n_free)
    bic = float(n_obs * math.log(max(sse / n_obs, 1e-300)) + n_free * math.log(n_obs))

    # Critical t-value for 95% confidence interval when dof > 0
    from scipy import stats as scipy_stats

    t_crit = float(scipy_stats.t.ppf(0.975, dof)) if dof > 0 else None

    param_rows = []
    for i, name in enumerate(names):
        val = full_popt[i]
        se = full_stderr[i]
        ci_half = (se * t_crit) if (se is not None and t_crit is not None and name not in fixed_params) else None
        param_rows.append(
            {
                "name": name,
                "value": safe_json_float(val),
                "stdError": safe_json_float(se),
                "ci95Lower": safe_json_float(val - ci_half) if ci_half is not None else None,
                "ci95Upper": safe_json_float(val + ci_half) if ci_half is not None else None,
                "initial": safe_json_float(p0[i]),
                "fixed": name in fixed_params,
            }
        )

    # Dense preview curve (300 points) + numerical 95% Confidence / Prediction bands
    n_grid = int(payload.get("gridPoints") or 300)
    x_grid = np.linspace(float(np.min(x)), float(np.max(x)), max(n_grid, 50))
    y_grid = fn(x_grid, *full_popt)

    ci_lo = ci_hi = pi_lo = pi_hi = None
    if pcov_free is not None and pcov_free.size > 0 and t_crit is not None and n_free > 0:
        try:
            jac = np.zeros((x_grid.size, n_free), dtype=np.float64)
            for k in range(n_free):
                step = max(abs(float(popt_free[k])) * 1e-6, 1e-7)
                p_plus = list(popt_free)
                p_minus = list(popt_free)
                p_plus[k] += step
                p_minus[k] -= step
                jac[:, k] = (packed_fn(x_grid, *p_plus) - packed_fn(x_grid, *p_minus)) / (2.0 * step)
            var_mean = np.maximum(np.einsum("ij,jk,ik->i", jac, pcov_free, jac), 0.0)
            mse_val = sse / max(dof, 1)
            se_mean = np.sqrt(var_mean)
            se_pred = np.sqrt(var_mean + mse_val)
            ci_lo = safe_json_list(y_grid - t_crit * se_mean)
            ci_hi = safe_json_list(y_grid + t_crit * se_mean)
            pi_lo = safe_json_list(y_grid - t_crit * se_pred)
            pi_hi = safe_json_list(y_grid + t_crit * se_pred)
        except Exception:
            ci_lo = ci_hi = pi_lo = pi_hi = None

    # Derived physical metrics for Gaussian / Lorentzian peaks
    derived_metrics: dict[str, Any] = {}
    if model_id == "gaussian":
        sigma_val = abs(full_popt[3])
        amp_val = full_popt[1]
        derived_metrics["fwhm"] = safe_json_float(2.0 * math.sqrt(2.0 * math.log(2.0)) * sigma_val)
        derived_metrics["integratedArea"] = safe_json_float(amp_val * sigma_val * math.sqrt(2.0 * math.pi))

    return {
        "model": model_id,
        "equation": eq,
        "converged": converged,
        "message": str(mesg),
        "nfev": int(infodict.get("nfev", 0)) if isinstance(infodict, dict) else 0,
        "pointsUsed": n_obs,
        "pointsDropped": dropped,
        "parameters": param_rows,
        "metrics": {
            "sse": safe_json_float(sse),
            "rmse": safe_json_float(rmse),
            "mae": safe_json_float(mae),
            "rSquared": safe_json_float(r_sq),
            "adjRSquared": safe_json_float(adj_r_sq),
            "dof": dof,
            "reducedChiSquared": safe_json_float(reduced_chi2),
            "aic": safe_json_float(aic),
            "bic": safe_json_float(bic),
        },
        "derivedMetrics": derived_metrics,
        "xData": safe_json_list(x),
        "yPredicted": safe_json_list(y_pred),
        "residuals": safe_json_list(residuals),
        "curve": {
            "x": safe_json_list(x_grid),
            "y": safe_json_list(y_grid),
            "ci95Lower": ci_lo,
            "ci95Upper": ci_hi,
            "pi95Lower": pi_lo,
            "pi95Upper": pi_hi,
        },
        "warnings": warnings,
    }
