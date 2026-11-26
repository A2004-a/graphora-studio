"""Advanced signal processing: STFT Spectrogram, Correlation, Median/Notch filters, Time-domain metrics."""

from __future__ import annotations

import math
from typing import Any

import numpy as np
from scipy import signal

from .validation import ValidationError, align_xy_pairs, check_uniform_sampling, safe_json_float, safe_json_list


def run_advanced_signal(payload: dict[str, Any]) -> dict[str, Any]:
    """Compute STFT spectrogram, autocorrelation, cross-correlation, notch/median filter, or signal metrics."""
    op = (payload.get("operation") or "metrics").lower()
    x, y, _, dropped = align_xy_pairs(payload.get("x") or [], payload.get("y") or [], min_points=6, sort_by_x=True)

    is_uni, dx, max_dev = check_uniform_sampling(x, rel_tol=0.05)
    fs = float(payload.get("samplingFrequency") or (1.0 / dx if dx > 0 else 1.0))

    if op == "metrics":
        y_ac = y - np.mean(y)
        rms = float(np.sqrt(np.mean(y ** 2)))
        ac_rms = float(np.sqrt(np.mean(y_ac ** 2)))
        peak_abs = float(np.max(np.abs(y)))
        ptp = float(np.ptp(y))
        crest = peak_abs / rms if rms > 0 else None
        # Zero-crossing rate across mean-centered signal
        signs = np.signbit(y_ac)
        zcr = int(np.count_nonzero(signs[1:] != signs[:-1]))
        duration = float(x[-1] - x[0]) if x.size > 1 else 0.0
        return {
            "operation": "metrics",
            "samples": int(y.size),
            "dropped": dropped,
            "samplingRate": safe_json_float(fs) if is_uni else None,
            "meanDC": safe_json_float(np.mean(y)),
            "rms": safe_json_float(rms),
            "acRms": safe_json_float(ac_rms),
            "peakToPeak": safe_json_float(ptp),
            "crestFactor": safe_json_float(crest),
            "zeroCrossings": zcr,
            "estimatedFreqHz": safe_json_float((zcr / (2.0 * duration)) if duration > 0 else None),
        }

    if op == "moving_median":
        win = max(3, int(payload.get("windowLength") or 5))
        if win % 2 == 0:
            win += 1
        out_y = signal.medfilt(y, kernel_size=min(win, y.size if y.size % 2 == 1 else y.size - 1))
        return {"operation": op, "x": safe_json_list(x), "y": safe_json_list(out_y)}

    if op == "bandstop":
        if not is_uni:
            raise ValidationError(f"Notch/bandstop filter requires uniform sampling (max deviation {max_dev:.1%}).")
        nyq = 0.5 * fs
        low = float(payload.get("lowCutoffHz") or (0.15 * nyq))
        high = float(payload.get("highCutoffHz") or (0.25 * nyq))
        if not (0 < low < high < nyq):
            raise ValidationError(f"Band-stop cutoffs must satisfy 0 < low < high < Nyquist ({nyq:.4g}).")
        order = max(1, min(int(payload.get("filterOrder") or 4), 8))
        sos = signal.butter(order, [low / nyq, high / nyq], btype="bandstop", output="sos")
        out_y = signal.sosfiltfilt(sos, y)
        return {"operation": op, "x": safe_json_list(x), "y": safe_json_list(out_y), "samplingRate": safe_json_float(fs)}

    if op == "spectrogram":
        if not is_uni:
            raise ValidationError(f"Spectrogram requires uniform sampling (max deviation {max_dev:.1%}).")
        if y.size < 16:
            raise ValidationError("Spectrogram requires at least 16 samples.")
        nperseg = min(int(payload.get("nperseg") or min(128, max(16, y.size // 4))), y.size)
        noverlap = min(int(nperseg * 0.75), nperseg - 1)
        freqs, times, sxx = signal.spectrogram(y - np.mean(y), fs=fs, nperseg=nperseg, noverlap=noverlap)
        sxx_db = 10.0 * np.log10(np.maximum(sxx, 1e-18))
        return {
            "operation": "spectrogram",
            "frequencies": safe_json_list(freqs),
            "times": safe_json_list(times + float(x[0])),
            "powerDbMatrix": [safe_json_list(row) for row in sxx_db],
            "samplingRate": safe_json_float(fs),
        }

    if op in {"autocorrelation", "cross_correlation"}:
        if not is_uni:
            raise ValidationError(f"Lag correlation requires uniform sampling (max deviation {max_dev:.1%}).")
        y1 = y - np.mean(y)
        if op == "autocorrelation":
            y2 = y1
        else:
            y2_raw = payload.get("y2")
            if not y2_raw or len(y2_raw) != len(payload.get("y") or []):
                raise ValidationError("Cross-correlation requires a second signal 'y2' of matching length.")
            _, y2_clean, _, _ = align_xy_pairs(payload.get("x") or [], y2_raw, min_points=6, sort_by_x=True)
            if y2_clean.size != y1.size:
                raise ValidationError("Aligned cross-correlation signals differ in valid finite sample counts.")
            y2 = y2_clean - np.mean(y2_clean)
        corr = signal.correlate(y1, y2, mode="full")
        denom = math.sqrt(float(np.sum(y1 ** 2)) * float(np.sum(y2 ** 2)))
        if denom > 0:
            corr = corr / denom
        lags = signal.correlation_lags(y1.size, y2.size, mode="full") * dx
        peak_idx = int(np.argmax(corr))
        return {
            "operation": op,
            "lags": safe_json_list(lags),
            "correlation": safe_json_list(corr),
            "peakLag": safe_json_float(lags[peak_idx]),
            "peakCorrelation": safe_json_float(corr[peak_idx]),
        }

    raise ValidationError(f"Unsupported signal operation '{op}'.")
