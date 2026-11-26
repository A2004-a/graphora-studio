"""2D matrix calculations, contour extraction, and XYZ conversion."""

from __future__ import annotations

from typing import Any

import contourpy
import numpy as np
from scipy import ndimage
import sympy as sp
from sympy.parsing.sympy_parser import convert_xor, parse_expr, standard_transformations

from .validation import ValidationError, safe_json_float, safe_json_list


def _to_matrix(data: list[list[Any]]) -> np.ndarray:
    if not data or not data[0]:
        raise ValidationError("Matrix cannot be empty.")
    rows = len(data)
    cols = len(data[0])
    arr = np.zeros((rows, cols), dtype=np.float64)
    for r in range(rows):
        if len(data[r]) != cols:
            raise ValidationError("All matrix rows must have equal column counts.")
        for c in range(cols):
            val = data[r][c]
            arr[r, c] = float(val) if val is not None else np.nan
    return arr


def process_matrix(payload: dict[str, Any]) -> dict[str, Any]:
    """Perform matrix math, smoothing, resizing, contour extraction, or XYZ extraction."""
    op = (payload.get("operation") or "summary").lower()
    mat = _to_matrix(payload.get("data") or [])
    x_min = float(payload.get("xMin", 0.0))
    x_max = float(payload.get("xMax", float(mat.shape[1] - 1)))
    y_min = float(payload.get("yMin", 0.0))
    y_max = float(payload.get("yMax", float(mat.shape[0] - 1)))

    if op == "summary":
        finite = mat[np.isfinite(mat)]
        if finite.size == 0:
            raise ValidationError("Matrix contains no finite numeric entries.")
        return {
            "rows": int(mat.shape[0]),
            "cols": int(mat.shape[1]),
            "finiteCount": finite.size,
            "min": safe_json_float(np.min(finite)),
            "max": safe_json_float(np.max(finite)),
            "mean": safe_json_float(np.mean(finite)),
            "std": safe_json_float(np.std(finite, ddof=1)) if finite.size > 1 else 0.0,
            "sum": safe_json_float(np.sum(finite)),
        }

    if op == "transpose":
        out = mat.T
        return {
            "data": [safe_json_list(row) for row in out],
            "xMin": y_min,
            "xMax": y_max,
            "yMin": x_min,
            "yMax": x_max,
        }

    if op == "normalize":
        finite = mat[np.isfinite(mat)]
        if finite.size == 0:
            raise ValidationError("Matrix has no finite values.")
        vmin, vmax = float(np.min(finite)), float(np.max(finite))
        if vmax == vmin:
            raise ValidationError("Cannot normalize a constant matrix.")
        out = (mat - vmin) / (vmax - vmin)
        return {"data": [safe_json_list(row) for row in out]}

    if op == "smooth":
        if not np.any(np.isfinite(mat)):
            raise ValidationError("Matrix contains no finite numeric entries.")
        sigma = max(0.2, float(payload.get("sigma") or 1.0))
        filled = np.where(np.isfinite(mat), mat, float(np.nanmean(mat)))
        out = ndimage.gaussian_filter(filled, sigma=sigma)
        return {"data": [safe_json_list(row) for row in out]}

    if op == "gradient_magnitude":
        if not np.any(np.isfinite(mat)):
            raise ValidationError("Matrix contains no finite numeric entries.")
        filled = np.where(np.isfinite(mat), mat, float(np.nanmean(mat)))
        dx = (x_max - x_min) / max(mat.shape[1] - 1, 1)
        dy = (y_max - y_min) / max(mat.shape[0] - 1, 1)
        gy, gx = np.gradient(filled, dy or 1.0, dx or 1.0)
        out = np.hypot(gx, gy)
        return {"data": [safe_json_list(row) for row in out]}

    if op == "resize":
        if not np.any(np.isfinite(mat)):
            raise ValidationError("Matrix contains no finite numeric entries.")
        new_rows = max(2, min(int(payload.get("rows") or mat.shape[0]), 512))
        new_cols = max(2, min(int(payload.get("cols") or mat.shape[1]), 512))
        zoom_y = new_rows / mat.shape[0]
        zoom_x = new_cols / mat.shape[1]
        filled = np.where(np.isfinite(mat), mat, float(np.nanmean(mat)))
        out = np.asarray(ndimage.zoom(filled, (zoom_y, zoom_x), order=1), dtype=np.float64)
        return {"data": [safe_json_list(row) for row in out]}

    if op == "transform":
        expr_txt = (payload.get("expression") or "").strip()
        if not expr_txt or "__" in expr_txt or "import" in expr_txt:
            raise ValidationError("Invalid matrix transform expression.")
        z_sym, x_sym, y_sym = sp.symbols("z x y", real=True)
        local = {
            "z": z_sym,
            "x": x_sym,
            "y": y_sym,
            "sin": sp.sin,
            "cos": sp.cos,
            "tan": sp.tan,
            "exp": sp.exp,
            "sqrt": sp.sqrt,
            "log": sp.log,
            "ln": sp.log,
            "abs": sp.Abs,
            "pi": sp.pi,
            "E": sp.E,
        }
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
        fn = sp.lambdify((z_sym, x_sym, y_sym), expr, modules=["numpy"])
        xs = np.linspace(x_min, x_max, mat.shape[1])
        ys = np.linspace(y_min, y_max, mat.shape[0])
        xg, yg = np.meshgrid(xs, ys)
        out = np.asarray(fn(mat, xg, yg), dtype=np.float64)
        out = np.broadcast_to(out, mat.shape)
        return {"data": [safe_json_list(row) for row in out]}

    if op == "contours":
        if not np.any(np.isfinite(mat)):
            raise ValidationError("Matrix contains no finite numeric entries.")
        levels_count = max(2, min(int(payload.get("levels") or 8), 30))
        filled = np.where(np.isfinite(mat), mat, float(np.nanmean(mat)))
        zmin, zmax = float(np.min(filled)), float(np.max(filled))
        if zmax == zmin:
            return {"levels": [], "lines": []}
        levels = np.linspace(zmin, zmax, levels_count + 2)[1:-1]
        xs = np.linspace(x_min, x_max, mat.shape[1])
        ys = np.linspace(y_min, y_max, mat.shape[0])
        cg = contourpy.contour_generator(x=xs, y=ys, z=filled)
        lines_out = []
        for lvl in levels:
            segs: Any = cg.lines(float(lvl))
            for seg in segs:
                seg_arr = np.asarray(seg, dtype=np.float64)
                if len(seg_arr) >= 2:
                    lines_out.append(
                        {
                            "level": safe_json_float(lvl),
                            "x": safe_json_list(seg_arr[:, 0]),
                            "y": safe_json_list(seg_arr[:, 1]),
                        }
                    )
        return {"levels": safe_json_list(levels), "lines": lines_out}

    if op == "to_xyz":
        xs = np.linspace(x_min, x_max, mat.shape[1])
        ys = np.linspace(y_min, y_max, mat.shape[0])
        x_col, y_col, z_col = [], [], []
        for r in range(mat.shape[0]):
            for c in range(mat.shape[1]):
                val = mat[r, c]
                if np.isfinite(val):
                    x_col.append(float(xs[c]))
                    y_col.append(float(ys[r]))
                    z_col.append(float(val))
        return {"x": x_col, "y": y_col, "z": z_col}

    if op == "linalg":
        if np.any(~np.isfinite(mat)):
            raise ValidationError("Linear algebra operations require all finite matrix entries.")
        sub_op = (payload.get("subOp") or "eigen").lower()
        rows, cols = mat.shape
        rank = int(np.linalg.matrix_rank(mat))
        frob = float(np.linalg.norm(mat, ord="fro"))
        if sub_op in {"determinant", "inverse", "eigen"} and rows != cols:
            raise ValidationError(f"'{sub_op}' requires a square matrix (got {rows}x{cols}).")

        if sub_op == "determinant":
            det_val = float(np.linalg.det(mat))
            trace_val = float(np.trace(mat))
            return {
                "operation": "linalg",
                "subOp": sub_op,
                "determinant": safe_json_float(det_val),
                "trace": safe_json_float(trace_val),
                "rank": rank,
                "frobeniusNorm": safe_json_float(frob),
            }

        if sub_op == "inverse":
            det_val = float(np.linalg.det(mat))
            used_pinv = abs(det_val) < 1e-10
            inv_m = np.linalg.pinv(mat) if used_pinv else np.linalg.inv(mat)
            return {
                "operation": "linalg",
                "subOp": sub_op,
                "determinant": safe_json_float(det_val),
                "usedPseudoinverse": used_pinv,
                "rank": rank,
                "data": [[safe_json_float(v) for v in row] for row in inv_m],
            }

        if sub_op == "eigen":
            vals, vecs = np.linalg.eig(mat)
            evals_str = [f"{float(v.real):.5g}" if abs(v.imag) < 1e-10 else f"{float(v.real):.4g}{float(v.imag):+.4g}j" for v in vals]
            return {
                "operation": "linalg",
                "subOp": sub_op,
                "eigenvaluesReal": [safe_json_float(float(v.real)) for v in vals],
                "eigenvaluesFormatted": evals_str,
                "eigenvectorsReal": [[safe_json_float(float(v.real)) for v in row] for row in vecs],
                "rank": rank,
            }

        if sub_op == "svd":
            u_m, s_vals, _vt_m = np.linalg.svd(mat, full_matrices=False)
            cond = float(s_vals[0] / s_vals[-1]) if s_vals.size and s_vals[-1] > 1e-12 else None
            return {
                "operation": "linalg",
                "subOp": sub_op,
                "singularValues": safe_json_list(s_vals),
                "rank": rank,
                "conditionNumber": safe_json_float(cond),
                "data": [[safe_json_float(v) for v in row] for row in u_m],
            }

        if sub_op == "solve":
            b_raw = payload.get("bVector") or []
            b_vec = np.asarray([float(v) for v in b_raw], dtype=np.float64)
            if b_vec.shape[0] != rows:
                raise ValidationError(f"Right-hand vector b length ({b_vec.shape[0]}) must match matrix rows ({rows}).")
            if rows == cols and abs(float(np.linalg.det(mat))) >= 1e-10:
                x_sol = np.linalg.solve(mat, b_vec)
            else:
                x_sol, _, _, _ = np.linalg.lstsq(mat, b_vec, rcond=None)
            residual_norm = float(np.linalg.norm(mat @ x_sol - b_vec))
            return {
                "operation": "linalg",
                "subOp": sub_op,
                "solution": safe_json_list(x_sol),
                "residualNorm": safe_json_float(residual_norm),
                "rank": rank,
            }

        raise ValidationError(f"Unsupported linear algebra subOp '{sub_op}'.")

    if op == "binary":
        mat_b = _to_matrix(payload.get("matrixB") or [])
        bop = (payload.get("binaryOp") or "add").lower()
        if bop in {"add", "sub"}:
            if mat.shape != mat_b.shape:
                raise ValidationError(f"Matrix dimensions must match for {bop} ({mat.shape} vs {mat_b.shape}).")
            out = mat + mat_b if bop == "add" else mat - mat_b
        elif bop == "matmul":
            if mat.shape[1] != mat_b.shape[0]:
                raise ValidationError(f"Inner dimensions must match for A@B ({mat.shape} vs {mat_b.shape}).")
            out = mat @ mat_b
        else:
            raise ValidationError(f"Unsupported matrix binaryOp '{bop}'.")
        return {
            "operation": "binary",
            "binaryOp": bop,
            "rows": int(out.shape[0]),
            "cols": int(out.shape[1]),
            "data": [[safe_json_float(v) for v in row] for row in out],
        }

    raise ValidationError(f"Unsupported matrix operation '{op}'.")
