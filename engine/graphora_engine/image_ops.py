"""Scientific image inspection, spatial calibration, ROI statistics, and line profiles."""

from __future__ import annotations

import base64
import io
import math
from pathlib import Path
from typing import Any

import numpy as np
from matplotlib.path import Path as MplPath
from PIL import Image

from .validation import ValidationError, safe_json_float, safe_json_list


def _load_image_array(payload: dict[str, Any]) -> tuple[Image.Image, np.ndarray]:
    file_path = payload.get("filePath")
    base64_data = payload.get("base64")
    if file_path:
        p = Path(file_path)
        if not p.exists():
            raise ValidationError(f"Image file not found: {file_path}")
        img = Image.open(p)
    elif base64_data:
        if "," in base64_data and base64_data.startswith("data:"):
            base64_data = base64_data.split(",", 1)[1]
        raw = base64.b64decode(base64_data)
        img = Image.open(io.BytesIO(raw))
    else:
        raise ValidationError("Expected 'filePath' or 'base64' image payload.")

    arr = np.asarray(img)
    if arr.ndim == 2:
        intensity = arr.astype(np.float64)
    elif arr.ndim == 3:
        # Standard ITU-R BT.601 luminance preserving scientific grayscale inspection
        rgb = arr[..., :3].astype(np.float64)
        intensity = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    else:
        raise ValidationError(f"Unsupported image dimensions: {arr.shape}.")
    return img, intensity


def inspect_image(payload: dict[str, Any]) -> dict[str, Any]:
    """Return image metadata, PNG preview data URL, global histogram, and intensity stats."""
    img, intensity = _load_image_array(payload)
    arr = np.asarray(img)
    h, w = intensity.shape
    hist, edges = np.histogram(intensity.ravel(), bins=64)

    # Provide normalized PNG preview for browser display (even for 16-bit TIFF)
    disp = intensity
    dmin, dmax = float(np.min(disp)), float(np.max(disp))
    if img.mode in {"RGB", "RGBA", "L"} and arr.dtype == np.uint8:
        preview_img = img.convert("RGBA")
    else:
        norm = ((disp - dmin) / max(dmax - dmin, 1e-12) * 255.0).clip(0, 255).astype(np.uint8)
        preview_img = Image.fromarray(norm, mode="L").convert("RGBA")

    buf = io.BytesIO()
    preview_img.save(buf, format="PNG")
    preview_b64 = base64.b64encode(buf.getvalue()).decode("ascii")

    return {
        "width": int(w),
        "height": int(h),
        "mode": img.mode,
        "dtype": str(arr.dtype),
        "channels": int(arr.shape[2]) if arr.ndim == 3 else 1,
        "min": safe_json_float(dmin),
        "max": safe_json_float(dmax),
        "mean": safe_json_float(np.mean(intensity)),
        "std": safe_json_float(np.std(intensity)),
        "integratedDensity": safe_json_float(np.sum(intensity)),
        "histogram": {"counts": [int(c) for c in hist], "edges": safe_json_list(edges)},
        "previewDataUrl": f"data:image/png;base64,{preview_b64}",
    }


