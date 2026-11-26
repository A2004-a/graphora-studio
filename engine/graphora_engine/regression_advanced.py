"""Advanced regression diagnostics, bootstrap CI, Monte Carlo uncertainty, and dataset comparison."""

from __future__ import annotations

import math
from typing import Any

import numpy as np
from scipy import stats
from sklearn.linear_model import HuberRegressor, Lasso, Ridge

from .symbolic_math import _safe_parse
from .validation import ValidationError, align_xy_pairs, safe_json_float, safe_json_list


def run_advanced_regression(payload: dict[str, Any]) -> dict[str, Any]:
    """Execute Multiple Linear Regression (with VIF & Durbin-Watson) or Robust Huber Regression."""
    method = (payload.get("method") or "multiple_ols").lower()
    predictors: list[list[Any]] = payload.get("predictors") or []
    predictor_names: list[str] = payload.get("predictorNames") or [f"X{i+1}" for i in range(len(predictors))]
    y_raw: list[Any] = payload.get("y") or []

    if not predictors or not y_raw:
        raise ValidationError("Regression requires predictor columns and a target Y column.")

    n_rows = len(y_raw)
    if any(len(col) != n_rows for col in predictors):
        raise ValidationError("All predictor columns must match target Y row count.")

    mat = np.column_stack([[float(v) if v is not None else np.nan for v in col] for col in predictors])
    y_arr = np.asarray([float(v) if v is not None else np.nan for v in y_raw], dtype=np.float64)
    mask = np.isfinite(y_arr) & np.all(np.isfinite(mat), axis=1)
    X = mat[mask]
    y = y_arr[mask]
    n, p = X.shape
    if n <= p + 1:
        raise ValidationError(f"Insufficient valid observations ({n}) for {p} predictors.")

    if method == "robust_huber":
        model = HuberRegressor(max_iter=500)
        model.fit(X, y)
        y_pred = model.predict(X)
        residuals = y - y_pred
        sse = float(np.sum(residuals ** 2))
        sst = float(np.sum((y - np.mean(y)) ** 2))
        r2 = 1.0 - sse / sst if sst > 0 else 1.0
        rmse = math.sqrt(sse / n)
        coeffs = [{"name": "Intercept", "estimate": safe_json_float(model.intercept_), "stdError": None, "tStat": None, "pValue": None, "vif": None}]
        for idx, nm in enumerate(predictor_names):
            coeffs.append({"name": nm, "estimate": safe_json_float(model.coef_[idx]), "stdError": None, "tStat": None, "pValue": None, "vif": None})
        return {
            "method": "robust_huber",
            "n": int(n),
            "rSquared": safe_json_float(r2),
            "rmse": safe_json_float(rmse),
            "outliersFlagged": int(np.count_nonzero(model.outliers_)),
            "coefficients": coeffs,
            "yPredicted": safe_json_list(y_pred),
            "residuals": safe_json_list(residuals),
            "assumptions": "Huber loss downweights Y-space outliers automatically without dropping rows.",
        }

    if method in {"ridge", "lasso"}:
        alpha = max(1e-6, float(payload.get("alpha") if payload.get("alpha") is not None else 1.0))
        reg = Ridge(alpha=alpha) if method == "ridge" else Lasso(alpha=alpha, max_iter=5000)
        reg.fit(X, y)
        y_pred = reg.predict(X)
        residuals = y - y_pred
        sse = float(np.sum(residuals ** 2))
        sst = float(np.sum((y - np.mean(y)) ** 2))
        r2 = 1.0 - sse / sst if sst > 0 else 1.0
        rmse = math.sqrt(sse / n)
        coeffs = [{"name": "Intercept", "estimate": safe_json_float(reg.intercept_), "stdError": None, "tStat": None, "pValue": None, "vif": None}]
        for idx, nm in enumerate(predictor_names):
            coeffs.append({"name": nm, "estimate": safe_json_float(reg.coef_[idx]), "stdError": None, "tStat": None, "pValue": None, "vif": None})
        return {
            "method": method,
            "alpha": safe_json_float(alpha),
            "n": int(n),
            "rSquared": safe_json_float(r2),
            "rmse": safe_json_float(rmse),
            "coefficients": coeffs,
            "yPredicted": safe_json_list(y_pred),
            "residuals": safe_json_list(residuals),
            "assumptions": f"{'L2 Ridge' if method == 'ridge' else 'L1 Lasso'} shrinkage (alpha={alpha}) reduces variance under collinearity.",
        }

    # Multiple OLS with full inference & diagnostics
    X_design = np.column_stack([np.ones(n), X])
    beta, _, _, _ = np.linalg.lstsq(X_design, y, rcond=None)
    y_pred = X_design @ beta
    residuals = y - y_pred
    dof = n - (p + 1)
    sse = float(np.sum(residuals ** 2))
    sst = float(np.sum((y - np.mean(y)) ** 2))
    r2 = 1.0 - sse / sst if sst > 0 else 1.0
    adj_r2 = 1.0 - (1.0 - r2) * (n - 1) / dof if dof > 0 and sst > 0 else r2
    mse = sse / dof
    rmse = math.sqrt(sse / n)

    cov_beta = mse * np.linalg.pinv(X_design.T @ X_design)
    se_beta = np.sqrt(np.maximum(np.diag(cov_beta), 0.0))

    # Variance Inflation Factors (VIF) when p >= 2
    vifs: list[float | None] = [None]
    for j in range(p):
        if p == 1:
            vifs.append(1.0)
        else:
            other = np.delete(X, j, axis=1)
            other_d = np.column_stack([np.ones(n), other])
            b_j, _, _, _ = np.linalg.lstsq(other_d, X[:, j], rcond=None)
            res_j = X[:, j] - other_d @ b_j
            sst_j = float(np.sum((X[:, j] - np.mean(X[:, j])) ** 2))
            r2_j = 1.0 - float(np.sum(res_j ** 2)) / sst_j if sst_j > 0 else 0.0
            vifs.append(1.0 / max(1.0 - r2_j, 1e-12))

    coeffs = []
    all_names = ["Intercept"] + predictor_names
    for idx, nm in enumerate(all_names):
        se = float(se_beta[idx])
        t_val = float(beta[idx] / se) if se > 0 else None
        p_val = float(2.0 * (1.0 - stats.t.cdf(abs(t_val), dof))) if t_val is not None else None
        coeffs.append(
            {
                "name": nm,
                "estimate": safe_json_float(beta[idx]),
                "stdError": safe_json_float(se),
                "tStat": safe_json_float(t_val),
                "pValue": safe_json_float(p_val),
                "vif": safe_json_float(vifs[idx]),
            }
        )

    # Durbin-Watson autocorrelation statistic
    dw = float(np.sum(np.diff(residuals) ** 2) / max(sse, 1e-15))
    # Overall F-statistic
    ssr = sst - sse
    f_stat = (ssr / p) / max(mse, 1e-15)
    f_p = float(1.0 - stats.f.cdf(f_stat, p, dof))

    # Leverage h_ii, Cook's Distance, and 95% Confidence / Prediction Intervals
    xtx_inv = np.linalg.pinv(X_design.T @ X_design)
    leverage = np.einsum("ij,jk,ik->i", X_design, xtx_inv, X_design)
    leverage_clipped = np.clip(leverage, 0.0, 0.999999)
    cooks_d = (residuals ** 2 / max((p + 1) * mse, 1e-15)) * (leverage_clipped / np.maximum((1.0 - leverage_clipped) ** 2, 1e-12))
    high_influence = [int(i) for i, d in enumerate(cooks_d) if d > (4.0 / n)]

    t_crit = float(stats.t.ppf(0.975, dof))
    se_mean = np.sqrt(np.maximum(mse * leverage_clipped, 0.0))
    se_pred = np.sqrt(np.maximum(mse * (1.0 + leverage_clipped), 0.0))

    return {
        "method": "multiple_ols",
        "n": int(n),
        "dof": int(dof),
        "rSquared": safe_json_float(r2),
        "adjRSquared": safe_json_float(adj_r2),
        "rmse": safe_json_float(rmse),
        "fStatistic": safe_json_float(f_stat),
        "fPValue": safe_json_float(f_p),
        "durbinWatson": safe_json_float(dw),
        "maxCooksD": safe_json_float(np.max(cooks_d)),
        "highInfluenceIndices": high_influence,
        "leverage": safe_json_list(leverage),
        "cooksDistance": safe_json_list(cooks_d),
        "ci95Lower": safe_json_list(y_pred - t_crit * se_mean),
        "ci95Upper": safe_json_list(y_pred + t_crit * se_mean),
        "pi95Lower": safe_json_list(y_pred - t_crit * se_pred),
        "pi95Upper": safe_json_list(y_pred + t_crit * se_pred),
        "coefficients": coeffs,
        "yPredicted": safe_json_list(y_pred),
        "residuals": safe_json_list(residuals),
        "assumptions": "Assumes linear relationship, independent homoscedastic normal residuals, and low multicollinearity (VIF < 5).",
    }


