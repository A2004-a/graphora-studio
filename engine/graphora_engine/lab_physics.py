"""Physics and experimental laboratory workflows (Knife-Edge Laser Beam & Uncertainty)."""

from __future__ import annotations

import math
from typing import Any

import numpy as np
from scipy import optimize, signal, special
import sympy as sp
from sympy.parsing.sympy_parser import convert_xor, parse_expr, standard_transformations

from .validation import ValidationError, align_xy_pairs, safe_json_float, safe_json_list


def analyze_knife_edge_beam(payload: dict[str, Any]) -> dict[str, Any]:
    """Analyze a knife-edge laser beam scan (power vs knife position).

    Fits both:
      1. Exact integrated Gaussian erf model:
         P(x) = P0 + (Pmax/2) * [1 + sign * erf(sqrt(2) * (x - x0) / w)]
      2. Numerical spatial derivative |dP/dx| fitted to Gaussian:
         |dP/dx| = A * exp(-2 * ((x - x0) / w)^2)
    Returns 1/e^2 beam radius `w`, beam diameter `2w`, FWHM = w * sqrt(2 ln 2),
    center `x0`, fit quality (R^2, RMSE), and full diagnostic curves.
    """
    pos_unit = payload.get("positionUnit") or "mm"
    pow_unit = payload.get("powerUnit") or "mW"
    smooth_win = int(payload.get("smoothWindow") or 0)

    x, p, _, dropped = align_xy_pairs(
        payload.get("positions") or payload.get("position") or payload.get("x") or [],
        payload.get("powers") or payload.get("power") or payload.get("y") or [],
        min_points=6,
        sort_by_x=True,
    )
    if np.any(np.diff(x) <= 0):
        raise ValidationError("Knife-edge position values must be strictly distinct.")

    p_proc = p.copy()
    if smooth_win >= 5:
        if smooth_win % 2 == 0:
            smooth_win += 1
        smooth_win = min(smooth_win, x.size if x.size % 2 == 1 else x.size - 1)
        if smooth_win >= 5:
            p_proc = signal.savgol_filter(p_proc, window_length=smooth_win, polyorder=2)

    # Determine direction: +1 if power increases with x, -1 if blocked as x increases
    direction = 1.0 if p_proc[-1] >= p_proc[0] else -1.0
    p_low = float(np.percentile(p_proc, 5))
    p_high = float(np.percentile(p_proc, 95))
    p_total0 = max(p_high - p_low, 1e-12)

    # Numerical derivative |dP/dx|
    dp_dx = np.gradient(p_proc, x)
    abs_deriv = np.abs(dp_dx)

    # Initial estimate of center and beam radius from derivative
    idx_peak = int(np.argmax(abs_deriv))
    x0_init = float(x[idx_peak])
    span = max(float(x[-1] - x[0]), 1e-6)
    half_lvl = 0.5 * float(abs_deriv[idx_peak])
    above = np.where(abs_deriv >= half_lvl)[0]
    fwhm_est = max(float(x[above[-1]] - x[above[0]]), span * 0.05) if above.size >= 2 else span * 0.2
    w_init = max(fwhm_est / math.sqrt(2.0 * math.log(2.0)), 1e-6)

    def erf_model(xv: np.ndarray, p0: float, pmax: float, x0: float, w: float) -> np.ndarray:
        return p0 + 0.5 * pmax * (1.0 + direction * special.erf(math.sqrt(2.0) * (xv - x0) / w))

    def gauss_deriv_model(xv: np.ndarray, amp: float, x0: float, w: float) -> np.ndarray:
        return amp * np.exp(-2.0 * ((xv - x0) / w) ** 2)

    # Fit 1: Exact erf profile (noise-robust)
    fit_erf: Any = optimize.curve_fit(
        erf_model,
        x,
        p,
        p0=[p_low, p_total0, x0_init, w_init],
        bounds=([-np.inf, 0.0, float(x[0]) - span, 1e-12], [np.inf, np.inf, float(x[-1]) + span, span * 10.0]),
        maxfev=10000,
    )
    popt_erf, pcov_erf = fit_erf
    p_fit = erf_model(x, *popt_erf)
    erf_res = p - p_fit
    erf_sse = float(np.sum(erf_res ** 2))
    erf_sst = float(np.sum((p - np.mean(p)) ** 2))
    erf_r2 = 1.0 - erf_sse / erf_sst if erf_sst > 0 else 1.0
    erf_rmse = math.sqrt(erf_sse / x.size)
    erf_se = np.sqrt(np.maximum(np.diag(pcov_erf), 0.0))

    # Fit 2: Gaussian on |dP/dx|
    a_init = float(abs_deriv[idx_peak])
    fit_g: Any = optimize.curve_fit(
        gauss_deriv_model,
        x,
        abs_deriv,
        p0=[a_init, float(popt_erf[2]), float(popt_erf[3])],
        bounds=([0.0, float(x[0]) - span, 1e-12], [np.inf, float(x[-1]) + span, span * 10.0]),
        maxfev=10000,
    )
    popt_g, pcov_g = fit_g
    g_fit = gauss_deriv_model(x, *popt_g)
    g_res = abs_deriv - g_fit
    g_sse = float(np.sum(g_res ** 2))
    g_sst = float(np.sum((abs_deriv - np.mean(abs_deriv)) ** 2))
    g_r2 = 1.0 - g_sse / g_sst if g_sst > 0 else 1.0
    g_rmse = math.sqrt(g_sse / x.size)
    g_se = np.sqrt(np.maximum(np.diag(pcov_g), 0.0))

    # Primary reported values come from exact erf integration model (plus derivative cross-check)
    w_erf = float(abs(popt_erf[3]))
    w_erf_se = float(erf_se[3])
    fwhm_factor = math.sqrt(2.0 * math.log(2.0))

    w_deriv = float(abs(popt_g[2]))
    w_deriv_se = float(g_se[2])

    x_grid = np.linspace(float(x[0]), float(x[-1]), 300)

    out: dict[str, Any] = {
        "axisLabel": payload.get("axisLabel") or "X",
        "positionUnit": pos_unit,
        "powerUnit": pow_unit,
        "scanDirection": "opening" if direction > 0 else "blocking",
        "pointsUsed": x.size,
        "pointsDropped": dropped,
        "erfModel": {
            "beamRadius_1e2": safe_json_float(w_erf),
            "beamRadiusStdErr": safe_json_float(w_erf_se),
            "beamDiameter_1e2": safe_json_float(2.0 * w_erf),
            "fwhm": safe_json_float(w_erf * fwhm_factor),
            "centerPosition": safe_json_float(popt_erf[2]),
            "centerStdErr": safe_json_float(erf_se[2]),
            "totalPower": safe_json_float(popt_erf[1]),
            "baselinePower": safe_json_float(popt_erf[0]),
            "rSquared": safe_json_float(erf_r2),
            "rmse": safe_json_float(erf_rmse),
        },
        "derivativeGaussianModel": {
            "beamRadius_1e2": safe_json_float(w_deriv),
            "beamRadiusStdErr": safe_json_float(w_deriv_se),
            "beamDiameter_1e2": safe_json_float(2.0 * w_deriv),
            "fwhm": safe_json_float(w_deriv * fwhm_factor),
            "centerPosition": safe_json_float(popt_g[1]),
            "peakAmplitude": safe_json_float(popt_g[0]),
            "rSquared": safe_json_float(g_r2),
            "rmse": safe_json_float(g_rmse),
        },
        "x": safe_json_list(x),
        "power": safe_json_list(p),
        "absDerivative": safe_json_list(abs_deriv),
        "erfResiduals": safe_json_list(erf_res),
        "derivativeResiduals": safe_json_list(g_res),
        "curve": {
            "x": safe_json_list(x_grid),
            "erfPower": safe_json_list(erf_model(x_grid, *popt_erf)),
            "gaussianDerivative": safe_json_list(gauss_deriv_model(x_grid, *popt_g)),
        },
    }

    # Optional Orthogonal Y-Axis Knife-Edge Scan -> Ellipticity & 2D Spot Matrix
    if payload.get("positionY") and payload.get("powerY"):
        y_res = analyze_knife_edge_beam(
            {
                "position": payload["positionY"],
                "power": payload["powerY"],
                "positionUnit": pos_unit,
                "powerUnit": pow_unit,
                "axisLabel": "Y",
            }
        )
        wx = w_erf
        wy = float(y_res["erfModel"]["beamRadius_1e2"])
        ellip = min(wx, wy) / max(wx, wy, 1e-12)
        x0_c = float(popt_erf[2])
        y0_c = float(y_res["erfModel"]["centerPosition"])
        span_2d = 2.0 * max(wx, wy, 0.5)
        gx_2d = np.linspace(x0_c - span_2d, x0_c + span_2d, 24)
        gy_2d = np.linspace(y0_c - span_2d, y0_c + span_2d, 24)
        GX, GY = np.meshgrid(gx_2d, gy_2d)
        fluence = np.exp(-2.0 * (((GX - x0_c) ** 2) / max(wx ** 2, 1e-12) + ((GY - y0_c) ** 2) / max(wy ** 2, 1e-12)))
        out["dualAxis"] = {
            "yAxisAnalysis": y_res["erfModel"],
            "ellipticity": safe_json_float(ellip),
            "meanBeamRadius_1e2": safe_json_float(0.5 * (wx + wy)),
            "xRange": [safe_json_float(gx_2d[0]), safe_json_float(gx_2d[-1])],
            "yRange": [safe_json_float(gy_2d[0]), safe_json_float(gy_2d[-1])],
            "reconstructed2DMatrix": [[safe_json_float(v) for v in row] for row in fluence],
        }

    return out


