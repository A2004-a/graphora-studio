"""Descriptive, inferential, correlation, and distribution statistics engine."""

from __future__ import annotations

import math
from typing import Any

import numpy as np
from scipy import stats

from .validation import ValidationError, align_xy_pairs, safe_json_float, safe_json_list, to_finite_float_array


def descriptive_stats(values: list[Any], name: str = "Column") -> dict[str, Any]:
    """Compute complete descriptive statistics on a numerical dataset."""
    arr, dropped = to_finite_float_array(values, name=name)
    n = int(arr.size)
    mean = float(np.mean(arr))
    median = float(np.median(arr))
    q1, q3 = np.percentile(arr, [25, 75])
    iqr = float(q3 - q1)
    std_s = float(np.std(arr, ddof=1)) if n > 1 else 0.0
    var_s = float(np.var(arr, ddof=1)) if n > 1 else 0.0
    sem = std_s / math.sqrt(n) if n > 1 else 0.0
    ci95 = float(stats.t.ppf(0.975, n - 1) * sem) if n > 1 else None
    skew = float(stats.skew(arr, bias=False)) if n >= 3 and std_s > 0 else None
    kurt = float(stats.kurtosis(arr, bias=False)) if n >= 4 and std_s > 0 else None

    mode_res = stats.mode(arr, keepdims=True)
    mode_val = safe_json_float(mode_res.mode[0]) if int(mode_res.count[0]) > 1 else None
    mad = float(np.median(np.abs(arr - float(median))))
    cv_pct = (std_s / abs(mean) * 100.0) if abs(mean) > 1e-15 else None

    return {
        "name": name,
        "count": n,
        "missingCount": dropped,
        "sum": safe_json_float(np.sum(arr)),
        "mean": safe_json_float(mean),
        "median": safe_json_float(median),
        "mad": safe_json_float(mad),
        "cvPercent": safe_json_float(cv_pct),
        "mode": mode_val,
        "variance": safe_json_float(var_s),
        "stdDev": safe_json_float(std_s),
        "stdError": safe_json_float(sem),
        "ci95HalfWidth": safe_json_float(ci95),
        "min": safe_json_float(np.min(arr)),
        "max": safe_json_float(np.max(arr)),
        "range": safe_json_float(np.ptp(arr)),
        "q1": safe_json_float(q1),
        "q3": safe_json_float(q3),
        "iqr": safe_json_float(iqr),
        "p5": safe_json_float(np.percentile(arr, 5)),
        "p95": safe_json_float(np.percentile(arr, 95)),
        "skewness": safe_json_float(skew),
        "kurtosis": safe_json_float(kurt),
    }


