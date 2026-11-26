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
from scipy import ndimage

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


def _compute_otsu_threshold(intensity: np.ndarray) -> float:
    gray = np.clip(intensity, 0, 255).astype(np.uint8)
    hist, _ = np.histogram(gray.ravel(), bins=256, range=(0, 256))
    total = gray.size
    sum_total = float(np.dot(np.arange(256), hist))
    sum_b = 0.0
    w_b = 0.0
    best_var = -1.0
    best_ts: list[int] = [127]
    for tv in range(256):
        w_b += hist[tv]
        if w_b == 0:
            continue
        w_f = total - w_b
        if w_f == 0:
            break
        sum_b += tv * hist[tv]
        vb = w_b * w_f * ((sum_b / w_b) - ((sum_total - sum_b) / w_f)) ** 2
        if vb > best_var + 1e-12:
            best_var = vb
            best_ts = [tv]
        elif abs(vb - best_var) <= 1e-12:
            best_ts.append(tv)
    return float(0.5 * (best_ts[0] + best_ts[-1]))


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
    elif op == "median":
        k_size = max(3, min(int(payload.get("kernelSize") or 3), 11))
        arr = np.asarray(img.convert("RGB"))
        med_arr = np.stack([ndimage.median_filter(arr[:, :, ch], size=k_size) for ch in range(3)], axis=2)
        out = Image.fromarray(med_arr.astype(np.uint8), mode="RGB")
    elif op == "sobel":
        gx = ndimage.sobel(intensity.astype(np.float64), axis=1)
        gy = ndimage.sobel(intensity.astype(np.float64), axis=0)
        mag = np.hypot(gx, gy)
        norm = (mag / max(float(np.max(mag)), 1e-9)) * 255.0
        out = Image.fromarray(np.clip(norm, 0, 255).astype(np.uint8), mode="L").convert("RGB")
    elif op == "canny":
        smooth = ndimage.gaussian_filter(intensity.astype(np.float64), sigma=1.2)
        gx = ndimage.sobel(smooth, axis=1)
        gy = ndimage.sobel(smooth, axis=0)
        mag = np.hypot(gx, gy)
        max_m = max(float(np.max(mag)), 1e-9)
        strong = mag >= 0.28 * max_m
        weak = (mag >= 0.12 * max_m) & ~strong
        labels, _ = ndimage.label(strong | weak)
        keep = np.unique(labels[strong])
        edge_mask = (np.isin(labels, keep) & (labels > 0)).astype(np.uint8) * 255
        out = Image.fromarray(edge_mask, mode="L").convert("RGB")
    elif op == "otsu":
        thresh = _compute_otsu_threshold(intensity)
        mask = (intensity > thresh).astype(np.uint8) * 255
        out = Image.fromarray(mask, mode="L").convert("RGB")
    elif op == "contrast_stretch":
        arr = np.asarray(img.convert("RGB"), dtype=np.float64)
        p_lo, p_hi = float(np.percentile(arr, 2.0)), float(np.percentile(arr, 98.0))
        stretched = np.clip((arr - p_lo) / max(p_hi - p_lo, 1e-9), 0.0, 1.0) * 255.0
        out = Image.fromarray(stretched.astype(np.uint8), mode="RGB")
    elif op == "background_subtract":
        sigma_bg = max(4.0, min(float(payload.get("sigma") or 16.0), 45.0))
        gray = intensity.astype(np.float64)
        bg = ndimage.gaussian_filter(gray, sigma=sigma_bg)
        sub = np.clip(gray - bg, 0, None)
        norm_sub = (sub / max(float(np.max(sub)), 1e-9)) * 255.0
        out = Image.fromarray(norm_sub.astype(np.uint8), mode="L").convert("RGB")
    else:
        raise ValidationError(f"Unsupported image processing operation '{op}'.")

    buf = io.BytesIO()
    out.save(buf, format="PNG")
    out_b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    meta = inspect_image({"base64": out_b64})
    return {**meta, "sourceBase64": out_b64, "operation": op}