def run_bootstrap_or_monte_carlo(payload: dict[str, Any]) -> dict[str, Any]:
    """Execute non-parametric Bootstrap CI or Monte Carlo uncertainty simulation."""
    mode = (payload.get("mode") or "bootstrap").lower()
    rng = np.random.default_rng(int(payload.get("seed") or 42))

    if mode == "bootstrap":
        raw = payload.get("values") or []
        arr = np.asarray([float(v) for v in raw if v is not None], dtype=np.float64)
        arr = arr[np.isfinite(arr)]
        if arr.size < 3:
            raise ValidationError("Bootstrap requires at least 3 numeric values.")
        stat_name = (payload.get("statistic") or "mean").lower()
        n_boot = max(200, min(int(payload.get("nIterations") or 2000), 20000))
        stat_fn = np.median if stat_name == "median" else (lambda a: np.std(a, ddof=1)) if stat_name == "std" else np.mean
        obs = float(stat_fn(arr))
        samples = rng.choice(arr, size=(n_boot, arr.size), replace=True)
        boot_vals = np.array([stat_fn(row) for row in samples], dtype=np.float64)
        ci_low, ci_high = np.percentile(boot_vals, [2.5, 97.5])
        return {
            "mode": "bootstrap",
            "statistic": stat_name,
            "nIterations": n_boot,
            "observed": safe_json_float(obs),
            "bootstrapMean": safe_json_float(np.mean(boot_vals)),
            "bootstrapStdError": safe_json_float(np.std(boot_vals, ddof=1)),
            "ci95Lower": safe_json_float(ci_low),
            "ci95Upper": safe_json_float(ci_high),
        }

    if mode == "monte_carlo":
        expr_txt = str(payload.get("expression") or "")
        variables: dict[str, dict[str, Any]] = payload.get("variables") or {}
        if not expr_txt or not variables:
            raise ValidationError("Monte Carlo uncertainty requires an equation and variable distributions.")
        n_sim = max(500, min(int(payload.get("nIterations") or 10000), 50000))
        expr = _safe_parse(expr_txt, list(variables.keys()))
        import sympy as sp

        sym_list = [sp.Symbol(k, real=True) for k in variables.keys()]
        fn = sp.lambdify(sym_list, expr, modules=["numpy"])
        draws = []
        for k, spec in variables.items():
            val = float(spec.get("value", 0.0))
            unc = float(spec.get("uncertainty", 0.0))
            dist = (spec.get("distribution") or "normal").lower()
            if dist == "uniform":
                draws.append(rng.uniform(val - unc, val + unc, size=n_sim))
            else:
                draws.append(rng.normal(val, max(unc, 0.0), size=n_sim))
        sim_out = np.asarray(fn(*draws), dtype=np.float64)
        sim_out = sim_out[np.isfinite(sim_out)]
        if sim_out.size == 0:
            raise ValidationError("Monte Carlo simulation produced no finite evaluations.")
        lo, med, hi = np.percentile(sim_out, [2.5, 50.0, 97.5])
        hist_counts, edges = np.histogram(sim_out, bins=30)
        return {
            "mode": "monte_carlo",
            "expression": str(expr),
            "nValid": int(sim_out.size),
            "mean": safe_json_float(np.mean(sim_out)),
            "median": safe_json_float(med),
            "stdDev": safe_json_float(np.std(sim_out, ddof=1)),
            "ci95Lower": safe_json_float(lo),
            "ci95Upper": safe_json_float(hi),
            "histogram": {"counts": [int(c) for c in hist_counts], "edges": safe_json_list(edges)},
        }

    raise ValidationError(f"Unsupported simulation mode '{mode}'.")


