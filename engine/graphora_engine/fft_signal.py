"""Fast Fourier Transform (FFT) and spectral analysis engine."""

from __future__ import annotations

import math
from typing import Any

import numpy as np
from scipy import fft, signal

from .validation import ValidationError, align_xy_pairs, check_uniform_sampling, safe_json_float, safe_json_list


def _get_window(name: str, n: int, kaiser_beta: float = 8.6) -> np.ndarray:
    name = name.lower()
    if name in {"rect", "rectangular", "none"}:
        return np.ones(n, dtype=np.float64)
    if name == "hann":
        return signal.windows.hann(n, sym=False)
    if name == "hamming":
        return signal.windows.hamming(n, sym=False)
    if name == "blackman":
        return signal.windows.blackman(n, sym=False)
    if name == "kaiser":
        return signal.windows.kaiser(n, beta=kaiser_beta, sym=False)
    raise ValidationError(f"Unsupported FFT window function '{name}'.")


def compute_fft(payload: dict[str, Any]) -> dict[str, Any]:
    """Compute single-sided amplitude, power, PSD, and phase spectra with sampling validation."""
    x, y, _, dropped = align_xy_pairs(payload.get("x") or [], payload.get("y") or [], min_points=4, sort_by_x=True)
    warnings: list[str] = []
    if dropped > 0:
        warnings.append(f"Excluded {dropped} missing/non-finite samples before FFT.")

    is_uni, dx, max_dev = check_uniform_sampling(x, rel_tol=0.02)
    resample_uniform = bool(payload.get("resampleUniform", False))

    if not is_uni:
        if not resample_uniform:
            raise ValidationError(
                f"X spacing is non-uniform (max relative deviation {max_dev:.1%}). "
                "FFT assumes uniform sampling; enable uniform resampling or resample data first."
            )
        if np.any(np.diff(x) <= 0):
            raise ValidationError("Cannot resample non-strictly-increasing X values.")
        n = x.size
        x_uni = np.linspace(float(x[0]), float(x[-1]), n)
        y = np.interp(x_uni, x, y)
        x = x_uni
        dx = float(x[1] - x[0])
        warnings.append(f"Linearly resampled signal onto uniform grid (dx={dx:.6g}).")

    sampling_freq_override = payload.get("samplingFrequency")
    if sampling_freq_override is not None:
        fs = float(sampling_freq_override)
        if fs <= 0:
            raise ValidationError("Sampling frequency must be strictly positive.")
        dx = 1.0 / fs
    else:
        fs = 1.0 / dx

    n = x.size
    detrend_mode = (payload.get("detrend") or "mean").lower()
    if detrend_mode == "mean":
        y_proc = y - np.mean(y)
    elif detrend_mode == "linear":
        y_proc = signal.detrend(y, type="linear")
    else:
        y_proc = y.copy()

    window_name = (payload.get("window") or "hann").lower()
    win = _get_window(window_name, n, float(payload.get("kaiserBeta") or 8.6))
    coherent_gain = float(np.mean(win))
    enbw_sum = float(np.sum(win ** 2))

    y_win = y_proc * win
    spectrum = fft.rfft(y_win)
    freqs = fft.rfftfreq(n, d=dx)

    # Coherent amplitude normalization for single-sided spectrum
    mag = np.abs(spectrum) / (n * coherent_gain)
    if n > 2:
        if n % 2 == 0:
            mag[1:-1] *= 2.0
        else:
            mag[1:] *= 2.0

    power = (np.abs(spectrum) ** 2) / (n ** 2 * coherent_gain ** 2)
    if n > 2:
        if n % 2 == 0:
            power[1:-1] *= 2.0
        else:
            power[1:] *= 2.0

    # Two-sided -> one-sided PSD (unit^2 / Hz)
    psd = (np.abs(spectrum) ** 2) / (fs * enbw_sum)
    if n > 2:
        if n % 2 == 0:
            psd[1:-1] *= 2.0
        else:
            psd[1:] *= 2.0

    # Mask phase where amplitude is effectively numerical noise
    noise_floor = max(float(np.max(mag)) * 1e-6, 1e-12)
    raw_phase = np.angle(spectrum, deg=True)
    phase = np.where(mag >= noise_floor, raw_phase, np.nan)

    # Identify dominant peak frequency excluding DC bin 0 unless spectrum is DC-only
    dom_freq = None
    dom_amp = None
    if freqs.size > 1:
        idx = int(np.argmax(mag[1:])) + 1
        dom_freq = safe_json_float(freqs[idx])
        dom_amp = safe_json_float(mag[idx])

    return {
        "nSamples": int(n),
        "samplingInterval": safe_json_float(dx),
        "samplingFrequency": safe_json_float(fs),
        "nyquistFrequency": safe_json_float(0.5 * fs),
        "frequencyResolution": safe_json_float(fs / n),
        "window": window_name,
        "detrend": detrend_mode,
        "dominantFrequency": dom_freq,
        "dominantAmplitude": dom_amp,
        "frequencies": safe_json_list(freqs),
        "amplitude": safe_json_list(mag),
        "power": safe_json_list(power),
        "psd": safe_json_list(psd),
        "phaseDeg": safe_json_list(phase),
        "warnings": warnings,
    }
