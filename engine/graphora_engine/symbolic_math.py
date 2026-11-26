"""Safe scientific calculator and symbolic mathematics engine powered by SymPy."""

from __future__ import annotations

from typing import Any

import sympy as sp
from sympy.parsing.sympy_parser import (
    convert_xor,
    implicit_multiplication_application,
    parse_expr,
    standard_transformations,
)

from .validation import ValidationError, safe_json_float

_CONSTANTS_AND_FUNCS: dict[str, Any] = {
    "pi": sp.pi,
    "E": sp.E,
    "e": sp.E,
    "I": sp.I,
    "sin": sp.sin,
    "cos": sp.cos,
    "tan": sp.tan,
    "asin": sp.asin,
    "acos": sp.acos,
    "atan": sp.atan,
    "atan2": sp.atan2,
    "sinh": sp.sinh,
    "cosh": sp.cosh,
    "tanh": sp.tanh,
    "exp": sp.exp,
    "log": sp.log,
    "ln": sp.log,
    "sqrt": sp.sqrt,
    "abs": sp.Abs,
    "Abs": sp.Abs,
    "erf": sp.erf,
    "factorial": sp.factorial,
    # Physical constants (CODATA 2018 exact)
    "c_light": sp.Float("299792458"),
    "h_planck": sp.Float("6.62607015e-34"),
    "k_boltzmann": sp.Float("1.380649e-23"),
    "e_charge": sp.Float("1.602176634e-19"),
    "N_A": sp.Float("6.02214076e23"),
}


_SAFE_SYMPY_GLOBALS: dict[str, Any] = {
    "__builtins__": {},
    "Integer": sp.Integer,
    "Float": sp.Float,
    "Rational": sp.Rational,
    "Symbol": sp.Symbol,
    "Function": sp.Function,
}


def _safe_parse(expr_txt: str, extra_syms: list[str] | None = None) -> sp.Expr:
    if not expr_txt or not expr_txt.strip():
        raise ValidationError("Mathematical expression cannot be empty.")
    if "__" in expr_txt or "import" in expr_txt or ";" in expr_txt:
        raise ValidationError("Disallowed tokens in expression.")
    local = dict(_CONSTANTS_AND_FUNCS)
    for name in extra_syms or ["x", "y", "z", "t"]:
        # Explicit caller variables (e.g. electrical current 'I' or energy 'e') take precedence over constants
        local[name] = sp.Symbol(name, real=True)
    transformations = standard_transformations + (implicit_multiplication_application, convert_xor)
    try:
        return parse_expr(
            expr_txt.strip(),
            local_dict=local,
            global_dict=_SAFE_SYMPY_GLOBALS,
            transformations=transformations,
        )
    except Exception as exc:
        raise ValidationError(f"Invalid expression syntax: {exc}") from exc


def run_symbolic_math(payload: dict[str, Any]) -> dict[str, Any]:
    """Evaluate, simplify, differentiate, integrate, solve, or substitute mathematical expressions."""
    op = (payload.get("operation") or "evaluate").lower()
    expr_txt = str(payload.get("expression") or "")
    var_name = str(payload.get("variable") or "x").strip() or "x"
    substitutions: dict[str, float] = payload.get("substitutions") or {}

    sym_names = sorted({var_name, *substitutions.keys(), "x", "y", "z", "t"})
    var_sym = sp.Symbol(var_name, real=True)

    if op == "solve" and "=" in expr_txt:
        lhs_s, rhs_s = expr_txt.split("=", 1)
        expr = _safe_parse(lhs_s, sym_names) - _safe_parse(rhs_s, sym_names)
    else:
        expr = _safe_parse(expr_txt, sym_names)

    if substitutions:
        subs_map = {sp.Symbol(k, real=True): float(v) for k, v in substitutions.items()}
    else:
        subs_map = {}

    numeric_value: float | None = None
    result_expr: Any = expr

    if op == "evaluate":
        evaled = expr.subs(subs_map).evalf(15)
        result_expr = evaled
        try:
            numeric_value = safe_json_float(complex(evaled).real if abs(complex(evaled).imag) < 1e-12 else float("nan"))
        except Exception:
            numeric_value = None
    elif op == "simplify":
        result_expr = sp.simplify(expr)
    elif op == "expand":
        result_expr = sp.expand(expr)
    elif op == "factor":
        result_expr = sp.factor(expr)
    elif op == "diff":
        order = max(1, min(int(payload.get("order") or 1), 6))
        result_expr = sp.diff(expr, var_sym, order)
    elif op == "integrate":
        lower = payload.get("lowerLimit")
        upper = payload.get("upperLimit")
        if lower is not None and upper is not None and str(lower) != "" and str(upper) != "":
            result_expr = sp.integrate(expr, (var_sym, float(lower), float(upper)))
            try:
                numeric_value = safe_json_float(float(result_expr.evalf()))
            except Exception:
                numeric_value = None
        else:
            result_expr = sp.integrate(expr, var_sym)
    elif op == "solve":
        sols = sp.solve(expr, var_sym)
        return {
            "operation": op,
            "input": str(expr_txt),
            "result": ", ".join(str(s) for s in sols) if sols else "No symbolic solution found",
            "solutions": [str(s) for s in sols],
            "latex": ", ".join(sp.latex(s) for s in sols),
            "numericValue": safe_json_float(float(sols[0].evalf())) if sols and sols[0].is_real else None,
        }
    elif op == "substitute":
        result_expr = expr.subs(subs_map)
        try:
            if not result_expr.free_symbols:
                numeric_value = safe_json_float(float(result_expr.evalf()))
        except Exception:
            pass
    elif op == "limit":
        pt_raw = str(payload.get("point") if payload.get("point") is not None else "0").strip()
        if pt_raw.lower() in {"oo", "inf", "+inf"}:
            pt = sp.oo
        elif pt_raw.lower() in {"-oo", "-inf"}:
            pt = -sp.oo
        else:
            pt = _safe_parse(pt_raw, sym_names)
        direction = str(payload.get("direction") or "+-")
        result_expr = sp.limit(expr, var_sym, pt, dir=direction if direction in {"+", "-", "+-"} else "+-")
        try:
            if not result_expr.free_symbols:
                numeric_value = safe_json_float(float(result_expr.evalf()))
        except Exception:
            pass
    elif op == "series":
        x0 = float(payload.get("point") if payload.get("point") is not None else 0.0)
        order = max(2, min(int(payload.get("order") or 6), 12))
        result_expr = sp.series(expr, var_sym, x0, n=order).removeO()
    else:
        raise ValidationError(f"Unsupported symbolic operation '{op}'.")

    return {
        "operation": op,
        "input": str(expr_txt),
        "result": str(result_expr),
        "latex": sp.latex(result_expr),
        "numericValue": numeric_value,
    }
