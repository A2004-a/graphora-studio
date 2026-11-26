"""Multi-column exploratory data audit, outlier inspection, correlation matrix, and plot suggestions."""

from __future__ import annotations

from typing import Any

import numpy as np
from scipy import stats

from .validation import ValidationError, safe_json_float


def explore_worksheet(payload: dict[str, Any]) -> dict[str, Any]:
    """Inspect worksheet columns for missingness, outliers (IQR & Z-score), correlations, and graph recommendations."""
    columns = payload.get("columns") or []
    if not columns:
        raise ValidationError("Worksheet has no columns to explore.")

    col_audits: list[dict[str, Any]] = []
    numeric_vecs: list[tuple[str, str, np.ndarray]] = []

    for col in columns:
        name = str(col.get("name") or "Column")
        role = str(col.get("role") or "Y")
        vals = col.get("values") or []
        raw_nums = []
        missing = 0
        for v in vals:
            if v is None or v == "":
                missing += 1
                raw_nums.append(np.nan)
            elif isinstance(v, (int, float)) and not isinstance(v, bool):
                if np.isfinite(v):
                    raw_nums.append(float(v))
                else:
                    missing += 1
                    raw_nums.append(np.nan)
            else:
                try:
                    f = float(v)
                    if np.isfinite(f):
                        raw_nums.append(f)
                    else:
                        missing += 1
                        raw_nums.append(np.nan)
                except (TypeError, ValueError):
                    raw_nums.append(np.nan)

        arr = np.asarray(raw_nums, dtype=np.float64)
        finite = arr[np.isfinite(arr)]
        iqr_outliers = 0
        z_outliers = 0
        mean_v = std_v = skew_v = None
        if finite.size >= 4:
            q1, q3 = np.percentile(finite, [25, 75])
            iqr = q3 - q1
            iqr_outliers = int(np.count_nonzero((finite < q1 - 1.5 * iqr) | (finite > q3 + 1.5 * iqr)))
            std_val = float(np.std(finite, ddof=1))
            mean_val = float(np.mean(finite))
            mean_v = safe_json_float(mean_val)
            std_v = safe_json_float(std_val)
            if std_val > 0:
                z_outliers = int(np.count_nonzero(np.abs((finite - mean_val) / std_val) > 3.0))
                skew_v = safe_json_float(stats.skew(finite, bias=False))

        col_audits.append(
            {
                "id": col.get("id"),
                "name": name,
                "role": role,
                "totalRows": len(vals),
                "numericCount": int(finite.size),
                "missingCount": missing,
                "iqrOutliers": iqr_outliers,
                "z3Outliers": z_outliers,
                "mean": mean_v,
                "stdDev": std_v,
                "skewness": skew_v,
            }
        )
        if finite.size >= 3 and role not in {"Ignore", "Mask"}:
            numeric_vecs.append((name, role, arr))

    # Pairwise Pearson correlation matrix over overlapping finite rows
    corr_names = [n for n, _, _ in numeric_vecs]
    m = len(numeric_vecs)
    corr_matrix: list[list[float | None]] = [[None] * m for _ in range(m)]
    strongest_pairs: list[dict[str, Any]] = []
    for i in range(m):
        corr_matrix[i][i] = 1.0
        for j in range(i + 1, m):
            a = numeric_vecs[i][2]
            b = numeric_vecs[j][2]
            n_min = min(a.size, b.size)
            mask = np.isfinite(a[:n_min]) & np.isfinite(b[:n_min])
            if np.count_nonzero(mask) >= 3:
                va = a[:n_min][mask]
                vb = b[:n_min][mask]
                if np.std(va) > 0 and np.std(vb) > 0:
                    r, pval = stats.pearsonr(va, vb)
                    r_clean = safe_json_float(r)
                    corr_matrix[i][j] = r_clean
                    corr_matrix[j][i] = r_clean
                    strongest_pairs.append(
                        {"colA": corr_names[i], "colB": corr_names[j], "pearsonR": r_clean, "pValue": safe_json_float(pval)}
                    )

    strongest_pairs.sort(key=lambda x: abs(x["pearsonR"] or 0.0), reverse=True)

    # Data-driven contextual graph suggestions (strictly derived from actual roles/counts)
    suggestions: list[dict[str, str]] = []
    roles = {c["role"] for c in col_audits}
    num_cols = [c for c in col_audits if c["numericCount"] >= 3]
    if "X" in roles and "Y Error" in roles:
        suggestions.append({"chartType": "error_bar", "reason": "Detected X, Y, and Y Error uncertainty column."})
    if "Time" in roles and len(num_cols) >= 2:
        suggestions.append({"chartType": "line", "reason": "Time column paired with numeric signal; ideal for waveform/FFT."})
    if len(num_cols) >= 2 and strongest_pairs and abs(strongest_pairs[0]["pearsonR"] or 0) > 0.7:
        suggestions.append(
            {
                "chartType": "scatter",
                "reason": f"Strong linear correlation (r={strongest_pairs[0]['pearsonR']:.3f}) between {strongest_pairs[0]['colA']} and {strongest_pairs[0]['colB']}.",
            }
        )
    if any(c["numericCount"] >= 15 for c in num_cols):
        suggestions.append({"chartType": "histogram", "reason": "Sample size >= 15 supports distribution & normality inspection."})
    if len([c for c in num_cols if c["role"] == "Y"]) >= 2:
        suggestions.append({"chartType": "box", "reason": "Multiple numeric Y columns available for group distribution comparison."})
    if not suggestions and len(num_cols) >= 2:
        suggestions.append(
            {
                "chartType": "line_symbol",
                "reason": f"Found {len(num_cols)} numeric columns ({num_cols[0]['name']} vs {num_cols[1]['name']}) ready for XY plotting.",
            }
        )

    return {
        "columnAudits": col_audits,
        "correlationNames": corr_names,
        "correlationMatrix": corr_matrix,
        "strongestPairs": strongest_pairs[:10],
        "suggestions": suggestions,
    }
