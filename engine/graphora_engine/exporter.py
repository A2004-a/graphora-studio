"""Publication-quality graph/figure export (SVG, PDF, PNG, JPEG, TIFF) and tabular export."""

from __future__ import annotations

import base64
import csv
import io
import json
import math
from pathlib import Path
from typing import Any, cast

import matplotlib
matplotlib.use("Agg")
from matplotlib import patches, pyplot as plt
from matplotlib import ticker
from mpl_toolkits.mplot3d import Axes3D  # noqa: F401
import numpy as np
from scipy import signal as sp_signal, stats as sp_stats
import xlsxwriter

from .validation import ValidationError, _coerce_float


_MARKER_MAP = {
    "circle": "o",
    "square": "s",
    "triangle": "^",
    "diamond": "D",
    "cross": "x",
    "plus": "+",
    "star": "*",
    "hexagon": "h",
    "none": "",
}

_LINE_STYLE_MAP = {
    "solid": "-",
    "dashed": "--",
    "dotted": ":",
    "dashdot": "-.",
    "none": "None",
}


_COLORMAP_MAP = {
    "viridis": "viridis",
    "plasma": "plasma",
    "inferno": "inferno",
    "coolwarm": "coolwarm",
    "grayscale": "gray",
}

_TEX_GLYPHS = {
    "\\alpha": "α",
    "\\beta": "β",
    "\\gamma": "γ",
    "\\delta": "δ",
    "\\epsilon": "ε",
    "\\theta": "θ",
    "\\lambda": "λ",
    "\\mu": "µ",
    "\\sigma": "σ",
    "\\omega": "ω",
    "\\Delta": "Δ",
    "\\Sigma": "Σ",
    "\\Omega": "Ω",
    "\\pm": "±",
    "\\deg": "°",
    "\\circ": "°",
    "\\rightarrow": "→",
    "\\leq": "≤",
    "\\geq": "≥",
    "\\approx": "≈",
    "\\infty": "∞",
}


def _sci_text(text: Any) -> str:
    """Convert scientific TeX macro shortcuts cleanly into export-safe strings."""
    s = str(text or "")
    for macro, glyph in _TEX_GLYPHS.items():
        s = s.replace(macro, glyph)
    return s


def _mpl_color(val: Any, fallback: str = "#0f172a") -> Any:
    """Convert CSS hex, rgb(), or rgba() strings into Matplotlib-compatible colors."""
    if not val:
        return fallback
    s = str(val).strip()
    if s == "none":
        return "none"
    low = s.lower()
    if low.startswith("rgba(") and s.endswith(")"):
        parts = [p.strip() for p in s[5:-1].split(",")]
        if len(parts) == 4:
            try:
                r, g, b = float(parts[0]) / 255.0, float(parts[1]) / 255.0, float(parts[2]) / 255.0
                a = max(0.0, min(1.0, float(parts[3])))
                return (max(0.0, min(1.0, r)), max(0.0, min(1.0, g)), max(0.0, min(1.0, b)), a)
            except ValueError:
                return fallback
    if low.startswith("rgb(") and s.endswith(")"):
        parts = [p.strip() for p in s[4:-1].split(",")]
        if len(parts) == 3:
            try:
                r, g, b = float(parts[0]) / 255.0, float(parts[1]) / 255.0, float(parts[2]) / 255.0
                return (max(0.0, min(1.0, r)), max(0.0, min(1.0, g)), max(0.0, min(1.0, b)))
            except ValueError:
                return fallback
    return s


def get_subplot_projection(graph: dict[str, Any]) -> str | None:
    ct = (graph.get("chartType") or "line").lower()
    if ct in {"surface3d", "scatter3d", "line3d"}:
        return "3d"
    if ct in {"polar", "radar", "rose"}:
        return "polar"
    return None