def detect_image_particles(payload: dict[str, Any]) -> dict[str, Any]:
    """Segment bright features via Otsu or explicit threshold and report particle centroids & areas."""
    from PIL import ImageDraw

    img, intensity = _load_image_array(payload)
    min_area = max(1, int(payload.get("minAreaPx") or 4))
    ppu = float(payload.get("pixelsPerUnit") or 1.0)
    unit_name = str(payload.get("unitName") or "px")

    if payload.get("threshold") is not None:
        thresh = float(payload["threshold"])
        binary = intensity >= thresh
    else:
        thresh = _compute_otsu_threshold(intensity)
        binary = intensity > thresh
    labeled, num_features = ndimage.label(binary, structure=np.ones((3, 3), dtype=int))
    particles: list[dict[str, Any]] = []
    annotated = img.convert("RGB")
    draw = ImageDraw.Draw(annotated)

    slices = ndimage.find_objects(labeled)
    for idx, sl in enumerate(slices, start=1):
        if sl is None:
            continue
        sub_mask = labeled[sl] == idx
        area_px = int(np.count_nonzero(sub_mask))
        if area_px < min_area:
            continue
        ys, xs = np.nonzero(sub_mask)
        cy = float(sl[0].start + np.mean(ys))
        cx = float(sl[1].start + np.mean(xs))
        mean_int = float(np.mean(intensity[sl][sub_mask]))
        area_cal = area_px / max(ppu * ppu, 1e-12)
        particles.append(
            {
                "id": len(particles) + 1,
                "areaPx": area_px,
                "areaCalibrated": safe_json_float(area_cal),
                "meanIntensity": safe_json_float(mean_int),
                "centroidX": safe_json_float(cx),
                "centroidY": safe_json_float(cy),
                "calibratedX": safe_json_float(cx / max(ppu, 1e-12)),
                "calibratedY": safe_json_float(cy / max(ppu, 1e-12)),
            }
        )
        draw.rectangle([sl[1].start, sl[0].start, sl[1].stop, sl[0].stop], outline="#22c55e", width=1)
        draw.ellipse([cx - 2, cy - 2, cx + 2, cy + 2], fill="#ef4444")

    buf = io.BytesIO()
    annotated.save(buf, format="PNG")
    out_b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return {
        "thresholdUsed": safe_json_float(thresh),
        "particleCount": len(particles),
        "totalCountRaw": int(num_features),
        "unitName": unit_name,
        "particles": particles[:500],
        "previewDataUrl": f"data:image/png;base64,{out_b64}",
    }


def auto_digitize_curve(payload: dict[str, Any]) -> dict[str, Any]:
    """Scan a calibrated plot pixel region to automatically extract darkest curve coordinates."""
    img, intensity = _load_image_array(payload)
    h, w = intensity.shape
    p1 = payload.get("p1")  # pixelX, pixelY for x1
    p2 = payload.get("p2")  # pixelX, pixelY for x2
    p3 = payload.get("p3")  # pixelX, pixelY for y1
    p4 = payload.get("p4")  # pixelX, pixelY for y2
    if not (p1 and p2 and p3 and p4):
        raise ValidationError("Auto-digitizer requires 4 axis calibration points (X1, X2, Y1, Y2).")

    x1_px, x2_px = float(p1["px"]), float(p2["px"])
    y1_px, y2_px = float(p3["py"]), float(p4["py"])
    x1_d, x2_d = float(payload["x1Data"]), float(payload["x2Data"])
    y1_d, y2_d = float(payload["y1Data"]), float(payload["y2Data"])
    if abs(x2_px - x1_px) < 5 or abs(y2_px - y1_px) < 5:
        raise ValidationError("Axis calibration span must exceed 5 pixels.")

    col_lo = max(0, int(min(x1_px, x2_px)) + 2)
    col_hi = min(w - 1, int(max(x1_px, x2_px)) - 2)
    row_lo = max(0, int(min(y1_px, y2_px)) + 2)
    row_hi = min(h - 1, int(max(y1_px, y2_px)) - 2)
    if col_hi <= col_lo or row_hi <= row_lo:
        raise ValidationError("Calibrated scan region is empty.")

    n_samples = max(10, min(int(payload.get("samples") or 60), 300))
    cols_to_scan = np.unique(np.linspace(col_lo, col_hi, n_samples, dtype=int))
    extracted: list[dict[str, float]] = []

    dark_polarity = bool(payload.get("darkCurve", True))
    for cx in cols_to_scan:
        slice_vals = intensity[row_lo : row_hi + 1, int(cx)]
        best_offset = int(np.argmin(slice_vals) if dark_polarity else np.argmax(slice_vals))
        py = float(row_lo + best_offset)
        px = float(cx)
        dx = x1_d + ((px - x1_px) / (x2_px - x1_px)) * (x2_d - x1_d)
        dy = y1_d + ((py - y1_px) / (y2_px - y1_px)) * (y2_d - y1_d)
        extracted.append({"px": px, "py": py, "x": float(dx), "y": float(dy)})

    return {"points": extracted, "count": len(extracted)}
