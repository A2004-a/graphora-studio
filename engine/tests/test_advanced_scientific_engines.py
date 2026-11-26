"""Analytical validation tests for Units, Symbolic Math, Advanced Signal, Regression, Monte Carlo, Explorer, Image Processing, and Report Export."""

from __future__ import annotations

import base64
import io
import math
import sys
import unittest
from pathlib import Path

import numpy as np
from PIL import Image

ENGINE_ROOT = Path(__file__).resolve().parents[1]
if str(ENGINE_ROOT) not in sys.path:
    sys.path.insert(0, str(ENGINE_ROOT))

from graphora_engine.data_explorer import explore_worksheet
from graphora_engine.image_ops import process_image
from graphora_engine.regression_advanced import (
    compare_datasets,
    run_advanced_regression,
    run_bootstrap_or_monte_carlo,
)
from graphora_engine.report_export import export_scientific_report
from graphora_engine.signal_advanced import run_advanced_signal
from graphora_engine.symbolic_math import run_symbolic_math
from graphora_engine.units import convert_units
from graphora_engine.validation import ValidationError


class AdvancedEnginesTests(unittest.TestCase):
    def test_unit_conversions_and_dimensional_guards(self) -> None:
        len_conv = convert_units({"fromUnit": "mm", "toUnit": "um", "values": [1.5, 2.0, None]})
        self.assertEqual(len_conv["values"], [1500.0, 2000.0, None])

        temp_conv = convert_units({"fromUnit": "C", "toUnit": "K", "value": 25.0})
        self.assertAlmostEqual(temp_conv["value"], 298.15, places=6)

        with self.assertRaises(ValidationError):
            convert_units({"fromUnit": "mm", "toUnit": "Hz", "value": 10.0})

    def test_symbolic_math_calculus_and_algebra(self) -> None:
        diff_res = run_symbolic_math({"operation": "diff", "expression": "x^3 * exp(2*x)", "variable": "x"})
        self.assertIn("exp(2*x)", diff_res["result"])

        int_res = run_symbolic_math({"operation": "integrate", "expression": "x^2", "variable": "x", "lowerLimit": 0, "upperLimit": 3})
        self.assertAlmostEqual(int_res["numericValue"], 9.0, places=8)

        solve_res = run_symbolic_math({"operation": "solve", "expression": "x^2 - 9 = 0", "variable": "x"})
        self.assertIn("-3", solve_res["result"])
        self.assertIn("3", solve_res["result"])

        with self.assertRaises(ValidationError):
            run_symbolic_math({"operation": "evaluate", "expression": "__import__('os')"})

    def test_advanced_signal_spectrogram_notch_and_correlation(self) -> None:
        fs = 200.0
        t = np.arange(0, 2.0, 1.0 / fs)
        s = np.sin(2 * np.pi * 10.0 * t) + 0.8 * np.sin(2 * np.pi * 60.0 * t)

        metrics = run_advanced_signal({"operation": "metrics", "x": t.tolist(), "y": np.sin(2 * np.pi * 10.0 * t).tolist()})
        self.assertAlmostEqual(metrics["rms"], 1.0 / math.sqrt(2.0), places=2)

        notched = run_advanced_signal({"operation": "bandstop", "lowCutoffHz": 50.0, "highCutoffHz": 70.0, "x": t.tolist(), "y": s.tolist()})
        clean = np.asarray(notched["y"])
        err = np.sqrt(np.mean((clean[40:-40] - np.sin(2 * np.pi * 10.0 * t[40:-40])) ** 2))
        self.assertLess(err, 0.08)

        spec = run_advanced_signal({"operation": "spectrogram", "x": t.tolist(), "y": s.tolist(), "nperseg": 64})
        self.assertGreater(len(spec["powerDbMatrix"]), 0)

        # Cross-correlation lag detection
        y1 = np.exp(-0.5 * ((t - 0.5) / 0.05) ** 2)
        y2 = np.exp(-0.5 * ((t - 0.8) / 0.05) ** 2)
        xcorr = run_advanced_signal({"operation": "cross_correlation", "x": t.tolist(), "y": y1.tolist(), "y2": y2.tolist()})
        self.assertAlmostEqual(xcorr["peakLag"], -0.3, places=2)

    def test_multiple_regression_robust_bootstrap_monte_carlo_compare(self) -> None:
        rng = np.random.default_rng(7)
        x1 = np.linspace(1, 10, 40)
        x2 = rng.uniform(0, 5, 40)
        y = 3.0 + 2.5 * x1 - 1.2 * x2 + rng.normal(0, 0.05, 40)

        ols = run_advanced_regression({"method": "multiple_ols", "predictors": [x1.tolist(), x2.tolist()], "predictorNames": ["Temp", "Pressure"], "y": y.tolist()})
        self.assertGreater(ols["rSquared"], 0.999)
        self.assertAlmostEqual(ols["coefficients"][1]["estimate"], 2.5, places=1)

        # Outlier-contaminated robust Huber test
        y_out = y.copy()
        y_out[5] = 200.0
        rob = run_advanced_regression({"method": "robust_huber", "predictors": [x1.tolist(), x2.tolist()], "y": y_out.tolist()})
        self.assertGreaterEqual(rob["outliersFlagged"], 1)
        self.assertAlmostEqual(rob["coefficients"][1]["estimate"], 2.5, delta=0.25)

        boot = run_bootstrap_or_monte_carlo({"mode": "bootstrap", "values": [10, 11, 10.5, 9.8, 10.2], "nIterations": 500})
        self.assertLess(boot["ci95Lower"], boot["observed"])
        self.assertGreater(boot["ci95Upper"], boot["observed"])

        mc = run_bootstrap_or_monte_carlo({
            "mode": "monte_carlo",
            "expression": "I * R",
            "variables": {"I": {"value": 2.0, "uncertainty": 0.1}, "R": {"value": 10.0, "uncertainty": 0.5}},
            "nIterations": 8000,
        })
        self.assertAlmostEqual(mc["mean"], 20.0, delta=0.1)
        self.assertAlmostEqual(mc["stdDev"], math.sqrt((10 * 0.1) ** 2 + (2 * 0.5) ** 2), delta=0.1)

        cmp_res = compare_datasets({"y1": [2, 4, 6], "y2": [1, 2, 3]})
        self.assertEqual(cmp_res["ratio"], [2.0, 2.0, 2.0])
        self.assertAlmostEqual(cmp_res["pearsonR"], 1.0, places=8)

    def test_data_explorer_image_processing_and_report_exports(self) -> None:
        exp = explore_worksheet({
            "columns": [
                {"id": "c1", "name": "Time", "role": "X", "values": [1, 2, 3, 4, 5, 6]},
                {"id": "c2", "name": "Signal", "role": "Y", "values": [2, 4, 6, 8, 10, 200]},
            ]
        })
        self.assertEqual(exp["columnAudits"][1]["iqrOutliers"], 1)
        self.assertGreater(len(exp["suggestions"]), 0)

        arr = np.full((30, 40), 120, dtype=np.uint8)
        buf = io.BytesIO()
        Image.fromarray(arr, mode="L").save(buf, format="PNG")
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        cropped = process_image({"base64": b64, "operation": "crop", "x": 5, "y": 5, "width": 20, "height": 10})
        self.assertEqual(cropped["width"], 20)
        self.assertEqual(cropped["height"], 10)

        html_rep = export_scientific_report({
            "format": "html",
            "title": "Experiment 1",
            "markdown": "# Summary\n**Key finding**: peak aligned.",
            "graphs": [{"title": "Spectrum", "curves": [{"name": "A", "x": [0, 1], "y": [1, 2]}]}],
        })
        self.assertIn("<svg", base64.b64decode(html_rep["base64"]).decode("utf-8"))

        pdf_rep = export_scientific_report({"format": "pdf", "title": "PDF Rep", "markdown": "# Report\nLine 1"})
        self.assertTrue(base64.b64decode(pdf_rep["base64"]).startswith(b"%PDF-"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
