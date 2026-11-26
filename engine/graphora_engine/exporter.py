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
from matplotlib import pyplot as plt
from matplotlib import ticker
import numpy as np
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


def _render_graph_into_ax(ax: plt.Axes, graph: dict[str, Any], font_scale: float = 1.0) -> None:
    style = graph.get("style") or {}
    x_axis = graph.get("xAxis") or {}
    y_axis = graph.get("yAxis") or {}

    plot_bg = style.get("plotBackground") or "#ffffff"
    ax.set_facecolor(plot_bg)

    curves = graph.get("curves") or []
    for curve in curves:
        if not curve.get("visible", True):
            continue
        x_raw = curve.get("x") or []
        y_raw = curve.get("y") or []
        pairs = [
            (xv, yv, i)
            for i, (xv, yv) in enumerate(zip(x_raw, y_raw))
            if xv is not None and yv is not None
        ]
        if not pairs:
            continue

        chart_type = (curve.get("chartType") or graph.get("chartType") or "line").lower()
        color = curve.get("color") or "#1d4ed8"
        lw = float(curve.get("lineWidth") or 1.8)
        alpha = float(curve.get("opacity") or 1.0)
        ls = _LINE_STYLE_MAP.get(curve.get("linePattern") or "solid", "-")
        marker = _MARKER_MAP.get(curve.get("symbol") or ("o" if "scatter" in chart_type or "symbol" in chart_type else "none"), "o")
        ms = float(curve.get("symbolSize") or 5.5)
        label = curve.get("name") or "Series"

        if chart_type in {"bar", "column", "horizontal_bar", "stacked_bar"}:
            xs_lbl = [p[0] for p in pairs]
            ys = [float(p[1]) for p in pairs]
            idx = np.arange(len(xs_lbl))
            if chart_type == "horizontal_bar":
                ax.barh(idx, ys, color=color, alpha=alpha, label=label)
                ax.set_yticks(idx)
                ax.set_yticklabels([str(v) for v in xs_lbl])
            else:
                ax.bar(idx, ys, color=color, alpha=alpha, label=label)
                ax.set_xticks(idx)
                ax.set_xticklabels([str(v) for v in xs_lbl])
            continue

        if chart_type == "histogram":
            vals = [float(p[1]) for p in pairs]
            bins = int(curve.get("bins") or 15)
            ax.hist(vals, bins=bins, color=color, alpha=max(0.25, alpha * 0.75), edgecolor="#1e293b", label=label)
            continue

        xs = np.array([float(p[0]) for p in pairs], dtype=np.float64)
        ys = np.array([float(p[1]) for p in pairs], dtype=np.float64)

        x_err_raw = curve.get("xError")
        y_err_raw = curve.get("yError")
        yerr = None
        if y_err_raw:
            yerr = np.array([float(y_err_raw[p[2]] or 0.0) for p in pairs], dtype=np.float64)
        xerr = None
        if x_err_raw:
            xerr = np.array([float(x_err_raw[p[2]] or 0.0) for p in pairs], dtype=np.float64)

        if chart_type == "scatter":
            ax.scatter(xs, ys, color=color, s=ms ** 2, marker=marker or "o", alpha=alpha, label=label, zorder=3)
            if yerr is not None or xerr is not None:
                ax.errorbar(xs, ys, yerr=yerr, xerr=xerr, fmt="none", ecolor=color, elinewidth=1.1, capsize=3, alpha=alpha)
        elif chart_type == "area":
            ax.plot(xs, ys, color=color, linewidth=lw, linestyle=ls, alpha=alpha, label=label)
            ax.fill_between(xs, ys, color=color, alpha=min(alpha * 0.25, 0.5))
        elif chart_type == "stem":
            ax.stem(xs, ys, label=label)
        elif chart_type == "step":
            ax.step(xs, ys, where="mid", color=color, linewidth=lw, alpha=alpha, label=label)
        else:
            if yerr is not None or xerr is not None:
                ax.errorbar(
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
                ax.plot(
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

    x_title = x_axis.get("title") or "X"
    if x_axis.get("units"):
        x_title = f"{x_title} ({x_axis['units']})"
    y_title = y_axis.get("title") or "Y"
    if y_axis.get("units"):
        y_title = f"{y_title} ({y_axis['units']})"

    base_fs = float(style.get("fontSize") or 11.0) * font_scale
    ax.set_xlabel(x_title, fontsize=base_fs)
    ax.set_ylabel(y_title, fontsize=base_fs)
    if graph.get("title"):
        ax.set_title(str(graph["title"]), fontsize=base_fs * 1.15, fontweight="bold", pad=10)

    if x_axis.get("gridlines", True) or y_axis.get("gridlines", True):
        ax.grid(True, which="major", linestyle="--", linewidth=0.6, alpha=0.35)
    if x_axis.get("minorTicks") or y_axis.get("minorTicks"):
        ax.minorticks_on()
    ax.tick_params(labelsize=base_fs * 0.9, direction="in", top=True, right=True)

    # Annotations & reference lines
    for ann in graph.get("annotations") or []:
        atype = ann.get("type")
        if atype == "hline" and ann.get("y") is not None:
            ax.axhline(float(ann["y"]), color=ann.get("color") or "#dc2626", linestyle="--", linewidth=1.2)
        elif atype == "vline" and ann.get("x") is not None:
            ax.axvline(float(ann["x"]), color=ann.get("color") or "#dc2626", linestyle="--", linewidth=1.2)
        elif atype == "text" and ann.get("text"):
            ax.text(
                float(ann.get("x", 0.5)),
                float(ann.get("y", 0.5)),
                str(ann["text"]),
                fontsize=base_fs * 0.9,
                color=ann.get("color") or "#111827",
                transform=ax.transAxes if ann.get("normalized") else ax.transData,
            )

    if style.get("showLegend", True) and any(c.get("visible", True) for c in curves):
        ax.legend(frameon=True, fontsize=base_fs * 0.85, framealpha=0.9)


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
                    ax = fig.add_axes([max(0.06, left + 0.06), max(0.08, bottom + 0.07), max(0.1, width - 0.09), max(0.1, height - 0.11)])
                    _render_graph_into_ax(ax, g, font_scale=font_scale)
            elif itype == "label" and item.get("text"):
                fig.text(left + 0.01, bottom + height - 0.02, str(item["text"]), fontsize=12 * font_scale, fontweight="bold")
            elif itype == "text" and item.get("text"):
                fig.text(left + 0.01, bottom + height * 0.5, str(item["text"]), fontsize=10 * font_scale)
    else:
        graph = payload.get("graph") or {}
        ax = fig.add_subplot(111)
        _render_graph_into_ax(ax, graph, font_scale=font_scale)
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