def _draw_graph_into_ax(
    fig: plt.Figure,
    ax: plt.Axes,
    graph: dict[str, Any],
    font_scale: float = 1.0,
) -> None:
    style = graph.get("style") or {}
    x_axis = graph.get("xAxis") or {}
    y_axis = graph.get("yAxis") or {}
    y_axis_right = graph.get("yAxisRight")
    chart_global = (graph.get("chartType") or "line").lower()
    base_fs = float(style.get("fontSize") or 11.0) * font_scale
    plot_bg = style.get("plotBackground") or "#ffffff"
    ax.set_facecolor(plot_bg)

    matrix = graph.get("matrix")
    if matrix and chart_global in {"heatmap", "contour", "surface3d", "spectrogram"}:
        mat_data = np.asarray([[float(v) if v is not None else np.nan for v in r] for r in (matrix.get("data") or [])], dtype=np.float64)
        if mat_data.size > 0 and np.any(np.isfinite(mat_data)):
            rows, cols = mat_data.shape
            xs = np.linspace(float(matrix.get("xMin", 0.0)), float(matrix.get("xMax", cols - 1)), cols)
            ys = np.linspace(float(matrix.get("yMin", 0.0)), float(matrix.get("yMax", rows - 1)), rows)
            cmap_name = _COLORMAP_MAP.get((matrix.get("colormap") or "viridis").lower(), "viridis")
            filled = np.where(np.isfinite(mat_data), mat_data, float(np.nanmean(mat_data)))
            if chart_global == "surface3d":
                ax3d = cast(Axes3D, ax)
                xg, yg = np.meshgrid(xs, ys)
                surf = ax3d.plot_surface(xg, yg, filled, cmap=cmap_name, edgecolor="none", antialiased=True)
                view3d = graph.get("view3d") or {}
                ax3d.view_init(elev=float(view3d.get("pitch", 28)), azim=float(view3d.get("yaw", 38)))
                fig.colorbar(surf, ax=ax, shrink=0.65, pad=0.08)
            elif chart_global == "contour":
                cf = ax.contourf(xs, ys, filled, levels=14, cmap=cmap_name)
                ax.contour(xs, ys, filled, levels=7, colors="white", linewidths=0.7, alpha=0.8)
                fig.colorbar(cf, ax=ax, pad=0.04)
            else:
                mesh = ax.pcolormesh(xs, ys, filled, shading="auto", cmap=cmap_name)
                fig.colorbar(mesh, ax=ax, pad=0.04)
            ax.set_xlabel(str(x_axis.get("title") or "X"), fontsize=base_fs)
            ax.set_ylabel(str(y_axis.get("title") or "Y"), fontsize=base_fs)
            if graph.get("title"):
                ax.set_title(str(graph["title"]), fontsize=base_fs * 1.15, fontweight="bold", pad=10)
            return

    curves = [c for c in (graph.get("curves") or []) if c.get("visible", True)]

    def _clean_pairs(curve: dict[str, Any]) -> tuple[list[Any], np.ndarray, np.ndarray, np.ndarray | None, np.ndarray | None, np.ndarray | None, np.ndarray | None]:
        x_raw = curve.get("x") or []
        y_raw = curve.get("y") or []
        z_raw = curve.get("z")
        xe_raw = curve.get("xError")
        ye_raw = curve.get("yError")
        ye_low_raw = curve.get("yErrorLow")
        x_scale = (x_axis.get("scale") or "linear").lower()
        is_categorical = x_scale == "category" or chart_global in {
            "bar",
            "column",
            "horizontal_bar",
            "stacked_bar",
            "grouped_bar",
            "pareto",
            "pie",
            "doughnut",
            "radar",
        }
        has_explicit_x = len(x_raw) > 0
        x_iter = x_raw if has_explicit_x else range(1, len(y_raw) + 1)

        x_lbls: list[Any] = []
        xs_list: list[float] = []
        ys_list: list[float] = []
        zs_list: list[float] = []
        xe_list: list[float] = []
        ye_list: list[float] = []
        ye_low_list: list[float] = []
        for idx, (xv, yv) in enumerate(zip(x_iter, y_raw)):
            fy = _coerce_float(yv)
            if not math.isfinite(fy):
                continue
            if not has_explicit_x:
                fx = float(idx + 1)
                x_lbl: Any = idx + 1
            else:
                fx = _coerce_float(xv)
                if math.isfinite(fx):
                    x_lbl = xv
                else:
                    is_blank = xv is None or isinstance(xv, bool) or (isinstance(xv, str) and not xv.strip())
                    if is_blank:
                        if not is_categorical:
                            continue
                        fx = float(len(xs_list))
                        x_lbl = idx + 1
                    else:
                        fx = float(len(xs_list))
                        x_lbl = str(xv).strip()
            x_lbls.append(x_lbl)
            xs_list.append(fx)
            ys_list.append(fy)
            if z_raw and idx < len(z_raw):
                zv = _coerce_float(z_raw[idx])
                zs_list.append(zv if math.isfinite(zv) else 0.0)
            if xe_raw and idx < len(xe_raw):
                xev = _coerce_float(xe_raw[idx])
                xe_list.append(abs(xev) if math.isfinite(xev) else 0.0)
            if ye_raw and idx < len(ye_raw):
                yev = _coerce_float(ye_raw[idx])
                ye_list.append(abs(yev) if math.isfinite(yev) else 0.0)
            if ye_low_raw and idx < len(ye_low_raw):
                yelv = _coerce_float(ye_low_raw[idx])
                ye_low_list.append(abs(yelv) if math.isfinite(yelv) else 0.0)
        return (
            x_lbls,
            np.asarray(xs_list, dtype=np.float64),
            np.asarray(ys_list, dtype=np.float64),
            np.asarray(zs_list, dtype=np.float64) if zs_list and len(zs_list) == len(ys_list) else None,
            np.asarray(xe_list, dtype=np.float64) if xe_list and len(xe_list) == len(ys_list) else None,
            np.asarray(ye_list, dtype=np.float64) if ye_list and len(ye_list) == len(ys_list) else None,
            np.asarray(ye_low_list, dtype=np.float64) if ye_low_list and len(ye_low_list) == len(ys_list) else None,
        )

    # Specialized global chart types (3D, Polar/Radar, Pie/Doughnut, Ternary, Spectrogram, Box/Violin)
    if chart_global in {"scatter3d", "line3d"}:
        ax3d = cast(Axes3D, ax)
        for curve in curves:
            _, xs, ys, zs, _, _, _ = _clean_pairs(curve)
            if xs.size == 0:
                continue
            z_vals = zs if zs is not None else np.arange(xs.size, dtype=np.float64)
            color = curve.get("color") or "#1d4ed8"
            label = curve.get("legendLabel") or curve.get("name") or "Series"
            if chart_global == "line3d":
                ax3d.plot(xs, ys, z_vals, color=color, linewidth=float(curve.get("lineWidth") or 1.8), label=label)
            else:
                ax3d.scatter(xs, ys, zs=z_vals, color=color, s=float(curve.get("symbolSize") or 5) ** 2, label=label)
        view3d = graph.get("view3d") or {}
        ax3d.view_init(elev=float(view3d.get("pitch", 28)), azim=float(view3d.get("yaw", 38)))
        ax.set_xlabel(_sci_text(x_axis.get("title") or "X"), fontsize=base_fs)
        ax.set_ylabel(_sci_text(y_axis.get("title") or "Y"), fontsize=base_fs)
        if graph.get("title"):
            ax.set_title(_sci_text(graph["title"]), fontsize=base_fs * 1.15, fontweight="bold", pad=10)
        if style.get("showLegend", True) and curves:
            ax.legend(fontsize=base_fs * 0.85)
        return

    if chart_global in {"polar", "radar", "rose"}:
        if chart_global == "rose":
            for curve in curves:
                _, xs, ys, _, _, _, _ = _clean_pairs(curve)
                if xs.size == 0:
                    continue
                is_rad = float(np.nanmax(np.abs(xs))) <= (2 * np.pi + 0.15)
                rad = np.mod(xs if is_rad else np.deg2rad(xs), 2 * np.pi)
                n_bins = 16
                hist, edges = np.histogram(rad, bins=n_bins, range=(0.0, 2 * np.pi), weights=np.maximum(ys, 0.0))
                centers = 0.5 * (edges[:-1] + edges[1:])
                color = curve.get("color") or "#1d4ed8"
                ax.bar(centers, hist, width=(2 * np.pi / n_bins) * 0.88, color=color, alpha=0.6, edgecolor=color, label=curve.get("legendLabel") or curve.get("name") or "Series")
        else:
            for curve in curves:
                _, xs, ys, _, _, _, _ = _clean_pairs(curve)
                if ys.size == 0:
                    continue
                color = curve.get("color") or "#1d4ed8"
                lw = float(curve.get("lineWidth") or 1.8)
                label = curve.get("legendLabel") or curve.get("name") or "Series"
                if chart_global == "radar":
                    thetas = np.linspace(0, 2 * np.pi, ys.size, endpoint=False)
                    ax.plot(np.append(thetas, thetas[0]), np.append(np.abs(ys), abs(ys[0])), color=color, linewidth=lw, label=label)
                    ax.fill(thetas, np.abs(ys), color=color, alpha=0.18)
                else:
                    ax.plot(np.deg2rad(xs), np.abs(ys), color=color, linewidth=lw, label=label)
        if graph.get("title"):
            ax.set_title(_sci_text(graph["title"]), fontsize=base_fs * 1.15, fontweight="bold", pad=12)
        if style.get("showLegend", True) and curves:
            ax.legend(fontsize=base_fs * 0.85, loc="upper right")
        return

    if chart_global in {"pie", "doughnut"}:
        if curves:
            x_lbls, _, ys, _, _, _, _ = _clean_pairs(curves[0])
            vals = np.maximum(ys, 0.0)
            if vals.size and np.sum(vals) > 0:
                wedge = {"width": 0.45, "edgecolor": "white", "linewidth": 2} if chart_global == "doughnut" else {"edgecolor": "white", "linewidth": 2}
                ax.pie(vals, labels=[str(x) for x in x_lbls], autopct="%1.1f%%", startangle=90, wedgeprops=wedge)
        ax.set_aspect("equal")
        if graph.get("title"):
            ax.set_title(_sci_text(graph["title"]), fontsize=base_fs * 1.15, fontweight="bold", pad=10)
        return

    if chart_global == "ternary":
        tri = np.array([[0.0, 0.0], [1.0, 0.0], [0.5, math.sqrt(3.0) / 2.0], [0.0, 0.0]])
        ax.plot(tri[:, 0], tri[:, 1], color="#334155", linewidth=1.3)
        for curve in curves:
            _, xs, ys, zs, _, _, _ = _clean_pairs(curve)
            if xs.size == 0:
                continue
            c_vals = zs if zs is not None else np.zeros_like(xs)
            tot = np.maximum(np.maximum(xs, 0.0) + np.maximum(ys, 0.0) + np.maximum(c_vals, 0.0), 1e-12)
            na, nb, nc = np.maximum(xs, 0.0) / tot, np.maximum(ys, 0.0) / tot, np.maximum(c_vals, 0.0) / tot
            px = nb * 1.0 + nc * 0.5
            py = nc * (math.sqrt(3.0) / 2.0)
            ax.scatter(px, py, color=curve.get("color") or "#1d4ed8", s=30, label=curve.get("name") or "Series")
        ax.set_aspect("equal")
        ax.axis("off")
        if graph.get("title"):
            ax.set_title(_sci_text(graph["title"]), fontsize=base_fs * 1.15, fontweight="bold", pad=10)
        return

    if chart_global == "spectrogram" and curves:
        _, xs, ys, _, _, _, _ = _clean_pairs(curves[0])
        if ys.size >= 8:
            nperseg = min(64, max(8, ys.size // 4))
            dx = float(np.median(np.diff(np.sort(xs)))) if xs.size > 1 else 1.0
            fs = 1.0 / dx if dx > 0 else 1.0
            f_arr, t_arr, sxx = sp_signal.spectrogram(ys, fs=fs, nperseg=nperseg, noverlap=nperseg // 2)
            mesh = ax.pcolormesh(t_arr, f_arr, 10.0 * np.log10(np.maximum(sxx, 1e-18)), shading="auto", cmap="viridis")
            fig.colorbar(mesh, ax=ax, label="dB", pad=0.04)
        ax.set_xlabel(_sci_text(x_axis.get("title") or "Time"), fontsize=base_fs)
        ax.set_ylabel("Frequency (Hz)", fontsize=base_fs)
        if graph.get("title"):
            ax.set_title(_sci_text(graph["title"]), fontsize=base_fs * 1.15, fontweight="bold", pad=10)
        return

    if chart_global in {"box", "violin"}:
        data_cols = []
        labels = []
        colors = []
        for curve in curves:
            _, _, ys, _, _, _, _ = _clean_pairs(curve)
            if ys.size:
                data_cols.append(ys)
                labels.append(curve.get("name") or "Series")
                colors.append(curve.get("color") or "#1d4ed8")
        if data_cols:
            if chart_global == "box":
                bp = ax.boxplot(data_cols, tick_labels=labels, patch_artist=True)
                for patch, col in zip(bp["boxes"], colors):
                    patch.set_facecolor(col)
                    patch.set_alpha(0.45)
            else:
                vp = ax.violinplot(data_cols, showmedians=True)
                for body, col in zip(cast(Any, vp["bodies"]), colors):
                    body.set_facecolor(col)
                    body.set_alpha(0.45)
                ax.set_xticks(np.arange(1, len(labels) + 1))
                ax.set_xticklabels(labels)
        ax.set_ylabel(_sci_text(y_axis.get("title") or "Value"), fontsize=base_fs)
        if graph.get("title"):
            ax.set_title(_sci_text(graph["title"]), fontsize=base_fs * 1.15, fontweight="bold", pad=10)
        ax.grid(True, axis="y", linestyle="--", linewidth=0.6, alpha=0.35)
        return

    # 2D Cartesian axes + optional secondary Right Y axis
    ax_right: plt.Axes | None = None
    right_axis_id = y_axis_right.get("id") if isinstance(y_axis_right, dict) else None
    if right_axis_id and any(c.get("yAxisId") == right_axis_id for c in curves):
        ax_right = ax.twinx()

    pos_stack: np.ndarray | None = None
    neg_stack: np.ndarray | None = None
    area_stack: np.ndarray | None = None
    grouped_curves = [c for c in curves if (c.get("chartType") or chart_global).lower() == "grouped_bar"]

    for c_idx, curve in enumerate(curves):
        x_lbls, xs, ys, zs, xerr, yerr, yerr_low = _clean_pairs(curve)
        if ys.size == 0:
            continue

        chart_type = (curve.get("chartType") or chart_global or "line").lower()
        use_right = bool(ax_right is not None and right_axis_id and curve.get("yAxisId") == right_axis_id)
        target_ax = ax_right if use_right and ax_right is not None else ax

        color = curve.get("color") or "#1d4ed8"
        lw = float(curve.get("lineWidth") or 1.8)
        alpha = float(curve.get("lineOpacity") or curve.get("opacity") or 1.0)
        ls = _LINE_STYLE_MAP.get(curve.get("linePattern") or "solid", "-")
        marker = _MARKER_MAP.get(curve.get("symbol") or ("o" if "scatter" in chart_type or "symbol" in chart_type else "none"), "o")
        ms = float(curve.get("symbolSize") or 5.5)
        label = "_nolegend_" if curve.get("showInLegend") is False else _sci_text(curve.get("legendLabel") or curve.get("name") or "Series")

        if chart_type == "stacked_bar":
            idx = np.arange(ys.size)
            if pos_stack is None or neg_stack is None or pos_stack.size != ys.size:
                pos_stack = np.zeros(ys.size, dtype=np.float64)
                neg_stack = np.zeros(ys.size, dtype=np.float64)
            bottoms = np.where(ys >= 0, pos_stack, neg_stack)
            target_ax.bar(idx, ys, bottom=bottoms, color=color, alpha=alpha, label=label, edgecolor="white", linewidth=0.7)
            pos_stack = pos_stack + np.maximum(ys, 0.0)
            neg_stack = neg_stack + np.minimum(ys, 0.0)
            ax.set_xticks(idx)
            ax.set_xticklabels([str(v) for v in x_lbls])
            continue

        if chart_type == "grouped_bar":
            n_g = max(len(grouped_curves), 1)
            g_i = grouped_curves.index(curve)
            bar_w = 0.78 / n_g
            idx = np.arange(ys.size) + (g_i + 0.5 - n_g / 2.0) * bar_w
            target_ax.bar(idx, ys, width=bar_w * 0.92, color=color, alpha=alpha, label=label)
            ax.set_xticks(np.arange(ys.size))
            ax.set_xticklabels([str(v) for v in x_lbls])
            continue

        if chart_type in {"bar", "column", "horizontal_bar"}:
            idx = np.arange(ys.size)
            if chart_type == "horizontal_bar":
                target_ax.barh(idx, ys, color=color, alpha=alpha, label=label)
                ax.set_yticks(idx)
                ax.set_yticklabels([str(v) for v in x_lbls])
            else:
                target_ax.bar(idx, ys, color=color, alpha=alpha, label=label)
                ax.set_xticks(idx)
                ax.set_xticklabels([str(v) for v in x_lbls])
            continue

        if chart_type == "stacked_area":
            if area_stack is None or area_stack.size != ys.size:
                area_stack = np.zeros(ys.size, dtype=np.float64)
            top_y = area_stack + ys
            target_ax.fill_between(xs, area_stack, top_y, color=color, alpha=min(alpha * 0.35, 0.6))
            target_ax.plot(xs, top_y, color=color, linewidth=lw, label=label)
            area_stack = top_y
            continue

        if chart_type == "histogram":
            bins = int(curve.get("bins") or max(4, min(int(math.sqrt(ys.size)), 30)))
            target_ax.hist(ys, bins=bins, color=color, alpha=max(0.25, alpha * 0.72), edgecolor="#1e293b", label=label)
            continue

        if chart_type == "ecdf":
            s_y = np.sort(ys)
            probs = np.arange(1, s_y.size + 1, dtype=np.float64) / s_y.size
            target_ax.step(np.insert(s_y, 0, s_y[0]), np.insert(probs, 0, 0.0), where="post", color=color, linewidth=lw, label=label)
            continue

        if chart_type == "density":
            if ys.size >= 2 and np.std(ys) > 0:
                kde = sp_stats.gaussian_kde(ys)
                grid = np.linspace(float(np.min(ys)) - np.std(ys), float(np.max(ys)) + np.std(ys), 150)
                pdf = kde(grid)
                target_ax.plot(grid, pdf, color=color, linewidth=lw, label=label)
                target_ax.fill_between(grid, pdf, color=color, alpha=0.22)
            continue

        if chart_type == "qq_plot":
            (osm, osr), (slope, intercept, _) = sp_stats.probplot(ys, dist="norm")
            target_ax.scatter(osm, osr, color=color, s=ms ** 2, label=label, zorder=3)
            target_ax.plot(osm, slope * np.asarray(osm) + intercept, color=color, linestyle="--", linewidth=1.4)
            continue

        if chart_type == "waterfall":
            if len(curves) > 1:
                flat = np.concatenate([_clean_pairs(cc)[2] for cc in curves if _clean_pairs(cc)[2].size > 0])
                span = max(float(np.ptp(flat)), 1e-6)
                offset = c_idx * span * 0.45
                target_ax.fill_between(xs, offset, ys + offset, color=color, alpha=0.22)
                target_ax.plot(xs, ys + offset, color=color, linewidth=lw, label=label)
            else:
                running = np.concatenate(([0.0], np.cumsum(ys[:-1])))
                bar_cols = ["#059669" if v >= 0 else "#dc2626" for v in ys]
                target_ax.bar(np.arange(ys.size), ys, bottom=running, color=bar_cols, alpha=alpha, label=label)
            continue

        if chart_type == "vector":
            if xerr is not None and yerr is not None:
                u, v = xerr, yerr
            elif zs is not None:
                u, v = np.cos(zs), np.sin(zs)
            else:
                u = np.gradient(xs) if xs.size > 1 else np.ones_like(xs)
                v = np.gradient(ys) if ys.size > 1 else np.zeros_like(ys)
            target_ax.quiver(xs, ys, u, v, color=color, angles="xy", scale_units="xy", label=label)
            continue

        if chart_type == "streamline":
            from scipy import interpolate as _interp
            if xerr is not None and yerr is not None:
                u, v = xerr, yerr
            elif zs is not None:
                u, v = np.cos(zs), np.sin(zs)
            else:
                u = np.gradient(xs) if xs.size > 1 else np.ones_like(xs)
                v = np.gradient(ys) if ys.size > 1 else np.zeros_like(ys)
            if xs.size >= 4:
                gx = np.linspace(float(np.min(xs)), float(np.max(xs)), 20)
                gy = np.linspace(float(np.min(ys)), float(np.max(ys)), 20)
                GX, GY = np.meshgrid(gx, gy)
                gu = _interp.griddata((xs, ys), u, (GX, GY), method="linear", fill_value=0.0)
                gv = _interp.griddata((xs, ys), v, (GX, GY), method="linear", fill_value=0.0)
                target_ax.streamplot(gx, gy, gu, gv, color=color, linewidth=lw, density=1.0)
            continue

        if chart_type == "pareto":
            order = np.argsort(-ys)
            vals_sorted = np.maximum(ys[order], 0.0)
            lbls = [str(x_lbls[idx]) for idx in order]
            pos = np.arange(vals_sorted.size)
            target_ax.bar(pos, vals_sorted, color=color, alpha=alpha, label=label)
            target_ax.set_xticks(pos)
            target_ax.set_xticklabels(lbls)
            cum_pct = np.cumsum(vals_sorted) / max(float(np.sum(vals_sorted)), 1e-12) * 100.0
            ax_pct = ax_right if ax_right is not None else ax.twinx()
            ax_pct.plot(pos, cum_pct, color="#ea580c", marker="o", linewidth=1.8, label="Cumulative %")
            ax_pct.set_ylim(0, 105)
            ax_pct.set_ylabel("Cumulative %")
            continue

        if chart_type == "strip":
            rng = np.random.default_rng(42 + c_idx)
            jitter = rng.uniform(-0.18, 0.18, size=ys.size)
            target_ax.scatter(np.full(ys.size, c_idx + 1.0) + jitter, ys, color=color, s=max(ms, 4.5) ** 2, alpha=0.8, label=label)
            med = float(np.median(ys))
            target_ax.plot([c_idx + 0.72, c_idx + 1.28], [med, med], color="#0f172a", linewidth=2.0)
            continue

        if chart_type == "pp_plot":
            from scipy import stats as _sp_stats
            y_sorted = np.sort(ys)
            mu = float(np.mean(y_sorted))
            sd = float(np.std(y_sorted, ddof=1)) if y_sorted.size > 1 else 1.0
            sd = sd if sd > 0 else 1.0
            theo = _sp_stats.norm.cdf((y_sorted - mu) / sd)
            emp = (np.arange(y_sorted.size) + 0.5) / y_sorted.size
            target_ax.scatter(theo, emp, color=color, s=ms ** 2, alpha=alpha, label=label)
            target_ax.plot([0, 1], [0, 1], linestyle="--", color="#ef4444", linewidth=1.2)
            continue

        if chart_type == "residuals":
            target_ax.axhline(0.0, color="#64748b", linestyle="--", linewidth=1.2)
            sd = float(np.std(ys, ddof=1)) if ys.size > 1 else 0.0
            if sd > 0:
                target_ax.axhline(sd, color="#94a3b8", linestyle=":", linewidth=1.0)
                target_ax.axhline(-sd, color="#94a3b8", linestyle=":", linewidth=1.0)
            target_ax.vlines(xs, 0.0, ys, colors=color, alpha=0.55, linewidth=1.0)
            target_ax.scatter(xs, ys, color=color, s=ms ** 2, alpha=alpha, label=label)
            continue

        if chart_type == "bode":
            target_ax.plot(xs, ys, color=color, linewidth=lw, label=f"{label} (Mag)")
            if zs is not None and zs.size == xs.size:
                ax_ph = ax_right if ax_right is not None else ax.twinx()
                ax_ph.plot(xs, zs, color="#ea580c", linestyle="--", linewidth=1.5, label="Phase (deg)")
                ax_ph.set_ylabel("Phase (deg)")
            continue

        if chart_type == "nyquist":
            target_ax.axhline(0.0, color="#94a3b8", linestyle="--", linewidth=0.8)
            target_ax.axvline(0.0, color="#94a3b8", linestyle="--", linewidth=0.8)
            target_ax.plot(xs, ys, color=color, linewidth=lw, marker="o", markersize=max(ms * 0.7, 3.0), label=label)
            if xs.size >= 2:
                mid = xs.size // 2
                target_ax.annotate("", xy=(xs[mid], ys[mid]), xytext=(xs[max(0, mid - 1)], ys[max(0, mid - 1)]), arrowprops=dict(arrowstyle="->", color=color, lw=1.6))
            continue

        if chart_type == "bubble":
            z_max = float(np.max(np.abs(zs))) if zs is not None and zs.size else 1.0
            sizes = (4.0 + (np.abs(zs) / max(z_max, 1e-12)) * 18.0) ** 2 if zs is not None else ms ** 2
            target_ax.scatter(xs, ys, color=color, s=sizes, alpha=min(alpha, 0.75), edgecolors="white", label=label, zorder=3)
            continue

        if chart_type == "scatter":
            sym_step = max(1, int(curve.get("symbolSpacing") or 1))
            target_ax.scatter(
                xs[::sym_step],
                ys[::sym_step],
                color=curve.get("symbolFill") or color,
                edgecolors=curve.get("symbolBorder") or "white",
                linewidths=float(curve.get("symbolBorderWidth") or 0.9),
                s=ms ** 2,
                marker=marker or "o",
                alpha=alpha,
                label=label,
                zorder=3,
            )
            if yerr is not None or xerr is not None or yerr_low is not None:
                eff_yerr = [yerr_low, yerr] if (yerr is not None and yerr_low is not None) else (yerr if yerr is not None else yerr_low)
                target_ax.errorbar(xs, ys, yerr=eff_yerr, xerr=xerr, fmt="none", ecolor=color, elinewidth=1.1, capsize=3, alpha=alpha)
        elif chart_type == "area":
            target_ax.plot(xs, ys, color=color, linewidth=lw, linestyle=ls, alpha=alpha, label=label)
            fill_col = curve.get("fillColor") or color
            fill_alpha = float(curve.get("fillOpacity") or min(alpha * 0.25, 0.5))
            target_ax.fill_between(xs, ys, float(curve.get("fillValue") or 0.0) if curve.get("fillTo") == "value" else 0.0, color=fill_col, alpha=fill_alpha)
        elif chart_type == "stem":
            target_ax.stem(xs, ys, label=label)
        elif chart_type == "step":
            target_ax.step(xs, ys, where="mid", color=color, linewidth=lw, alpha=alpha, label=label)
        else:
            fill_to = curve.get("fillTo") or "none"
            if fill_to != "none":
                y_base = float(curve.get("fillValue") or 0.0) if fill_to == "value" else (float(np.min(ys)) if fill_to == "bottom" else (float(np.max(ys)) if fill_to == "top" else 0.0))
                target_ax.fill_between(xs, ys, y_base, color=curve.get("fillColor") or color, alpha=float(curve.get("fillOpacity") or 0.2))
            sym_step = max(1, int(curve.get("symbolSpacing") or 1))
            if yerr is not None or xerr is not None or yerr_low is not None:
                eff_yerr = [yerr_low, yerr] if (yerr is not None and yerr_low is not None) else (yerr if yerr is not None else yerr_low)
                target_ax.errorbar(
                    xs,
                    ys,
                    yerr=eff_yerr,
                    xerr=xerr,
                    color=color,
                    linewidth=lw,
                    linestyle=ls,
                    marker=marker or None,
                    markevery=sym_step if marker else None,
                    markersize=ms,
                    capsize=float(curve.get("errorCapSize") or 3.0),
                    alpha=alpha,
                    label=label,
                )
            else:
                plot_kwargs: dict[str, Any] = {
                    "color": color,
                    "linewidth": lw,
                    "linestyle": ls,
                    "marker": marker or None,
                    "markersize": ms,
                    "alpha": alpha,
                    "label": label,
                }
                if marker and sym_step > 1:
                    plot_kwargs["markevery"] = sym_step
                if curve.get("lineCap"):
                    plot_kwargs["solid_capstyle"] = curve["lineCap"]
                if curve.get("lineJoin"):
                    plot_kwargs["solid_joinstyle"] = curve["lineJoin"]
                target_ax.plot(xs, ys, **plot_kwargs)

    # Axis scales, limits & publication formatting
    x_scale = (x_axis.get("scale") or "linear").lower()
    y_scale = (y_axis.get("scale") or "linear").lower()
    if x_scale == "log":
        ax.set_xscale("log")
    if y_scale == "log":
        ax.set_yscale("log")

    if not x_axis.get("autoRange", True) and x_axis.get("min") is not None and x_axis.get("max") is not None:
        ax.set_xlim(float(x_axis["min"]), float(x_axis["max"]))
    if not y_axis.get("autoRange", True) and y_axis.get("min") is not None and y_axis.get("max") is not None:
        ax.set_ylim(float(y_axis["min"]), float(y_axis["max"]))
    if x_axis.get("reversed"):
        ax.invert_xaxis()
    if y_axis.get("reversed"):
        ax.invert_yaxis()

    def _build_tick_formatter(axis_cfg: dict[str, Any]) -> ticker.FuncFormatter | None:
        pre = str(axis_cfg.get("prefix") or "")
        suf = str(axis_cfg.get("suffix") or "")
        t_fmt = str(axis_cfg.get("tickFormat") or "auto")
        t_sep = bool(axis_cfg.get("thousandsSep") or t_fmt == "thousands")
        t_dec = int(axis_cfg.get("tickDecimals") or 2)
        if not (pre or suf or t_sep or t_fmt in {"percent", "fixed"}):
            return None

        def _fmt(val: float, _pos: int) -> str:
            if not math.isfinite(val):
                return ""
            if t_fmt == "percent":
                core = f"{val * 100:.{t_dec}f}%"
            elif t_sep:
                core = f"{val:,.{min(t_dec, 4)}f}".rstrip("0").rstrip(".") if t_dec > 0 else f"{round(val):,}"
            elif t_fmt == "fixed":
                core = f"{val:.{t_dec}f}"
            else:
                core = f"{val:g}"
            return f"{pre}{core}{suf}"

        return ticker.FuncFormatter(_fmt)

    xfmt = _build_tick_formatter(x_axis)
    yfmt = _build_tick_formatter(y_axis)
    if xfmt:
        ax.xaxis.set_major_formatter(xfmt)
    if yfmt:
        ax.yaxis.set_major_formatter(yfmt)

    x_title = _sci_text(x_axis.get("title") or ("Value" if chart_global in {"ecdf", "density"} else "X"))
    if x_axis.get("units"):
        x_title = f"{x_title} ({_sci_text(x_axis['units'])})"
    y_title = _sci_text(y_axis.get("title") or ("CDF" if chart_global == "ecdf" else ("Density" if chart_global == "density" else "Y")))
    if y_axis.get("units"):
        y_title = f"{y_title} ({_sci_text(y_axis['units'])})"

    ax.set_xlabel(x_title, fontsize=float(x_axis.get("titleFontSize") or base_fs), color=x_axis.get("titleColor") or "#0f172a")
    ax.set_ylabel(y_title, fontsize=float(y_axis.get("titleFontSize") or base_fs), color=y_axis.get("titleColor") or "#0f172a")

    if x_axis.get("axisColor") or x_axis.get("axisWidth"):
        for sp in ("bottom", "top"):
            if x_axis.get("axisColor"):
                ax.spines[sp].set_edgecolor(x_axis["axisColor"])
            if x_axis.get("axisWidth"):
                ax.spines[sp].set_linewidth(float(x_axis["axisWidth"]))
    if y_axis.get("axisColor") or y_axis.get("axisWidth"):
        for sp in ("left", "right"):
            if y_axis.get("axisColor"):
                ax.spines[sp].set_edgecolor(y_axis["axisColor"])
            if y_axis.get("axisWidth"):
                ax.spines[sp].set_linewidth(float(y_axis["axisWidth"]))

    if ax_right is not None and isinstance(y_axis_right, dict):
        if (y_axis_right.get("scale") or "linear").lower() == "log":
            ax_right.set_yscale("log")
        if not y_axis_right.get("autoRange", True) and y_axis_right.get("min") is not None and y_axis_right.get("max") is not None:
            ax_right.set_ylim(float(y_axis_right["min"]), float(y_axis_right["max"]))
        if y_axis_right.get("reversed"):
            ax_right.invert_yaxis()
        rt = _sci_text(y_axis_right.get("title") or "Secondary Y")
        if y_axis_right.get("units"):
            rt = f"{rt} ({_sci_text(y_axis_right['units'])})"
        ax_right.set_ylabel(rt, fontsize=float(y_axis_right.get("titleFontSize") or base_fs))
        ax_right.tick_params(labelsize=base_fs * 0.9, direction=y_axis_right.get("tickDirection") or "in")

    if graph.get("title"):
        t_fs = float(style.get("titleFontSize") or base_fs * 1.15) * font_scale
        ax.set_title(_sci_text(graph["title"]), fontsize=t_fs, fontweight="bold", color=style.get("titleColor") or "#0f172a", pad=10)

    if x_axis.get("gridlines", True) or y_axis.get("gridlines", True):
        ax.grid(True, which="major", linestyle="--", linewidth=0.6, alpha=0.35)
    if x_axis.get("minorTicks") or y_axis.get("minorTicks") or x_axis.get("minorGridlines") or y_axis.get("minorGridlines"):
        ax.minorticks_on()
        if x_axis.get("minorGridlines") or y_axis.get("minorGridlines"):
            ax.grid(True, which="minor", linestyle=":", linewidth=0.5, alpha=0.35)
    rot = float(x_axis.get("tickRotation") or 0)
    if abs(rot) > 0:
        ax.tick_params(axis="x", labelrotation=rot)
    t_dir = x_axis.get("tickDirection") or "in"
    t_dir_mpl = "inout" if t_dir == "both" else t_dir
    ax.tick_params(
        labelsize=float(x_axis.get("tickFontSize") or base_fs * 0.9),
        direction=t_dir_mpl,
        length=float(x_axis.get("tickLength") or 4.5),
        top=True,
        right=ax_right is None,
    )

    # Annotations & reference lines
    for ann in graph.get("annotations") or []:
        if ann.get("visible") is False:
            continue
        atype = ann.get("type")
        col = ann.get("color") or "#dc2626"
        ann_alpha = float(ann.get("opacity") or 1.0)
        col = _mpl_color(ann.get("color"), "#dc2626")
        fill_col = _mpl_color(ann.get("fillColor"), "none") if ann.get("fillColor") else "none"
        if atype == "hline" and ann.get("y") is not None:
            ax.axhline(float(ann["y"]), color=col, linestyle="--", linewidth=float(ann.get("lineWidth") or 1.2), alpha=ann_alpha)
        elif atype == "vline" and ann.get("x") is not None:
            ax.axvline(float(ann["x"]), color=col, linestyle="--", linewidth=float(ann.get("lineWidth") or 1.2), alpha=ann_alpha)
        elif atype in {"text", "callout"} and ann.get("text"):
            bbox = {"boxstyle": "round,pad=0.3", "facecolor": _mpl_color(ann.get("fillColor"), "#fef9c3"), "edgecolor": col} if atype == "callout" else None
            ax.text(
                float(ann.get("x", 0.5)),
                float(ann.get("y", 0.5)),
                _sci_text(ann["text"]),
                fontsize=float(ann.get("fontSize") or base_fs * 0.9),
                fontweight="bold" if ann.get("bold", True) else "normal",
                fontstyle="italic" if ann.get("italic") else "normal",
                rotation=float(ann.get("rotation") or 0.0),
                color=_mpl_color(ann.get("color"), "#111827"),
                alpha=ann_alpha,
                bbox=bbox,
                transform=ax.transAxes if ann.get("normalized") else ax.transData,
            )
        elif atype in {"arrow", "line"} and ann.get("x2") is not None and ann.get("y2") is not None:
            arrowstyle = "-|>" if atype == "arrow" else "-"
            ax.annotate(
                "",
                xy=(float(ann["x2"]), float(ann["y2"])),
                xytext=(float(ann.get("x", 0)), float(ann.get("y", 0))),
                xycoords="axes fraction" if ann.get("normalized") else "data",
                textcoords="axes fraction" if ann.get("normalized") else "data",
                arrowprops={"arrowstyle": arrowstyle, "color": col, "lw": float(ann.get("lineWidth") or 1.4)},
            )
        elif atype == "rect" and ann.get("x2") is not None and ann.get("y2") is not None:
            x0, y0 = float(ann.get("x", 0)), float(ann.get("y", 0))
            x1, y1 = float(ann["x2"]), float(ann["y2"])
            rect = patches.Rectangle(
                (min(x0, x1), min(y0, y1)),
                abs(x1 - x0),
                abs(y1 - y0),
                linewidth=float(ann.get("lineWidth") or 1.2),
                edgecolor=col,
                facecolor=fill_col,
                alpha=(0.25 if fill_col != "none" else 1.0) * ann_alpha,
                transform=ax.transAxes if ann.get("normalized") else ax.transData,
            )
            ax.add_patch(rect)
        elif atype == "ellipse" and ann.get("x2") is not None and ann.get("y2") is not None:
            x0, y0 = float(ann.get("x", 0)), float(ann.get("y", 0))
            x1, y1 = float(ann["x2"]), float(ann["y2"])
            ell = patches.Ellipse(
                ((x0 + x1) / 2.0, (y0 + y1) / 2.0),
                max(abs(x1 - x0), 1e-6),
                max(abs(y1 - y0), 1e-6),
                angle=float(ann.get("rotation") or 0.0),
                linewidth=float(ann.get("lineWidth") or 1.2),
                edgecolor=col,
                facecolor=fill_col,
                alpha=(0.25 if fill_col != "none" else 1.0) * ann_alpha,
                transform=ax.transAxes if ann.get("normalized") else ax.transData,
            )
            ax.add_patch(ell)
        elif atype == "circle" and ann.get("x2") is not None:
            rad = abs(float(ann["x2"]) - float(ann.get("x", 0)))
            circ = patches.Circle(
                (float(ann.get("x", 0)), float(ann.get("y", 0))),
                max(rad, 1e-6),
                linewidth=float(ann.get("lineWidth") or 1.2),
                edgecolor=col,
                facecolor=fill_col,
                alpha=(0.25 if fill_col != "none" else 1.0) * ann_alpha,
            )
            ax.add_patch(circ)
        elif atype == "band":
            band_fill = _mpl_color(ann.get("fillColor"), col if isinstance(col, str) else "#2563eb")
            if ann.get("x2") is not None and ann.get("y2") is None:
                ax.axvspan(float(ann.get("x", 0)), float(ann["x2"]), color=band_fill, alpha=0.16 * ann_alpha)
            elif ann.get("y2") is not None:
                ax.axhspan(float(ann.get("y", 0)), float(ann["y2"]), color=band_fill, alpha=0.16 * ann_alpha)

    if style.get("showLegend", True) and curves:
        h1, l1 = ax.get_legend_handles_labels()
        if ax_right is not None:
            h2, l2 = ax_right.get_legend_handles_labels()
            h1, l1 = h1 + h2, l1 + l2
        if h1:
            lcfg = style.get("legendConfig") or {}
            leg = ax.legend(
                h1,
                l1,
                title=_sci_text(lcfg["title"]) if lcfg.get("title") else None,
                ncol=max(1, int(lcfg.get("columns") or 1)),
                frameon=(int(lcfg.get("borderWidth", 1)) > 0),
                facecolor=_mpl_color(lcfg.get("backgroundColor"), "white"),
                edgecolor=_mpl_color(lcfg.get("borderColor"), "#cbd5e1"),
                fontsize=float(lcfg.get("fontSize") or base_fs * 0.85),
                framealpha=float(lcfg.get("opacity") or 0.92),
            )
            if lcfg.get("title") and leg.get_title():
                leg.get_title().set_fontweight("bold")

    cb_cfg = style.get("colorbar")
    if isinstance(cb_cfg, dict) and cb_cfg.get("enabled"):
        cmap_name = _COLORMAP_MAP.get(str(cb_cfg.get("cmap") or "viridis"), "viridis")
        vmin = float(cb_cfg["vmin"]) if cb_cfg.get("vmin") is not None else 0.0
        vmax = float(cb_cfg["vmax"]) if cb_cfg.get("vmax") is not None else 1.0
        sm = plt.cm.ScalarMappable(cmap=cmap_name, norm=plt.Normalize(vmin=vmin, vmax=vmax))
        sm.set_array([])
        cbar = fig.colorbar(sm, ax=ax, pad=0.03)
        if cb_cfg.get("title"):
            cbar.set_label(_sci_text(cb_cfg["title"]), fontsize=base_fs * 0.9)


def _render_graph_into_ax(ax: plt.Axes, graph: dict[str, Any], font_scale: float = 1.0) -> None:
    _draw_graph_into_ax(cast(plt.Figure, ax.figure), ax, graph, font_scale=font_scale)


def export_graph_or_figure(payload: dict[str, Any]) -> dict[str, Any]:
    """Render a Graph or multi-panel Figure into SVG, PDF, EPS, PNG, JPEG, or TIFF."""
    fmt = (payload.get("format") or "svg").lower()
    if fmt not in {"svg", "pdf", "eps", "png", "jpg", "jpeg", "tiff", "tif"}:
        raise ValidationError(f"Unsupported graph export format '{fmt}'.")
    fmt_mpl = "jpeg" if fmt == "jpg" else ("tiff" if fmt == "tif" else fmt)

    width_in = max(2.0, float(payload.get("widthInches") or 7.0))
    height_in = max(2.0, float(payload.get("heightInches") or 4.8))
    dpi = max(72, min(int(payload.get("dpi") or 300), 1200))
    font_scale = float(payload.get("fontScale") or 1.0)
    transparent = bool(payload.get("transparent", False))

    figure_doc = payload.get("figure")
    bg_color = _mpl_color((figure_doc.get("backgroundColor") if isinstance(figure_doc, dict) else None) or payload.get("backgroundColor"), "#ffffff")
    fig = plt.figure(figsize=(width_in, height_in), dpi=dpi, facecolor="none" if transparent else bg_color)

    if figure_doc:
        items = sorted(figure_doc.get("items") or [], key=lambda it: float(it.get("zIndex", 0)))
        graphs_by_id = payload.get("graphsById") or {}
        images_by_id = payload.get("imagesById") or {}
        canvas_w = max(float(figure_doc.get("width") or 1000.0), 1.0)
        canvas_h = max(float(figure_doc.get("height") or 700.0), 1.0)
        for item in items:
            if item.get("visible") is False:
                continue
            itype = item.get("type")
            left = float(item.get("x", 0)) / canvas_w
            width = float(item.get("width", 400)) / canvas_w
            height = float(item.get("height", 300)) / canvas_h
            bottom = 1.0 - (float(item.get("y", 0)) + float(item.get("height", 300))) / canvas_h
            col = _mpl_color(item.get("color"), "#0f172a")
            item_fill = _mpl_color(item.get("fillColor"), "none") if item.get("fillColor") else "none"
            alpha = float(item.get("opacity") or 1.0)
            if itype == "graph":
                if item.get("panelBackground") or item.get("borderColor"):
                    bg_patch = patches.Rectangle(
                        (left, bottom),
                        width,
                        height,
                        transform=fig.transFigure,
                        facecolor=_mpl_color(item.get("panelBackground"), "#ffffff"),
                        edgecolor=_mpl_color(item.get("borderColor"), "#cbd5e1"),
                        linewidth=float(item.get("borderWidth") or 1.0),
                        zorder=0,
                    )
                    fig.add_artist(bg_patch)
                g = graphs_by_id.get(item.get("graphId")) or item.get("graphSnapshot")
                if g:
                    proj = get_subplot_projection(g)
                    rect = (max(0.04, left + 0.06), max(0.05, bottom + 0.07), max(0.08, width - 0.09), max(0.08, height - 0.11))
                    ax = fig.add_axes(rect, projection=proj) if proj else fig.add_axes(rect)
                    _draw_graph_into_ax(fig, ax, g, font_scale=font_scale)
            elif itype == "image" and item.get("imageId") and images_by_id.get(item["imageId"]):
                try:
                    raw_img = base64.b64decode(str(images_by_id[item["imageId"]]).split(",")[-1])
                    arr = plt.imread(io.BytesIO(raw_img), format="png")
                    ax_im = fig.add_axes((left, bottom, width, height))
                    ax_im.imshow(arr)
                    ax_im.axis("off")
                except Exception:
                    pass
            elif itype in {"label", "text"} and item.get("text"):
                fs = float(item.get("fontSize") or (13 if itype == "label" else 10)) * font_scale
                fw = "bold" if (itype == "label" or item.get("bold")) else "normal"
                fig.text(
                    left + 0.008,
                    bottom + height * (0.85 if itype == "label" else 0.5),
                    _sci_text(item["text"]),
                    fontsize=fs,
                    fontweight=fw,
                    color=col,
                    alpha=alpha,
                    rotation=float(item.get("rotation") or 0.0),
                )
            elif itype == "rect":
                fig.add_artist(
                    patches.Rectangle(
                        (left, bottom),
                        width,
                        height,
                        transform=fig.transFigure,
                        facecolor=item_fill,
                        edgecolor=col,
                        linewidth=float(item.get("lineWidth") or 1.5),
                        alpha=alpha,
                    )
                )
            elif itype in {"circle", "ellipse"}:
                fig.add_artist(
                    patches.Ellipse(
                        (left + width / 2, bottom + height / 2),
                        width,
                        height,
                        transform=fig.transFigure,
                        facecolor=item_fill,
                        edgecolor=col,
                        linewidth=float(item.get("lineWidth") or 1.5),
                        alpha=alpha,
                    )
                )
            elif itype in {"line", "arrow"}:
                ax_ov = fig.add_axes((0.0, 0.0, 1.0, 1.0), frameon=False)
                ax_ov.set_axis_off()
                ax_ov.set_xlim(0, 1)
                ax_ov.set_ylim(0, 1)
                ax_ov.annotate(
                    "",
                    xy=(left + width, bottom + height / 2),
                    xytext=(left, bottom + height / 2),
                    arrowprops={"arrowstyle": "-|>" if itype == "arrow" else "-", "color": col, "lw": float(item.get("lineWidth") or 1.8)},
                )
            elif itype == "scalebar":
                fig.add_artist(patches.Rectangle((left, bottom + 0.004), width, 0.004, transform=fig.transFigure, facecolor=col, edgecolor=col))
                fig.text(left + width / 2, bottom + 0.014, f"{item.get('scaleLength', 100)} {item.get('scaleUnits', 'µm')}", ha="center", fontsize=9 * font_scale, fontweight="bold", color=col)
            elif itype == "colorbar":
                ax_cb = fig.add_axes((left, bottom, max(0.018, width * 0.4), height))
                sm = plt.cm.ScalarMappable(
                    cmap=_COLORMAP_MAP.get(str(item.get("cmap") or "viridis"), "viridis"),
                    norm=plt.Normalize(vmin=float(item.get("vmin") or 0.0), vmax=float(item.get("vmax") or 1.0)),
                )
                sm.set_array([])
                cbar = fig.colorbar(sm, cax=ax_cb)
                if item.get("text"):
                    cbar.set_label(_sci_text(item["text"]), fontsize=8.5 * font_scale)
    else:
        graph = payload.get("graph") or {}
        proj = get_subplot_projection(graph)
        ax = fig.add_subplot(111, projection=proj) if proj else fig.add_subplot(111)
        _draw_graph_into_ax(fig, ax, graph, font_scale=font_scale)
        fig.tight_layout()

    buf = io.BytesIO()
    fig.savefig(buf, format=fmt_mpl, dpi=dpi, transparent=transparent, facecolor=fig.get_facecolor())
    plt.close(fig)
    raw = buf.getvalue()

    output_path = payload.get("outputPath")
    if output_path:
        Path(output_path).write_bytes(raw)

    return {
        "format": fmt_mpl,
        "byteSize": len(raw),
        "dpi": dpi,
        "outputPath": output_path,
        "base64": base64.b64encode(raw).decode("ascii"),
    }


def export_workbook_data(payload: dict[str, Any]) -> dict[str, Any]:
    """Export worksheet/workbook columns to CSV, TSV, TXT, JSON, or XLSX."""
    fmt = (payload.get("format") or "csv").lower()
    sheets = payload.get("sheets") or []
    if not sheets:
        raise ValidationError("No sheets provided for data export.")

    output_path = payload.get("outputPath")
    raw_bytes: bytes

    if fmt in {"csv", "tsv", "txt"}:
        delim = "\t" if fmt in {"tsv", "txt"} else ","
        sheet = sheets[0]
        cols = sheet.get("columns") or []
        max_rows = max((len(c.get("values") or []) for c in cols), default=0)
        sbuf = io.StringIO()
        writer = csv.writer(sbuf, delimiter=delim, lineterminator="\n")
        writer.writerow([c.get("name") or f"Col_{i+1}" for i, c in enumerate(cols)])
        if any(c.get("units") for c in cols):
            writer.writerow([f"[{c['units']}]" if c.get("units") else "" for c in cols])
        for r in range(max_rows):
            row = []
            for c in cols:
                vals = c.get("values") or []
                v = vals[r] if r < len(vals) else ""
                row.append("" if v is None else v)
            writer.writerow(row)
        raw_bytes = sbuf.getvalue().encode("utf-8")

    elif fmt == "json":
        raw_bytes = json.dumps({"sheets": sheets}, indent=2).encode("utf-8")

    elif fmt == "xlsx":
        bbuf = io.BytesIO()
        wb = xlsxwriter.Workbook(bbuf, {"in_memory": True})
        header_fmt = wb.add_format({"bold": True, "bg_color": "#E2E8F0", "border": 1})
        for s_idx, sheet in enumerate(sheets):
            name = (sheet.get("name") or f"Sheet{s_idx+1}")[:31]
            ws = wb.add_worksheet(name)
            cols = sheet.get("columns") or []
            for c_idx, col in enumerate(cols):
                ws.write(0, c_idx, col.get("name") or f"Col_{c_idx+1}", header_fmt)
                vals = col.get("values") or []
                for r_idx, v in enumerate(vals, start=1):
                    if v is None:
                        continue
                    if isinstance(v, bool):
                        ws.write_boolean(r_idx, c_idx, v)
                    elif isinstance(v, (int, float)):
                        if math.isfinite(float(v)):
                            ws.write_number(r_idx, c_idx, float(v))
                    else:
                        ws.write_string(r_idx, c_idx, str(v))
        wb.close()
        raw_bytes = bbuf.getvalue()
    else:
        raise ValidationError(f"Unsupported tabular export format '{fmt}'.")

    if output_path:
        Path(output_path).write_bytes(raw_bytes)

    return {
        "format": fmt,
        "byteSize": len(raw_bytes),
        "outputPath": output_path,
        "base64": base64.b64encode(raw_bytes).decode("ascii"),
    }
