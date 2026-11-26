"""Representative scientific workload performance benchmarks."""

from __future__ import annotations

import sys
import time
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "engine"))

from graphora_engine.fft_signal import compute_fft
from graphora_engine.fitting import fit_curve
from graphora_engine.importer import inspect_and_import


def main() -> None:
    # 1. 100,000-row CSV import
    n = 100_000
    lines = ["x,y"]
    lines.extend(f"{i * 0.001:.4f},{np.sin(i * 0.01):.6f}" for i in range(n))
    csv_text = "\n".join(lines)

    t0 = time.perf_counter()
    imp = inspect_and_import({"fileName": "perf_100k.csv", "text": csv_text, "previewOnly": False})
    t_import = time.perf_counter() - t0
    assert imp["totalRows"] == n

    # 2. 100,000-sample FFT
    x_arr = imp["columns"][0]["values"]
    y_arr = imp["columns"][1]["values"]
    t0 = time.perf_counter()
    fft_res = compute_fft({"x": x_arr, "y": y_arr, "window": "hann"})
    t_fft = time.perf_counter() - t0
    assert len(fft_res["frequencies"]) > 0

    # 3. 5,000-point Nonlinear Gaussian Fit
    xg = np.linspace(0, 10, 5000)
    yg = 1.0 + 3.5 * np.exp(-0.5 * ((xg - 5.0) / 0.9) ** 2)
    t0 = time.perf_counter()
    fit_res = fit_curve({"model": "gaussian", "x": xg.tolist(), "y": yg.tolist()})
    t_fit = time.perf_counter() - t0
    assert fit_res["converged"] is True

    print(f"BENCHMARK 100k CSV Import : {t_import:.3f} s")
    print(f"BENCHMARK 100k FFT        : {t_fft:.3f} s")
    print(f"BENCHMARK 5k Gaussian Fit : {t_fit:.3f} s")


if __name__ == "__main__":
    main()