def run_statistical_test(payload: dict[str, Any]) -> dict[str, Any]:
    """Execute validated statistical hypothesis tests, correlation, ANOVA, or distribution fits."""
    test_type = (payload.get("testType") or "descriptive").lower()
    groups: list[list[Any]] = payload.get("groups") or []
    group_names: list[str] = payload.get("groupNames") or [f"Group {i+1}" for i in range(len(groups))]
    alpha = float(payload.get("alpha") or 0.05)

    if test_type == "descriptive":
        summaries = [descriptive_stats(g, group_names[i] if i < len(group_names) else f"Group {i+1}") for i, g in enumerate(groups)]
        return {"testType": "descriptive", "summaries": summaries}

    if test_type == "ttest_1samp":
        if not groups:
            raise ValidationError("One-sample t-test requires one sample column.")
        arr, dropped = to_finite_float_array(groups[0], group_names[0])
        if arr.size < 2:
            raise ValidationError("One-sample t-test requires at least 2 observations.")
        popmean = float(payload.get("mu0") or 0.0)
        res = stats.ttest_1samp(arr, popmean=popmean)
        sd = float(np.std(arr, ddof=1))
        d = (float(np.mean(arr)) - popmean) / sd if sd > 0 else None
        return {
            "testType": "ttest_1samp",
            "statisticName": "t",
            "statistic": safe_json_float(res.statistic),
            "pValue": safe_json_float(res.pvalue),
            "dof": int(arr.size - 1),
            "effectSizeName": "Cohen's d",
            "effectSize": safe_json_float(d),
            "significant": bool(res.pvalue < alpha),
            "alpha": alpha,
            "summary": descriptive_stats(arr.tolist(), group_names[0]),
            "assumptions": "Assumes independent observations and approximately normal sample mean distribution.",
            "warnings": [f"Dropped {dropped} missing entries."] if dropped else [],
        }

    if test_type == "ttest_ind":
        if len(groups) < 2:
            raise ValidationError("Independent t-test requires two groups.")
        a, drop_a = to_finite_float_array(groups[0], group_names[0])
        b, drop_b = to_finite_float_array(groups[1], group_names[1])
        if a.size < 2 or b.size < 2:
            raise ValidationError("Each group must contain at least 2 observations.")
        equal_var = bool(payload.get("equalVar", False))
        res = stats.ttest_ind(a, b, equal_var=equal_var)
        lev = stats.levene(a, b)
        # Welch-Satterthwaite or pooled DoF
        va, vb = float(np.var(a, ddof=1)), float(np.var(b, ddof=1))
        na, nb = a.size, b.size
        if equal_var:
            dof = float(na + nb - 2)
            sp = math.sqrt(((na - 1) * va + (nb - 1) * vb) / dof)
            d = (float(np.mean(a)) - float(np.mean(b))) / sp if sp > 0 else None
        else:
            num = (va / na + vb / nb) ** 2
            den = ((va / na) ** 2) / (na - 1) + ((vb / nb) ** 2) / (nb - 1)
            dof = num / den if den > 0 else float(na + nb - 2)
            sp = math.sqrt(0.5 * (va + vb))
            d = (float(np.mean(a)) - float(np.mean(b))) / sp if sp > 0 else None
        return {
            "testType": "ttest_ind",
            "variant": "Student's t-test" if equal_var else "Welch's t-test",
            "statisticName": "t",
            "statistic": safe_json_float(res.statistic),
            "pValue": safe_json_float(res.pvalue),
            "dof": safe_json_float(dof),
            "levenePValue": safe_json_float(lev.pvalue),
            "effectSizeName": "Cohen's d",
            "effectSize": safe_json_float(d),
            "significant": bool(res.pvalue < alpha),
            "alpha": alpha,
            "summaries": [descriptive_stats(a.tolist(), group_names[0]), descriptive_stats(b.tolist(), group_names[1])],
            "assumptions": "Assumes independent random samples; Welch's test does not assume equal variances.",
            "warnings": [f"Dropped {drop_a + drop_b} missing entries."] if (drop_a + drop_b) else [],
        }

    if test_type == "ttest_rel":
        if len(groups) < 2:
            raise ValidationError("Paired t-test requires two paired columns.")
        a, b, _, dropped = align_xy_pairs(groups[0], groups[1], min_points=2)
        res = stats.ttest_rel(a, b)
        diff = a - b
        sd = float(np.std(diff, ddof=1))
        d = float(np.mean(diff)) / sd if sd > 0 else None
        return {
            "testType": "ttest_rel",
            "statisticName": "t",
            "statistic": safe_json_float(res.statistic),
            "pValue": safe_json_float(res.pvalue),
            "dof": int(a.size - 1),
            "effectSizeName": "Cohen's dz",
            "effectSize": safe_json_float(d),
            "significant": bool(res.pvalue < alpha),
            "alpha": alpha,
            "assumptions": "Assumes paired differences (A - B) are approximately normally distributed.",
            "warnings": [f"Excluded {dropped} incomplete pairs."] if dropped else [],
        }

    if test_type == "anova":
        if len(groups) < 2:
            raise ValidationError("One-way ANOVA requires at least 2 groups.")
        clean_groups = []
        summaries = []
        total_dropped = 0
        for i, g in enumerate(groups):
            nm = group_names[i] if i < len(group_names) else f"Group {i+1}"
            arr, d = to_finite_float_array(g, nm)
            total_dropped += d
            clean_groups.append(arr)
            summaries.append(descriptive_stats(arr.tolist(), nm))
        res = stats.f_oneway(*clean_groups)
        k = len(clean_groups)
        n_total = sum(g.size for g in clean_groups)
        grand_mean = float(np.mean(np.concatenate(clean_groups)))
        ss_between = sum(float(g.size * (np.mean(g) - grand_mean) ** 2) for g in clean_groups)
        ss_within = sum(float(np.sum((g - np.mean(g)) ** 2)) for g in clean_groups)
        eta_sq = ss_between / (ss_between + ss_within) if (ss_between + ss_within) > 0 else 0.0
        return {
            "testType": "anova",
            "statisticName": "F",
            "statistic": safe_json_float(res.statistic),
            "pValue": safe_json_float(res.pvalue),
            "dofBetween": k - 1,
            "dofWithin": n_total - k,
            "effectSizeName": "Eta-squared",
            "effectSize": safe_json_float(eta_sq),
            "significant": bool(res.pvalue < alpha),
            "alpha": alpha,
            "summaries": summaries,
            "assumptions": "Assumes independent groups, normal residuals, and homogeneity of variance.",
            "warnings": [f"Dropped {total_dropped} missing values."] if total_dropped else [],
        }

    if test_type == "chi2":
        observed = payload.get("observed")
        expected = payload.get("expected")
        if observed is None and len(groups) >= 1:
            observed = groups[0]
            if len(groups) >= 2:
                expected = groups[1]
        if observed is None:
            raise ValidationError("Chi-square test requires observed frequencies or contingency table.")
        obs_arr = np.asarray(observed, dtype=np.float64)
        if obs_arr.ndim == 2:
            chi2, p, dof, exp_arr = stats.chi2_contingency(obs_arr)
            return {
                "testType": "chi2_contingency",
                "statisticName": "chi2",
                "statistic": safe_json_float(chi2),
                "pValue": safe_json_float(p),
                "dof": int(dof),
                "expected": exp_arr.tolist(),
                "significant": bool(p < alpha),
                "alpha": alpha,
                "assumptions": "Expected cell counts should generally be >= 5 for asymptotic chi-square validity.",
            }
        obs_clean, _ = to_finite_float_array(obs_arr.tolist(), "observed")
        exp_clean = None
        if expected is not None:
            exp_clean, _ = to_finite_float_array(expected, "expected")
        res = stats.chisquare(obs_clean, f_exp=exp_clean)
        return {
            "testType": "chi2_goodness",
            "statisticName": "chi2",
            "statistic": safe_json_float(res.statistic),
            "pValue": safe_json_float(res.pvalue),
            "dof": int(obs_clean.size - 1),
            "significant": bool(res.pvalue < alpha),
            "alpha": alpha,
            "assumptions": "Requires non-negative frequency counts and expected frequencies >= 5.",
        }

    if test_type == "mann_whitney":
        if len(groups) < 2:
            raise ValidationError("Mann-Whitney U test requires two independent groups.")
        a, _ = to_finite_float_array(groups[0], group_names[0])
        b, _ = to_finite_float_array(groups[1], group_names[1])
        res = stats.mannwhitneyu(a, b, alternative="two-sided")
        return {
            "testType": "mann_whitney",
            "statisticName": "U",
            "statistic": safe_json_float(res.statistic),
            "pValue": safe_json_float(res.pvalue),
            "significant": bool(res.pvalue < alpha),
            "alpha": alpha,
            "assumptions": "Nonparametric rank-sum test; does not assume normality.",
        }

    if test_type == "wilcoxon":
        if len(groups) < 2:
            raise ValidationError("Wilcoxon signed-rank test requires two paired columns.")
        a, b, _, _ = align_xy_pairs(groups[0], groups[1], min_points=2)
        if np.all(a == b):
            raise ValidationError("All paired differences are identically zero; Wilcoxon signed-rank test is undefined.")
        res = stats.wilcoxon(a, b)
        return {
            "testType": "wilcoxon",
            "statisticName": "W",
            "statistic": safe_json_float(res.statistic),
            "pValue": safe_json_float(res.pvalue),
            "significant": bool(res.pvalue < alpha),
            "alpha": alpha,
            "assumptions": "Nonparametric paired test; assumes symmetric distribution of paired differences.",
        }

    if test_type == "correlation":
        if len(groups) < 2:
            raise ValidationError("Correlation requires two aligned variables X and Y.")
        x, y, _, dropped = align_xy_pairs(groups[0], groups[1], min_points=3)
        pr = stats.pearsonr(x, y)
        sr = stats.spearmanr(x, y)
        lin = stats.linregress(x, y)
        return {
            "testType": "correlation",
            "n": int(x.size),
            "pointsDropped": dropped,
            "pearsonR": safe_json_float(pr.statistic),
            "pearsonPValue": safe_json_float(pr.pvalue),
            "spearmanRho": safe_json_float(sr.statistic),
            "spearmanPValue": safe_json_float(sr.pvalue),
            "regressionSlope": safe_json_float(lin.slope),
            "regressionIntercept": safe_json_float(lin.intercept),
            "rSquared": safe_json_float(lin.rvalue ** 2),
            "slopeStdError": safe_json_float(lin.stderr),
        }

    if test_type in {"normality", "distribution"}:
        if not groups:
            raise ValidationError("Distribution analysis requires a numeric column.")
        arr, dropped = to_finite_float_array(groups[0], group_names[0])
        if arr.size < 3:
            raise ValidationError("Normality & distribution analysis requires at least 3 values.")
        if np.ptp(arr) == 0:
            raise ValidationError("Constant column has zero variance; normality and Q-Q distribution analysis requires non-constant data.")
        shapiro_stat, shapiro_p = stats.shapiro(arr[:5000])
        (osm, osr), (qq_slope, qq_intercept, qq_r) = stats.probplot(arr, dist="norm")
        bins = int(payload.get("bins") or min(max(int(math.sqrt(arr.size)), 8), 40))
        hist_counts, bin_edges = np.histogram(arr, bins=bins)
        mu, sigma = float(np.mean(arr)), float(np.std(arr, ddof=1))
        x_pdf = np.linspace(float(bin_edges[0]), float(bin_edges[-1]), 150)
        y_pdf = stats.norm.pdf(x_pdf, loc=mu, scale=max(sigma, 1e-12)) * arr.size * (bin_edges[1] - bin_edges[0])
        return {
            "testType": "distribution",
            "summary": descriptive_stats(arr.tolist(), group_names[0]),
            "shapiroStat": safe_json_float(shapiro_stat),
            "shapiroPValue": safe_json_float(shapiro_p),
            "normalAtAlpha": bool(shapiro_p >= alpha),
            "alpha": alpha,
            "histogram": {
                "counts": [int(c) for c in hist_counts],
                "edges": safe_json_list(bin_edges),
                "normalCurveX": safe_json_list(x_pdf),
                "normalCurveY": safe_json_list(y_pdf),
            },
            "qqPlot": {
                "theoreticalQuantiles": safe_json_list(osm),
                "orderedValues": safe_json_list(osr),
                "slope": safe_json_float(qq_slope),
                "intercept": safe_json_float(qq_intercept),
                "r": safe_json_float(qq_r),
            },
            "warnings": [f"Dropped {dropped} missing values."] if dropped else [],
        }

    if test_type == "kruskal":
        if len(groups) < 2:
            raise ValidationError("Kruskal-Wallis H-test requires at least 2 groups.")
        cleaned = [to_finite_float_array(g, group_names[i] if i < len(group_names) else f"G{i+1}")[0] for i, g in enumerate(groups)]
        if any(a.size < 2 for a in cleaned):
            raise ValidationError("Each group must have at least 2 numeric values for Kruskal-Wallis.")
        h_stat, p_val = stats.kruskal(*cleaned)
        return {
            "testType": "kruskal",
            "hStatistic": safe_json_float(h_stat),
            "pValue": safe_json_float(p_val),
            "significant": bool(p_val < alpha),
            "alpha": alpha,
            "groups": [descriptive_stats(a.tolist(), group_names[i] if i < len(group_names) else f"G{i+1}") for i, a in enumerate(cleaned)],
            "assumptions": "Non-parametric rank ANOVA for 2+ independent samples; does not assume normality.",
        }

    if test_type == "kendall":
        if len(groups) < 2:
            raise ValidationError("Kendall's Tau requires two aligned columns X and Y.")
        x, y, _, dropped = align_xy_pairs(groups[0], groups[1], min_points=3)
        res = stats.kendalltau(x, y)
        return {
            "testType": "kendall",
            "n": int(x.size),
            "pointsDropped": dropped,
            "tau": safe_json_float(res.statistic),
            "pValue": safe_json_float(res.pvalue),
            "significant": bool(res.pvalue < alpha),
            "alpha": alpha,
            "assumptions": "Rank concordance measure insensitive to outliers and monotone transformations.",
        }

    if test_type == "permutation":
        if len(groups) < 2:
            raise ValidationError("Permutation test requires 2 sample groups.")
        a, _ = to_finite_float_array(groups[0], group_names[0])
        b, _ = to_finite_float_array(groups[1], group_names[1])
        if a.size < 2 or b.size < 2:
            raise ValidationError("Permutation test requires at least 2 values per group.")
        n_perm = max(200, min(int(payload.get("nPermutations") or 2000), 10000))
        rng = np.random.default_rng(42)
        obs_diff = float(np.mean(a) - np.mean(b))
        pooled = np.concatenate([a, b])
        count_extreme = 0
        for _ in range(n_perm):
            perm = rng.permutation(pooled)
            diff = float(np.mean(perm[: a.size]) - np.mean(perm[a.size :]))
            if abs(diff) >= abs(obs_diff) - 1e-12:
                count_extreme += 1
        p_val = (count_extreme + 1) / (n_perm + 1)
        return {
            "testType": "permutation",
            "observedMeanDiff": safe_json_float(obs_diff),
            "nPermutations": n_perm,
            "pValue": safe_json_float(p_val),
            "significant": bool(p_val < alpha),
            "alpha": alpha,
            "assumptions": "Exact-style Monte Carlo label randomization under exchangeability H0.",
        }

    if test_type == "two_way_anova":
        factor_a = payload.get("factorA") or []
        factor_b = payload.get("factorB") or []
        vals_raw = payload.get("values") or (groups[0] if groups else [])
        if not factor_a or not factor_b or len(factor_a) != len(vals_raw) or len(factor_b) != len(vals_raw):
            raise ValidationError("Two-way ANOVA requires matching length factorA, factorB, and values arrays.")
        triples: list[tuple[str, str, float]] = []
        for fa, fb, v in zip(factor_a, factor_b, vals_raw):
            if v is not None and str(fa).strip() and str(fb).strip():
                try:
                    fv = float(v)
                    if np.isfinite(fv):
                        triples.append((str(fa).strip(), str(fb).strip(), fv))
                except (TypeError, ValueError):
                    pass
        if len(triples) < 4:
            raise ValidationError("Two-way ANOVA requires at least 4 valid cell observations.")
        levels_a = sorted({t[0] for t in triples})
        levels_b = sorted({t[1] for t in triples})
        a_cnt, b_cnt = len(levels_a), len(levels_b)
        if a_cnt < 2 or b_cnt < 2:
            raise ValidationError("Each factor A and B must contain at least 2 distinct levels.")
        grand_mean = float(np.mean([t[2] for t in triples]))
        cells: dict[tuple[str, str], list[float]] = {(la, lb): [] for la in levels_a for lb in levels_b}
        for la, lb, v in triples:
            cells[(la, lb)].append(v)
        ss_a = sum(len([t for t in triples if t[0] == la]) * (np.mean([t[2] for t in triples if t[0] == la]) - grand_mean) ** 2 for la in levels_a)
        ss_b = sum(len([t for t in triples if t[1] == lb]) * (np.mean([t[2] for t in triples if t[1] == lb]) - grand_mean) ** 2 for lb in levels_b)
        ss_cells = sum(len(vs) * (np.mean(vs) - grand_mean) ** 2 for vs in cells.values() if vs)
        ss_ab = max(0.0, float(ss_cells - ss_a - ss_b))
        ss_within = sum(sum((v - np.mean(vs)) ** 2 for v in vs) for vs in cells.values() if len(vs) > 1)
        df_a = a_cnt - 1
        df_b = b_cnt - 1
        df_ab = df_a * df_b
        df_within = len(triples) - (a_cnt * b_cnt)
        if df_within <= 0:
            raise ValidationError("Two-way ANOVA requires replication (observations > rows * cols) for residual error DOF.")
        ms_err = ss_within / df_within
        f_a = (ss_a / df_a) / max(ms_err, 1e-15)
        f_b = (ss_b / df_b) / max(ms_err, 1e-15)
        f_ab = (ss_ab / max(df_ab, 1)) / max(ms_err, 1e-15)
        return {
            "testType": "two_way_anova",
            "factorALevels": levels_a,
            "factorBLevels": levels_b,
            "fFactorA": safe_json_float(f_a),
            "pFactorA": safe_json_float(float(1.0 - stats.f.cdf(f_a, df_a, df_within))),
            "fFactorB": safe_json_float(f_b),
            "pFactorB": safe_json_float(float(1.0 - stats.f.cdf(f_b, df_b, df_within))),
            "fInteraction": safe_json_float(f_ab),
            "pInteraction": safe_json_float(float(1.0 - stats.f.cdf(f_ab, df_ab, df_within))),
            "msError": safe_json_float(ms_err),
            "dfError": df_within,
        }

    if test_type == "dist_fit":
        if not groups:
            raise ValidationError("Distribution fitting requires a numeric column.")
        arr, dropped = to_finite_float_array(groups[0], group_names[0])
        if arr.size < 5 or np.ptp(arr) == 0:
            raise ValidationError("Distribution fitting requires at least 5 non-constant observations.")
        candidates = [("norm", stats.norm)]
        if np.all(arr > 0):
            candidates.extend([("expon", stats.expon), ("lognorm", stats.lognorm), ("weibull_min", stats.weibull_min)])
        fits_out = []
        for dist_name, dist_obj in candidates:
            params = dist_obj.fit(arr)
            ks_stat, ks_p = stats.kstest(arr, dist_obj.cdf, args=params)
            fits_out.append(
                {
                    "distribution": dist_name,
                    "ksStatistic": safe_json_float(ks_stat),
                    "ksPValue": safe_json_float(ks_p),
                    "params": [safe_json_float(p) for p in params],
                }
            )
        fits_out.sort(key=lambda d: d["ksStatistic"] if d["ksStatistic"] is not None else 1.0)
        return {"testType": "dist_fit", "n": int(arr.size), "bestFit": fits_out[0]["distribution"], "candidates": fits_out}

    raise ValidationError(f"Unsupported statistical test '{test_type}'.")
