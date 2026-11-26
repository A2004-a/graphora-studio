"""Publication-quality graph/figure export (SVG, PDF, PNG, JPEG, TIFF) and tabular export."""

from __future__ import annotations

import base64
import csv
import io
import json
import math
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
from matplotlib import patches, pyplot as plt
from matplotlib import ticker
from mpl_toolkits.mplot3d import Axes3D  # noqa: F401
import numpy as np
from scipy import signal as sp_signal, stats as sp_stats
import xlsxwriter

from .validation import ValidationError


_MARKER_MAP = {
    "circle": "o",
    "square": "s",
    "triangle": "^",
    "diamond": "D",
    "cross": "x",
    "plus": "+",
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
    "coolwarm": "coolwarm",
    "grayscale": "gray",
}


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
                xg, yg = np.meshgrid(xs, ys)
                surf = ax.plot_surface(xg, yg, filled, cmap=cmap_name, edgecolor="none", antialiased=True)
                view3d = graph.get("view3d") or {}
                ax.view_init(elev=float(view3d.get("pitch", 28)), azim=float(view3d.get("yaw", 38)))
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

    def _clean_pairs(curve: dict[str, Any]) -> tuple[list[Any], np.ndarray, np.ndarray, np.ndarray | None, np.ndarray | None, np.ndarray | None]:
        x_raw = curve.get("x") or []
        y_raw = curve.get("y") or []
        z_raw = curve.get("z")
        xe_raw = curve.get("xError")
        ye_raw = curve.get("yError")
        x_lbls: list[Any] = []
        xs_list: list[float] = []
        ys_list: list[float] = []
        zs_list: list[float] = []
        xe_list: list[float] = []
        ye_list: list[float] = []
        for idx, (xv, yv) in enumerate(zip(x_raw, y_raw)):
            try:
                fy = float(yv)
            except (TypeError, ValueError):
                continue
            if not math.isfinite(fy):
                continue
            try:
                fx = float(xv)
                if not math.isfinite(fx):
                    fx = float(idx)
            except (TypeError, ValueError):
                fx = float(idx)
            x_lbls.append(xv if xv is not None else idx + 1)
            xs_list.append(fx)
            ys_list.append(fy)
            if z_raw and idx < len(z_raw):
                try:
                    zs_list.append(float(z_raw[idx]))
                except (TypeError, ValueError):
                    zs_list.append(0.0)
            if xe_raw and idx < len(xe_raw):
                try:
                    xe_list.append(abs(float(xe_raw[idx] or 0.0)))
                except (TypeError, ValueError):
                    xe_list.append(0.0)
            if ye_raw and idx < len(ye_raw):
                try:
                    ye_list.append(abs(float(ye_raw[idx] or 0.0)))
                except (TypeError, ValueError):
                    ye_list.append(0.0)
        return (
            x_lbls,
            np.asarray(xs_list, dtype=np.float64),
            np.asarray(ys_list, dtype=np.float64),
            np.asarray(zs_list, dtype=np.float64) if zs_list and len(zs_list) == len(ys_list) else None,
            np.asarray(xe_list, dtype=np.float64) if xe_list and len(xe_list) == len(ys_list) else None,
            np.asarray(ye_list, dtype=np.float64) if ye_list and len(ye_list) == len(ys_list) else None,
        )

    # Specialized global chart types (3D, Polar/Radar, Pie/Doughnut, Ternary, Spectrogram, Box/Violin)
    if chart_global in {"scatter3d", "line3d"}:
        for curve in curves:
            _, xs, ys, zs, _, _ = _clean_pairs(curve)
            if xs.size == 0:
                continue
            z_vals = zs if zs is not None else np.arange(xs.size, dtype=np.float64)
            color = curve.get("color") or "#1d4ed8"
            label = curve.get("name") or "Series"
            if chart_global == "line3d":
                ax.plot(xs, ys, z_vals, color=color, linewidth=float(curve.get("lineWidth") or 1.8), label=label)
            else:
                ax.scatter(xs, ys, z_vals, color=color, s=float(curve.get("symbolSize") or 5) ** 2, label=label)
        view3d = graph.get("view3d") or {}
        ax.view_init(elev=float(view3d.get("pitch", 28)), azim=float(view3d.get("yaw", 38)))
        ax.set_xlabel(str(x_axis.get("title") or "X"), fontsize=base_fs)
        ax.set_ylabel(str(y_axis.get("title") or "Y"), fontsize=base_fs)
        if graph.get("title"):
            ax.set_title(str(graph["title"]), fontsize=base_fs * 1.15, fontweight="bold", pad=10)
        if style.get("showLegend", True) and curves:
            ax.legend(fontsize=base_fs * 0.85)
        return

    if chart_global in {"polar", "radar", "rose"}:
        if chart_global == "rose":
            for curve in curves:
                _, xs, ys, _, _, _ = _clean_pairs(curve)
                if xs.size == 0:
                    continue
                is_rad = float(np.nanmax(np.abs(xs))) <= (2 * np.pi + 0.15)
                rad = np.mod(xs if is_rad else np.deg2rad(xs), 2 * np.pi)
                n_bins = 16
                hist, edges = np.histogram(rad, bins=n_bins, range=(0.0, 2 * np.pi), weights=np.maximum(ys, 0.0))
                centers = 0.5 * (edges[:-1] + edges[1:])
                color = curve.get("color") or "#1d4ed8"
                ax.bar(centers, hist, width=(2 * np.pi / n_bins) * 0.88, color=color, alpha=0.6, edgecolor=color, label=curve.get("name") or "Series")
        else:
            for curve in curves:
                _, xs, ys, _, _, _ = _clean_pairs(curve)
                if ys.size == 0:
                    continue
                color = curve.get("color") or "#1d4ed8"
                lw = float(curve.get("lineWidth") or 1.8)
                label = curve.get("name") or "Series"
                if chart_global == "radar":
                    thetas = np.linspace(0, 2 * np.pi, ys.size, endpoint=False)
                    ax.plot(np.append(thetas, thetas[0]), np.append(np.abs(ys), abs(ys[0])), color=color, linewidth=lw, label=label)
                    ax.fill(thetas, np.abs(ys), color=color, alpha=0.18)
                else:
                    ax.plot(np.deg2rad(xs), np.abs(ys), color=color, linewidth=lw, label=label)
        if graph.get("title"):
            ax.set_title(str(graph["title"]), fontsize=base_fs * 1.15, fontweight="bold", pad=12)
        if style.get("showLegend", True) and curves:
            ax.legend(fontsize=base_fs * 0.85, loc="upper right")
        return

    if chart_global in {"pie", "doughnut"}:
        if curves:
            x_lbls, _, ys, _, _, _ = _clean_pairs(curves[0])
            vals = np.maximum(ys, 0.0)
            if vals.size and np.sum(vals) > 0:
                wedge = {"width": 0.45, "edgecolor": "white", "linewidth": 2} if chart_global == "doughnut" else {"edgecolor": "white", "linewidth": 2}
                ax.pie(vals, labels=[str(x) for x in x_lbls], autopct="%1.1f%%", startangle=90, wedgeprops=wedge)
        ax.set_aspect("equal")
        if graph.get("title"):
            ax.set_title(str(graph["title"]), fontsize=base_fs * 1.15, fontweight="bold", pad=10)
        return

    if chart_global == "ternary":
        tri = np.array([[0.0, 0.0], [1.0, 0.0], [0.5, math.sqrt(3.0) / 2.0], [0.0, 0.0]])
        ax.plot(tri[:, 0], tri[:, 1], color="#334155", linewidth=1.3)
        for curve in curves:
            _, xs, ys, zs, _, _ = _clean_pairs(curve)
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
            ax.set_title(str(graph["title"]), fontsize=base_fs * 1.15, fontweight="bold", pad=10)
        return

    if chart_global == "spectrogram" and curves:
        _, xs, ys, _, _, _ = _clean_pairs(curves[0])
        if ys.size >= 8:
            nperseg = min(64, max(8, ys.size // 4))
            dx = float(np.median(np.diff(np.sort(xs)))) if xs.size > 1 else 1.0
            fs = 1.0 / dx if dx > 0 else 1.0
            f_arr, t_arr, sxx = sp_signal.spectrogram(ys, fs=fs, nperseg=nperseg, noverlap=nperseg // 2)
            mesh = ax.pcolormesh(t_arr, f_arr, 10.0 * np.log10(np.maximum(sxx, 1e-18)), shading="auto", cmap="viridis")
            fig.colorbar(mesh, ax=ax, label="dB", pad=0.04)
        ax.set_xlabel(str(x_axis.get("title") or "Time"), fontsize=base_fs)
        ax.set_ylabel("Frequency (Hz)", fontsize=base_fs)
        if graph.get("title"):
            ax.set_title(str(graph["title"]), fontsize=base_fs * 1.15, fontweight="bold", pad=10)
        return

    if chart_global in {"box", "violin"}:
        data_cols = []
        labels = []
        colors = []
        for curve in curves:
            _, _, ys, _, _, _ = _clean_pairs(curve)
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
                for body, col in zip(vp["bodies"], colors):
                    body.set_facecolor(col)
                    body.set_alpha(0.45)
                ax.set_xticks(np.arange(1, len(labels) + 1))
                ax.set_xticklabels(labels)
        ax.set_ylabel(str(y_axis.get("title") or "Value"), fontsize=base_fs)
        if graph.get("title"):
            ax.set_title(str(graph["title"]), fontsize=base_fs * 1.15, fontweight="bold", pad=10)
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
        x_lbls, xs, ys, zs, xerr, yerr = _clean_pairs(curve)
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
        label = curve.get("name") or "Series"

        if chart_type == "stacked_bar":
            idx = np.arange(ys.size)
            if pos_stack is None or pos_stack.size != ys.size:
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
            target_ax.scatter(xs, ys, color=color, s=ms ** 2, marker=marker or "o", alpha=alpha, label=label, zorder=3)
            if yerr is not None or xerr is not None:
                target_ax.errorbar(xs, ys, yerr=yerr, xerr=xerr, fmt="none", ecolor=color, elinewidth=1.1, capsize=3, alpha=alpha)
        elif chart_type == "area":
            target_ax.plot(xs, ys, color=color, linewidth=lw, linestyle=ls, alpha=alpha, label=label)
            target_ax.fill_between(xs, ys, color=color, alpha=min(alpha * 0.25, 0.5))
        elif chart_type == "stem":
            target_ax.stem(xs, ys, label=label)
        elif chart_type == "step":
            target_ax.step(xs, ys, where="mid", color=color, linewidth=lw, alpha=alpha, label=label)
        else:
            if yerr is not None or xerr is not None:
                target_ax.errorbar(
                    xs,
                    ys,
                    yerr=yerr,
                    xerr=xerr,
                    color=color,
                    linewidth=lw,
                    linestyle=ls,
                    marker=marker or None,
                    markersize=ms,
                    capsize=float(curve.get("errorCapSize") or 3.0),
                    alpha=alpha,
                    label=label,
                )
            else:
                target_ax.plot(
                    xs,
                    ys,
                    color=color,
                    linewidth=lw,
                    linestyle=ls,
                    marker=marker or None,
                    markersize=ms,
                    alpha=alpha,
                    label=label,
                )

    # Axis scales & limits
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

    x_title = x_axis.get("title") or ("Value" if chart_global in {"ecdf", "density"} else "X")
    if x_axis.get("units"):
        x_title = f"{x_title} ({x_axis['units']})"
    y_title = y_axis.get("title") or ("CDF" if chart_global == "ecdf" else ("Density" if chart_global == "density" else "Y"))
    if y_axis.get("units"):
        y_title = f"{y_title} ({y_axis['units']})"

    ax.set_xlabel(x_title, fontsize=base_fs)
    ax.set_ylabel(y_title, fontsize=base_fs)

    if ax_right is not None and isinstance(y_axis_right, dict):
        if (y_axis_right.get("scale") or "linear").lower() == "log":
            ax_right.set_yscale("log")
        if not y_axis_right.get("autoRange", True) and y_axis_right.get("min") is not None and y_axis_right.get("max") is not None:
            ax_right.set_ylim(float(y_axis_right["min"]), float(y_axis_right["max"]))
        if y_axis_right.get("reversed"):
            ax_right.invert_yaxis()
        rt = y_axis_right.get("title") or "Secondary Y"
        if y_axis_right.get("units"):
            rt = f"{rt} ({y_axis_right['units']})"
        ax_right.set_ylabel(rt, fontsize=base_fs)
        ax_right.tick_params(labelsize=base_fs * 0.9, direction="in")

    if graph.get("title"):
        ax.set_title(str(graph["title"]), fontsize=base_fs * 1.15, fontweight="bold", pad=10)

    if x_axis.get("gridlines", True) or y_axis.get("gridlines", True):
        ax.grid(True, which="major", linestyle="--", linewidth=0.6, alpha=0.35)
    if x_axis.get("minorTicks") or y_axis.get("minorTicks") or x_axis.get("minorGridlines") or y_axis.get("minorGridlines"):
        ax.minorticks_on()
        if x_axis.get("minorGridlines") or y_axis.get("minorGridlines"):
            ax.grid(True, which="minor", linestyle=":", linewidth=0.5, alpha=0.35)
    rot = float(x_axis.get("tickRotation") or 0)
    if abs(rot) > 0:
        ax.tick_params(axis="x", labelrotation=rot)
    ax.tick_params(labelsize=base_fs * 0.9, direction="in", top=True, right=ax_right is None)

    # Annotations & reference lines
    for ann in graph.get("annotations") or []:
        atype = ann.get("type")
        col = ann.get("color") or "#dc2626"
        if atype == "hline" and ann.get("y") is not None:
            ax.axhline(float(ann["y"]), color=col, linestyle="--", linewidth=1.2)
        elif atype == "vline" and ann.get("x") is not None:
            ax.axvline(float(ann["x"]), color=col, linestyle="--", linewidth=1.2)
        elif atype == "text" and ann.get("text"):
            ax.text(
                float(ann.get("x", 0.5)),
                float(ann.get("y", 0.5)),
                str(ann["text"]),
                fontsize=base_fs * 0.9,
                color=ann.get("color") or "#111827",
                transform=ax.transAxes if ann.get("normalized") else ax.transData,
            )
        elif atype == "arrow" and ann.get("x2") is not None and ann.get("y2") is not None:
            ax.annotate(
                "",
                xy=(float(ann["x2"]), float(ann["y2"])),
                xytext=(float(ann.get("x", 0)), float(ann.get("y", 0))),
                xycoords="axes fraction" if ann.get("normalized") else "data",
                textcoords="axes fraction" if ann.get("normalized") else "data",
                arrowprops={"arrowstyle": "-|>", "color": col, "lw": float(ann.get("lineWidth") or 1.4)},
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
                facecolor=ann.get("fillColor") or "none",
                alpha=0.25 if ann.get("fillColor") else 1.0,
                transform=ax.transAxes if ann.get("normalized") else ax.transData,
            )
            ax.add_patch(rect)
        elif atype == "circle" and ann.get("x2") is not None:
            rad = abs(float(ann["x2"]) - float(ann.get("x", 0)))
            circ = patches.Circle(
                (float(ann.get("x", 0)), float(ann.get("y", 0))),
                max(rad, 1e-6),
                linewidth=float(ann.get("lineWidth") or 1.2),
                edgecolor=col,
                facecolor=ann.get("fillColor") or "none",
                alpha=0.25 if ann.get("fillColor") else 1.0,
            )
            ax.add_patch(circ)
        elif atype == "band":
            fill = ann.get("fillColor") or col
            if ann.get("x2") is not None and ann.get("y2") is None:
                ax.axvspan(float(ann.get("x", 0)), float(ann["x2"]), color=fill, alpha=0.16)
            elif ann.get("y2") is not None:
                ax.axhspan(float(ann.get("y", 0)), float(ann["y2"]), color=fill, alpha=0.16)

    if style.get("showLegend", True) and curves:
        h1, l1 = ax.get_legend_handles_labels()
        if ax_right is not None:
            h2, l2 = ax_right.get_legend_handles_labels()
            h1, l1 = h1 + h2, l1 + l2
        if h1:
            ax.legend(h1, l1, frameon=True, fontsize=base_fs * 0.85, framealpha=0.9)


def _render_graph_into_ax(ax: plt.Axes, graph: dict[str, Any], font_scale: float = 1.0) -> None:
    _draw_graph_into_ax(ax.figure, ax, graph, font_scale=font_scale)


def export_graph_or_figure(payload: dict[str, Any]) -> dict[str, Any]:
    """Render a Graph or multi-panel Figure into SVG, PDF, PNG, JPEG, or TIFF."""
    fmt = (payload.get("format") or "svg").lower()
    if fmt not in {"svg", "pdf", "png", "jpg", "jpeg", "tiff", "tif"}:
        raise ValidationError(f"Unsupported graph export format '{fmt}'.")
    fmt_mpl = "jpeg" if fmt == "jpg" else ("tiff" if fmt == "tif" else fmt)

    width_in = max(2.0, float(payload.get("widthInches") or 7.0))
    height_in = max(2.0, float(payload.get("heightInches") or 4.8))
    dpi = max(72, min(int(payload.get("dpi") or 300), 1200))
    font_scale = float(payload.get("fontScale") or 1.0)
    transparent = bool(payload.get("transparent", False))
    bg_color = payload.get("backgroundColor") or "#ffffff"

    fig = plt.figure(figsize=(width_in, height_in), dpi=dpi, facecolor="none" if transparent else bg_color)

    figure_doc = payload.get("figure")
    if figure_doc:
        items = figure_doc.get("items") or []
        graphs_by_id = payload.get("graphsById") or {}
        canvas_w = max(float(figure_doc.get("width") or 1000.0), 1.0)
        canvas_h = max(float(figure_doc.get("height") or 700.0), 1.0)
        for item in items:
            itype = item.get("type")
            left = float(item.get("x", 0)) / canvas_w
            width = float(item.get("width", 400)) / canvas_w
            height = float(item.get("height", 300)) / canvas_h
            bottom = 1.0 - (float(item.get("y", 0)) + float(item.get("height", 300))) / canvas_h
            if itype == "graph":
                g = graphs_by_id.get(item.get("graphId")) or item.get("graphSnapshot")
                if g:
                    proj = get_subplot_projection(g)
                    rect = [max(0.06, left + 0.06), max(0.08, bottom + 0.07), max(0.1, width - 0.09), max(0.1, height - 0.11)]
                    ax = fig.add_axes(rect, projection=proj) if proj else fig.add_axes(rect)
                    _draw_graph_into_ax(fig, ax, g, font_scale=font_scale)
            elif itype == "label" and item.get("text"):
                fig.text(left + 0.01, bottom + height - 0.02, str(item["text"]), fontsize=12 * font_scale, fontweight="bold")
            elif itype == "text" and item.get("text"):
                fig.text(left + 0.01, bottom + height * 0.5, str(item["text"]), fontsize=10 * font_scale)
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
