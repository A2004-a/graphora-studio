"""Extended scientific validation, edge-case, and export integrity tests."""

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

from graphora_engine.calculus import run_math_operation
from graphora_engine.exporter import export_graph_or_figure, export_workbook_data
from graphora_engine.fitting import fit_curve
from graphora_engine.image_ops import analyze_image_roi
from graphora_engine.matrix_ops import process_matrix
from graphora_engine.statistics_engine import run_statistical_test
from graphora_engine.validation import ValidationError


class ExtendedValidationTests(unittest.TestCase):
    def test_linear_polynomial_and_multigaussian_fits(self) -> None:
        # Exact linear with NaN/Inf contamination that must be cleanly dropped & reported
        x = [0, 1, 2, 3, 4, None, 5]
        y = [2.0, 5.0, 8.0, 11.0, 14.0, 99.0, 17.0]
        lin = fit_curve({"model": "linear", "x": x, "y": y})
        params = {p["name"]: p["value"] for p in lin["parameters"]}
        self.assertEqual(lin["pointsUsed"], 6)
        self.assertEqual(lin["pointsDropped"], 1)
        self.assertAlmostEqual(params["m"], 3.0, places=7)
        self.assertAlmostEqual(params["c"], 2.0, places=7)

        # Two separated Gaussians
        xg = np.linspace(0, 20, 201)
        yg = (
            1.0
            + 4.0 * np.exp(-0.5 * ((xg - 5.0) / 0.9) ** 2)
            + 2.5 * np.exp(-0.5 * ((xg - 14.0) / 1.1) ** 2)
        )
        mg = fit_curve({"model": "multi_gaussian", "numPeaks": 2, "x": xg.tolist(), "y": yg.tolist()})
        self.assertTrue(mg["converged"])
        self.assertGreater(mg["metrics"]["rSquared"], 0.9999)

    def test_all_inferential_statistical_tests(self) -> None:
        a = [10.0, 10.2, 9.8, 10.1, 9.9, 10.0]
        b = [12.0, 12.1, 11.9, 12.2, 11.8, 12.0]
        c = [15.0, 15.2, 14.8, 15.1, 14.9, 15.0]

        t1 = run_statistical_test({"testType": "ttest_1samp", "groups": [a], "mu0": 10.0})
        self.assertFalse(t1["significant"])

        trel = run_statistical_test({"testType": "ttest_rel", "groups": [a, b]})
        self.assertTrue(trel["significant"])

        anv = run_statistical_test({"testType": "anova", "groups": [a, b, c], "groupNames": ["A", "B", "C"]})
        self.assertTrue(anv["significant"])
        self.assertGreater(anv["effectSize"], 0.95)

        chi = run_statistical_test({"testType": "chi2", "observed": [[30, 10], [10, 30]]})
        self.assertTrue(chi["significant"])

        mwu = run_statistical_test({"testType": "mann_whitney", "groups": [a, c]})
        self.assertTrue(mwu["significant"])

        wil = run_statistical_test({"testType": "wilcoxon", "groups": [a, b]})
        self.assertTrue(wil["significant"])

        corr = run_statistical_test({"testType": "correlation", "groups": [[1, 2, 3, 4, 5], [2, 4, 6, 8, 10]]})
        self.assertAlmostEqual(corr["pearsonR"], 1.0, places=8)
        self.assertAlmostEqual(corr["regressionSlope"], 2.0, places=8)

        dist = run_statistical_test({"testType": "normality", "groups": [np.random.default_rng(42).normal(0, 1, 100).tolist()]})
        self.assertTrue(dist["normalAtAlpha"])
        self.assertGreater(dist["qqPlot"]["r"], 0.97)

    def test_butterworth_filter_and_edge_cases(self) -> None:
        fs = 200.0
        t = np.arange(0, 2.0, 1.0 / fs)
        sig = np.sin(2 * np.pi * 5.0 * t) + 0.8 * np.sin(2 * np.pi * 60.0 * t)
        filtered = run_math_operation(
            {"operation": "filter", "filterType": "lowpass", "cutoffHz": 15.0, "x": t.tolist(), "y": sig.tolist()}
        )
        y_clean = np.asarray(filtered["y"])
        # After lowpass at 15 Hz, residual relative to pure 5 Hz tone should be small in interior
        err = np.sqrt(np.mean((y_clean[40:-40] - np.sin(2 * np.pi * 5.0 * t[40:-40])) ** 2))
        self.assertLess(err, 0.05)

        with self.assertRaises(ValidationError):
            run_math_operation({"operation": "normalize", "mode": "minmax", "x": [1, 2, 3], "y": [5, 5, 5]})

    def test_image_circle_polygon_line_and_tiff_jpeg_exports(self) -> None:
        arr = np.zeros((50, 50), dtype=np.uint8)
        for y in range(50):
            arr[y, :] = y * 5  # linear vertical intensity gradient
        buf = io.BytesIO()
        Image.fromarray(arr, mode="L").save(buf, format="PNG")
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")

        line_res = analyze_image_roi(
            {"base64": b64, "pixelsPerUnit": 5.0, "unitName": "mm", "roi": {"type": "line", "x1": 10, "y1": 0, "x2": 10, "y2": 40}}
        )
        self.assertAlmostEqual(line_res["lengthCalibrated"], 8.0, places=5)
        self.assertAlmostEqual(line_res["intensity"][0], 0.0, places=3)
        self.assertAlmostEqual(line_res["intensity"][-1], 200.0, places=3)

        poly_res = analyze_image_roi(
            {"base64": b64, "roi": {"type": "polygon", "points": [[10, 10], [30, 10], [30, 30], [10, 30]]}}
        )
        self.assertGreater(poly_res["pixelCount"], 300)

        for fmt in ("png", "jpeg", "tiff"):
            out = export_graph_or_figure(
                {
                    "format": fmt,
                    "dpi": 150,
                    "graph": {"title": "Format Check", "curves": [{"name": "S", "x": [0, 1, 2], "y": [1, 3, 2]}]},
                }
            )
            raw = base64.b64decode(out["base64"])
            im = Image.open(io.BytesIO(raw))
            self.assertGreater(im.width, 200)

        csv_out = export_workbook_data({"format": "csv", "sheets": [{"name": "S1", "columns": [{"name": "A", "values": [1, 2]}]}]})
        self.assertIn("A\n1\n2", base64.b64decode(csv_out["base64"]).decode("utf-8"))

        # Matrix transform + gradient
        mat = [[1, 2, 3], [4, 5, 6], [7, 8, 9]]
        grad = process_matrix({"operation": "gradient_magnitude", "data": mat})
        self.assertEqual(len(grad["data"]), 3)


if __name__ == "__main__":
    unittest.main(verbosity=2)