def compare_datasets(payload: dict[str, Any]) -> dict[str, Any]:
    """Compare two aligned Y datasets (difference, ratio, RMSE, bias, Pearson r)."""
    a, b, _, dropped = align_xy_pairs(payload.get("y1") or [], payload.get("y2") or [], min_points=2)
    diff = a - b
    with np.errstate(divide="ignore", invalid="ignore"):
        ratio = np.where(b != 0, a / b, np.nan)
    rmse = float(np.sqrt(np.mean(diff ** 2)))
    mae = float(np.mean(np.abs(diff)))
    bias = float(np.mean(diff))
    max_abs = float(np.max(np.abs(diff)))
    pr = stats.pearsonr(a, b) if a.size >= 3 and np.std(a) > 0 and np.std(b) > 0 else None
    return {
        "n": int(a.size),
        "dropped": dropped,
        "rmse": safe_json_float(rmse),
        "mae": safe_json_float(mae),
        "meanBias": safe_json_float(bias),
        "maxAbsDifference": safe_json_float(max_abs),
        "pearsonR": safe_json_float(pr.statistic) if pr else None,
        "pearsonPValue": safe_json_float(pr.pvalue) if pr else None,
        "difference": safe_json_list(diff),
        "ratio": safe_json_list(ratio),
    }
