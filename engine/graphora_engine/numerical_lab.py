"""Numerical solvers (root finding, optimization, ODE IVP) & parametric simulation sweeps."""

from __future__ import annotations

from typing import Any

import numpy as np
import sympy as sp
from scipy import integrate, optimize

from .symbolic_math import _safe_parse
from .validation import ValidationError, safe_json_float, safe_json_list


def _compile_expr(expr_txt: str, var_names: list[str], extra_params: dict[str, float] | None = None):
    cleaned = expr_txt.strip()
    parse_syms = list(dict.fromkeys([*var_names, *(extra_params.keys() if extra_params else ())]))
    if "=" in cleaned:
        lhs, rhs = cleaned.split("=", 1)
        expr = _safe_parse(lhs, parse_syms) - _safe_parse(rhs, parse_syms)
    else:
        expr = _safe_parse(cleaned, parse_syms)
    if extra_params:
        expr = expr.subs({sp.Symbol(k, real=True): float(v) for k, v in extra_params.items()})
    syms = [sp.Symbol(v, real=True) for v in var_names]
    fn = sp.lambdify(syms, expr, modules=["numpy"])
    return expr, fn


def run_numerical_solver(payload: dict[str, Any]) -> dict[str, Any]:
    """Execute numerical root finding, minimization, ODE integration, or parameter sweep."""
    mode = (payload.get("mode") or "root").lower()

    if mode == "root":
        expr_txt = str(payload.get("expression") or "").strip()
        var_name = str(payload.get("variable") or "x").strip() or "x"
        a = float(payload.get("a") if payload.get("a") is not None else -10.0)
        b = float(payload.get("b") if payload.get("b") is not None else 10.0)
        x0 = float(payload.get("x0") if payload.get("x0") is not None else 0.5 * (a + b))
        if not np.isfinite(a) or not np.isfinite(b) or a >= b:
            raise ValidationError("Root bracket requires finite a < b.")

        _, fn = _compile_expr(expr_txt, [var_name])

        def f_scalar(val: float) -> float:
            res = float(np.real(fn(val)))
            if not np.isfinite(res):
                raise ValidationError(f"Expression became non-finite at {var_name}={val}.")
            return res

        roots_found: list[float] = []
        xs_scan = np.linspace(a, b, 240)
        ys_scan = []
        for xv in xs_scan:
            try:
                ys_scan.append(float(np.real(fn(float(xv)))))
            except Exception:
                ys_scan.append(float("nan"))

        for i in range(len(xs_scan) - 1):
            y1, y2 = ys_scan[i], ys_scan[i + 1]
            if not (np.isfinite(y1) and np.isfinite(y2)):
                continue
            if y1 == 0.0:
                roots_found.append(float(xs_scan[i]))
            elif y1 * y2 < 0.0:
                r_raw: Any = optimize.brentq(f_scalar, float(xs_scan[i]), float(xs_scan[i + 1]), maxiter=200)
                r = float(r_raw)
                if not any(abs(r - prev) < 1e-6 for prev in roots_found):
                    roots_found.append(r)

        method_used = "brentq"
        if not roots_found:
            method_used = "secant"
            sol = optimize.root_scalar(f_scalar, x0=x0, x1=x0 + 1e-3 * (b - a), method="secant", maxiter=200)
            if not sol.converged:
                raise ValidationError(f"No root found on [{a}, {b}] and secant from {x0} did not converge.")
            roots_found = [float(sol.root)]

        primary = roots_found[0]
        curve_x = np.linspace(a, b, 200)
        curve_y = [float(np.real(fn(float(xv)))) if np.isfinite(fn(float(xv))) else None for xv in curve_x]
        return {
            "mode": "root",
            "method": method_used,
            "expression": expr_txt,
            "variable": var_name,
            "root": safe_json_float(primary),
            "allRoots": [safe_json_float(r) for r in roots_found[:20]],
            "residual": safe_json_float(f_scalar(primary)),
            "curveX": safe_json_list(curve_x),
            "curveY": curve_y,
        }

    if mode == "minimize":
        expr_txt = str(payload.get("expression") or "").strip()
        variables: list[str] = [str(v).strip() for v in (payload.get("variables") or ["x"]) if str(v).strip()]
        if not variables:
            variables = ["x"]
        init = payload.get("initialGuess")
        if init is None:
            x0_arr = np.zeros(len(variables), dtype=np.float64)
        elif isinstance(init, (int, float)):
            x0_arr = np.array([float(init)], dtype=np.float64)
        else:
            x0_arr = np.asarray([float(v) for v in init], dtype=np.float64)
        if x0_arr.size != len(variables):
            raise ValidationError("Initial guess dimensionality must match variable count.")

        bounds_raw = payload.get("bounds")
        bounds = None
        if isinstance(bounds_raw, list) and len(bounds_raw) == len(variables):
            bounds = [(float(lo), float(hi)) for lo, hi in bounds_raw]

        _, fn = _compile_expr(expr_txt, variables)

        def obj(vec: np.ndarray) -> float:
            val = float(np.real(fn(*[float(v) for v in vec])))
            return val if np.isfinite(val) else 1e30

        res = optimize.minimize(obj, x0_arr, bounds=bounds, method="L-BFGS-B" if bounds else "BFGS")
        out: dict[str, Any] = {
            "mode": "minimize",
            "expression": expr_txt,
            "variables": variables,
            "xOpt": {v: safe_json_float(res.x[i]) for i, v in enumerate(variables)},
            "fMin": safe_json_float(res.fun),
            "success": bool(res.success),
            "iterations": int(getattr(res, "nit", 0)),
            "message": str(res.message),
        }
        if len(variables) == 1:
            x_center = float(res.x[0])
            span = max(abs(x_center) * 0.5, 5.0)
            cx = np.linspace(x_center - span, x_center + span, 200)
            cy = [float(np.real(fn(float(xv)))) if np.isfinite(fn(float(xv))) else None for xv in cx]
            out["curveX"] = safe_json_list(cx)
            out["curveY"] = cy
        return out

    if mode == "ode":
        eqs = payload.get("equations") or []
        if not isinstance(eqs, list) or not eqs:
            raise ValidationError("ODE solver requires at least one state equation {'var', 'expr'}.")
        t_var = str(payload.get("tVar") or "t").strip() or "t"
        state_vars = [str(eq.get("var") or "").strip() for eq in eqs]
        if any(not v for v in state_vars) or len(set(state_vars)) != len(state_vars):
            raise ValidationError("Each ODE state equation needs a unique 'var' name.")

        t_span_raw = payload.get("tSpan") or [0.0, 10.0]
        t0, t1 = float(t_span_raw[0]), float(t_span_raw[1])
        if not np.isfinite(t0) or not np.isfinite(t1) or t1 <= t0:
            raise ValidationError("ODE integration tSpan must satisfy t0 < t1.")

        n_pts = max(20, min(int(payload.get("nPoints") or 200), 5000))
        params: dict[str, float] = {str(k): float(v) for k, v in (payload.get("params") or {}).items()}
        y0_map = payload.get("y0") or {}
        if isinstance(y0_map, list):
            y0 = [float(v) for v in y0_map]
        else:
            y0 = [float(y0_map.get(v, 1.0)) for v in state_vars]
        if len(y0) != len(state_vars):
            raise ValidationError("Initial condition count must match number of state variables.")

        all_syms = [t_var, *state_vars, *params.keys()]
        compiled = [_compile_expr(str(eq.get("expr") or ""), all_syms, params)[1] for eq in eqs]

        def rhs(t_val: float, state_vec: np.ndarray) -> list[float]:
            args = [t_val, *[float(v) for v in state_vec], *params.values()]
            return [float(np.real(fn(*args))) for fn in compiled]

        solver_name = str(payload.get("solver") or "RK45")
        t_eval = np.linspace(t0, t1, n_pts)
        sol = integrate.solve_ivp(rhs, (t0, t1), y0, method=solver_name, t_eval=t_eval)
        if not sol.success:
            raise ValidationError(f"ODE solver failed: {sol.message}")

        series = {state_vars[i]: safe_json_list(sol.y[i]) for i in range(len(state_vars))}
        return {
            "mode": "ode",
            "solver": solver_name,
            "tVar": t_var,
            "t": safe_json_list(sol.t),
            "stateVars": state_vars,
            "series": series,
            "nfev": int(sol.nfev),
            "message": str(sol.message),
        }

    if mode == "sweep":
        sweep_kind = (payload.get("sweepKind") or "expression").lower()
        sweep_param = str(payload.get("sweepParam") or "a").strip()
        sweep_vals = [float(v) for v in (payload.get("sweepValues") or [1.0, 2.0, 3.0])]
        if not sweep_param or not sweep_vals:
            raise ValidationError("Sweep requires sweepParam and non-empty sweepValues.")
        if len(sweep_vals) > 25:
            raise ValidationError("Sweep is limited to at most 25 parameter curves at once.")

        fixed_params: dict[str, float] = {str(k): float(v) for k, v in (payload.get("fixedParams") or {}).items()}
        if sweep_kind == "ode":
            eqs = payload.get("equations") or []
            target_var = str(payload.get("outputVar") or (eqs[0]["var"] if eqs else "y"))
            t_arr: list[float] = []
            curves: list[dict[str, Any]] = []
            for pv in sweep_vals:
                ode_res = run_numerical_solver(
                    {
                        "mode": "ode",
                        "tVar": payload.get("tVar") or "t",
                        "tSpan": payload.get("tSpan") or [0.0, 10.0],
                        "nPoints": payload.get("nPoints") or 200,
                        "equations": eqs,
                        "y0": payload.get("y0") or {},
                        "params": {**fixed_params, sweep_param: pv},
                        "solver": payload.get("solver") or "RK45",
                    }
                )
                if not t_arr:
                    t_arr = ode_res["t"]
                if target_var not in ode_res["series"]:
                    raise ValidationError(f"Output variable '{target_var}' not found in ODE equations.")
                curves.append({"label": f"{sweep_param}={pv:g}", "paramValue": safe_json_float(pv), "y": ode_res["series"][target_var]})
            return {"mode": "sweep", "sweepKind": "ode", "xLabel": payload.get("tVar") or "t", "x": t_arr, "curves": curves}

        expr_txt = str(payload.get("expression") or "").strip()
        x_var = str(payload.get("xVar") or "x").strip() or "x"
        x_range = payload.get("xRange") or [0.0, 10.0, 200]
        x_min, x_max = float(x_range[0]), float(x_range[1])
        n_pts = max(10, min(int(x_range[2]) if len(x_range) > 2 else 200, 5000))
        if not np.isfinite(x_min) or not np.isfinite(x_max) or x_max <= x_min:
            raise ValidationError("Expression sweep requires finite xMin < xMax.")

        xs = np.linspace(x_min, x_max, n_pts)
        curves = []
        for pv in sweep_vals:
            sub = {**fixed_params, sweep_param: pv}
            _, fn = _compile_expr(expr_txt, [x_var], sub)
            ys = []
            for xv in xs:
                try:
                    val = float(np.real(fn(float(xv))))
                    ys.append(safe_json_float(val) if np.isfinite(val) else None)
                except Exception:
                    ys.append(None)
            curves.append({"label": f"{sweep_param}={pv:g}", "paramValue": safe_json_float(pv), "y": ys})
        return {"mode": "sweep", "sweepKind": "expression", "xLabel": x_var, "x": safe_json_list(xs), "curves": curves}

    raise ValidationError(f"Unknown numerical solver mode: {mode}")