def analyze_image_roi(payload: dict[str, Any]) -> dict[str, Any]:
    """Compute line profile or calibrated ROI statistics (rectangle, circle, polygon)."""
    _, intensity = _load_image_array(payload)
    h, w = intensity.shape
    pixels_per_unit = float(payload.get("pixelsPerUnit") or 1.0)
    if pixels_per_unit <= 0:
        raise ValidationError("Spatial calibration pixelsPerUnit must be strictly positive.")
    unit_name = payload.get("unitName") or "px"
    roi = payload.get("roi") or {}
    roi_type = (roi.get("type") or "rectangle").lower()

    if roi_type == "line":
        x1 = float(roi.get("x1", 0))
        y1 = float(roi.get("y1", 0))
        x2 = float(roi.get("x2", w - 1))
        y2 = float(roi.get("y2", h - 1))
        pixel_len = math.hypot(x2 - x1, y2 - y1)
        n_samples = max(int(math.ceil(pixel_len)) + 1, 2)
        xs = np.linspace(x1, x2, n_samples)
        ys = np.linspace(y1, y2, n_samples)
        # Bilinear interpolation clamped inside image bounds
        xi = np.clip(xs, 0.0, w - 1.0)
        yi = np.clip(ys, 0.0, h - 1.0)
        x0 = np.floor(xi).astype(int)
        y0 = np.floor(yi).astype(int)
        x1i = np.minimum(x0 + 1, w - 1)
        y1i = np.minimum(y0 + 1, h - 1)
        wx = xi - x0
        wy = yi - y0
        vals = (
            (1 - wx) * (1 - wy) * intensity[y0, x0]
            + wx * (1 - wy) * intensity[y0, x1i]
            + (1 - wx) * wy * intensity[y1i, x0]
            + wx * wy * intensity[y1i, x1i]
        )
        dist_px = np.linspace(0.0, pixel_len, n_samples)
        dist_cal = dist_px / pixels_per_unit
        return {
            "roiType": "line",
            "unitName": unit_name,
            "pixelsPerUnit": pixels_per_unit,
            "lengthPx": safe_json_float(pixel_len),
            "lengthCalibrated": safe_json_float(pixel_len / pixels_per_unit),
            "distance": safe_json_list(dist_cal),
            "distancePx": safe_json_list(dist_px),
            "intensity": safe_json_list(vals),
            "min": safe_json_float(np.min(vals)),
            "max": safe_json_float(np.max(vals)),
            "mean": safe_json_float(np.mean(vals)),
            "std": safe_json_float(np.std(vals, ddof=1)) if vals.size > 1 else 0.0,
        }

    yy, xx = np.mgrid[0:h, 0:w]
    if roi_type == "rectangle":
        rx = float(roi.get("x", 0))
        ry = float(roi.get("y", 0))
        rw = float(roi.get("width", w))
        rh = float(roi.get("height", h))
        mask = (xx >= rx) & (xx < rx + rw) & (yy >= ry) & (yy < ry + rh)
    elif roi_type == "circle":
        cx = float(roi.get("cx", w / 2))
        cy = float(roi.get("cy", h / 2))
        r = float(roi.get("radius", min(w, h) / 4))
        mask = ((xx - cx) ** 2 + (yy - cy) ** 2) <= (r ** 2)
    elif roi_type == "polygon":
        pts = roi.get("points") or []
        if len(pts) < 3:
            raise ValidationError("Polygon ROI requires at least 3 vertices.")
        path = MplPath(np.asarray(pts, dtype=np.float64))
        grid = np.column_stack([xx.ravel(), yy.ravel()])
        mask = path.contains_points(grid).reshape(h, w)
    else:
        raise ValidationError(f"Unsupported ROI type '{roi_type}'.")

    sel = intensity[mask]
    if sel.size == 0:
        raise ValidationError("Selected ROI contains zero pixels inside image bounds.")

    px_count = int(sel.size)
    area_cal = px_count / (pixels_per_unit ** 2)
    return {
        "roiType": roi_type,
        "unitName": unit_name,
        "pixelsPerUnit": pixels_per_unit,
        "pixelCount": px_count,
        "calibratedArea": safe_json_float(area_cal),
        "areaUnit": f"{unit_name}^2" if unit_name != "px" else "px^2",
        "min": safe_json_float(np.min(sel)),
        "max": safe_json_float(np.max(sel)),
        "mean": safe_json_float(np.mean(sel)),
        "std": safe_json_float(np.std(sel, ddof=1)) if sel.size > 1 else 0.0,
        "integratedDensity": safe_json_float(np.sum(sel)),
    }


def process_image(payload: dict[str, Any]) -> dict[str, Any]:
    """Perform non-destructive image processing (grayscale, rotate, crop, resize, threshold, blur)."""
    from PIL import ImageFilter

    img, intensity = _load_image_array(payload)
    op = (payload.get("operation") or "grayscale").lower()

    if op == "grayscale":
        out = img.convert("L")
    elif op == "rotate":
        angle = float(payload.get("angle") or 90.0)
        out = img.rotate(angle, expand=True)
    elif op == "crop":
        x = max(0, int(payload.get("x") or 0))
        y = max(0, int(payload.get("y") or 0))
        w = max(1, int(payload.get("width") or img.width))
        h = max(1, int(payload.get("height") or img.height))
        out = img.crop((x, y, min(img.width, x + w), min(img.height, y + h)))
    elif op == "resize":
        w = max(2, min(int(payload.get("width") or img.width), 4096))
        h = max(2, min(int(payload.get("height") or img.height), 4096))
        out = img.resize((w, h), Image.Resampling.BICUBIC)
    elif op == "threshold":
        thresh = float(payload.get("threshold") or np.mean(intensity))
        mask = (intensity >= thresh).astype(np.uint8) * 255
        out = Image.fromarray(mask, mode="L")
    elif op == "gaussian_blur":
        radius = max(0.5, float(payload.get("radius") or 1.5))
        out = img.convert("RGB").filter(ImageFilter.GaussianBlur(radius=radius))
    else:
        raise ValidationError(f"Unsupported image processing operation '{op}'.")

    buf = io.BytesIO()
    out.save(buf, format="PNG")
    out_b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    meta = inspect_image({"base64": out_b64})
    return {**meta, "sourceBase64": out_b64, "operation": op}