def propagate_uncertainty(payload: dict[str, Any]) -> dict[str, Any]:
    """Propagate uncorrelated 1-sigma measurement uncertainties via exact SymPy partial derivatives."""
    expr_txt = (payload.get("expression") or "").strip()
    variables: dict[str, dict[str, float]] = payload.get("variables") or {}
    if not expr_txt or not variables:
        raise ValidationError("Uncertainty propagation requires an expression and variable values/uncertainties.")
    if "__" in expr_txt or "import" in expr_txt:
        raise ValidationError("Invalid expression syntax.")

    local = {
        "sin": sp.sin,
        "cos": sp.cos,
        "tan": sp.tan,
        "exp": sp.exp,
        "log": sp.log,
        "ln": sp.log,
        "sqrt": sp.sqrt,
        "pi": sp.pi,
    }
    sym_map = {name: sp.Symbol(name, real=True) for name in variables}
    local.update(sym_map)
    safe_globals = {
        "__builtins__": {},
        "Integer": sp.Integer,
        "Float": sp.Float,
        "Rational": sp.Rational,
        "Symbol": sp.Symbol,
        "Function": sp.Function,
    }
    expr = parse_expr(
        expr_txt,
        local_dict=local,
        global_dict=safe_globals,
        transformations=standard_transformations + (convert_xor,),
    )
    subs = {sym_map[k]: float(v["value"]) for k, v in variables.items()}

    nominal = float(expr.evalf(subs=subs))
    var_sum = 0.0
    contributions: list[dict[str, Any]] = []
    for name, info in variables.items():
        sigma = float(info.get("uncertainty") or 0.0)
        diff_expr: Any = sp.diff(expr, sym_map[name])
        partial = float(diff_expr.evalf(subs=subs))
        contrib = (partial * sigma) ** 2
        var_sum += contrib
        contributions.append(
            {
                "variable": name,
                "partialDerivative": safe_json_float(partial),
                "uncertainty": safe_json_float(sigma),
                "varianceContribution": safe_json_float(contrib),
            }
        )
    total_sigma = math.sqrt(var_sum)
    return {
        "expression": str(expr),
        "value": safe_json_float(nominal),
        "uncertainty": safe_json_float(total_sigma),
        "relativeUncertaintyPct": safe_json_float((total_sigma / abs(nominal)) * 100.0 if nominal != 0 else None),
        "contributions": contributions,
    }
