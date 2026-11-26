"""Analytical ground-truth & edge-case verification suite for Graphora Scientific Kernel."""

from __future__ import annotations

import base64
import io
import math
import sys
import unittest
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import special
import xlsxwriter

ENGINE_ROOT = Path(__file__).resolve().parents[1]
if str(ENGINE_ROOT) not in sys.path:
    sys.path.insert(0, str(ENGINE_ROOT))

from graphora_engine.calculus import run_math_operation
from graphora_engine.exporter import export_graph_or_figure, export_workbook_data
from graphora_engine.fft_signal import compute_fft
from graphora_engine.fitting import fit_curve
from graphora_engine.image_ops import analyze_image_roi, inspect_image
from graphora_engine.importer import inspect_and_import
from graphora_engine.lab_physics import analyze_knife_edge_beam, propagate_uncertainty
from graphora_engine.matrix_ops import process_matrix
from graphora_engine.peaks import analyze_peaks
from graphora_engine.scripting import execute_automation_script
from graphora_engine.statistics_engine import run_statistical_test
from graphora_engine.validation import ValidationError


class ScientificKernelTests(unittest.TestCase):
    def test_csv_tsv_json_xlsx_import_and_edge_cases(self) -> None:
        csv_text = "# Laser experiment\nPosition,Power,Sample\n[mm],[mW],\n0.0,1.25,A1\n0.5,NA,A2\n1.0,4.75,A3\n"
        res = inspect_and_import({"fileName": "scan.csv", "text": csv_text})
        self.assertEqual(res["detectedDelimiter"], ",")
        self.assertEqual(res["totalRows"], 3)
        self.assertEqual(res["columns"][0]["units"], "mm")
        self.assertEqual(res["columns"][0]["role"], "X")
        self.assertEqual(res["columns"][1]["role"], "Y")
        self.assertEqual(res["columns"][1]["missingCount"], 1)
        self.assertEqual(res["columns"][1]["values"], [1.25, None, 4.75])

        # European comma decimal with semicolon delimiter
        eu_csv = "x;y\n1,5;2,25\n2,5;4,75\n"
        eu = inspect_and_import({"fileName": "eu.txt", "text": eu_csv})
        self.assertEqual(eu["detectedDelimiter"], ";")
        self.assertEqual(eu["detectedDecimal"], ",")
        self.assertEqual(eu["columns"][0]["values"], [1.5, 2.5])

        # XLSX round-trip
        exported = export_workbook_data(
            {
                "format": "xlsx",
                "sheets": [
                    {
                        "name": "LabRun",
                        "columns": [
                            {"name": "Time", "values": [0, 1, 2]},
                            {"name": "Voltage", "values": [1.1, 2.2, 3.3]},
                        ],
                    }
                ],
            }
        )
        imp_xlsx = inspect_and_import({"fileName": "roundtrip.xlsx", "base64": exported["base64"]})
        self.assertEqual(imp_xlsx["sheetNames"], ["LabRun"])
        self.assertEqual(imp_xlsx["columns"][1]["values"], [1.1, 2.2, 3.3])

    def test_curve_fitting_models_and_custom_sympy(self) -> None:
        x = np.linspace(0, 10, 81)
        # Exact Gaussian: y0=1.5, A=4.0, xc=5.2, sigma=0.8
        y_gauss = 1.5 + 4.0 * np.exp(-0.5 * ((x - 5.2) / 0.8) ** 2)
        g_res = fit_curve({"model": "gaussian", "x": x.tolist(), "y": y_gauss.tolist()})
        p = {row["name"]: row["value"] for row in g_res["parameters"]}
        self.assertAlmostEqual(p["y0"], 1.5, places=5)
        self.assertAlmostEqual(p["A"], 4.0, places=5)
        self.assertAlmostEqual(p["xc"], 5.2, places=5)
        self.assertAlmostEqual(abs(p["sigma"]), 0.8, places=5)
        self.assertAlmostEqual(g_res["metrics"]["rSquared"], 1.0, places=8)
        self.assertAlmostEqual(g_res["derivedMetrics"]["fwhm"], 2 * math.sqrt(2 * math.log(2)) * 0.8, places=4)

        # Custom SymPy model with parameter bounds
        y_custom = 2.0 * np.exp(-0.35 * x) + 0.4
        c_res = fit_curve(
            {
                "model": "custom",
                "customEquation": "a * exp(-b * x) + c",
                "x": x.tolist(),
                "y": y_custom.tolist(),
                "initialParameters": {"a": 1.5, "b": 0.2, "c": 0.1},
                "bounds": {"a": [0.0, 10.0], "b": [0.01, 5.0]},
            }
        )
        cp = {row["name"]: row["value"] for row in c_res["parameters"]}
        self.assertAlmostEqual(cp["a"], 2.0, places=5)
        self.assertAlmostEqual(cp["b"], 0.35, places=5)
        self.assertAlmostEqual(cp["c"], 0.4, places=5)

        # Reject invalid power X <= 0
        with self.assertRaises(ValidationError):
            fit_curve({"model": "power", "x": [-1, 0, 1, 2], "y": [1, 2, 3, 4]})

    def test_peak_analysis_fwhm_and_area(self) -> None:
        x = np.linspace(0, 20, 401)
        # Single Gaussian peak: A=5.0, xc=10.0, sigma=1.0 -> FWHM = 2.35482, Area = 5*sqrt(2*pi) = 12.5331
        y = 0.5 + 5.0 * np.exp(-0.5 * ((x - 10.0) / 1.0) ** 2)
        res = analyze_peaks({"x": x.tolist(), "y": y.tolist(), "baselineMethod": "linear", "peakFitModel": "gaussian"})
        self.assertEqual(res["peakCount"], 1)
        pk = res["peaks"][0]
        self.assertAlmostEqual(pk["center"], 10.0, places=2)
        self.assertAlmostEqual(pk["height"], 5.0, places=2)
        self.assertAlmostEqual(pk["fwhm"], 2.3548, places=2)
        self.assertAlmostEqual(pk["area"], 5.0 * math.sqrt(2.0 * math.pi), places=1)
        self.assertIsNotNone(pk["fit"])

    def test_fft_coherent_tone_and_nonuniform_guard(self) -> None:
        fs = 200.0
        t = np.arange(0, 2.0, 1.0 / fs)  # 400 samples -> df = 0.5 Hz -> exact bin at 25 Hz
        y = 3.0 * np.sin(2.0 * math.pi * 25.0 * t) + 1.25  # DC offset should be removed by mean detrend
        res = compute_fft({"x": t.tolist(), "y": y.tolist(), "window": "hann", "detrend": "mean"})
        self.assertAlmostEqual(res["dominantFrequency"], 25.0, places=4)
        self.assertAlmostEqual(res["dominantAmplitude"], 3.0, delta=0.1)

        # Non-uniform X must raise ValidationError unless resampleUniform=True
        with self.assertRaises(ValidationError):
            compute_fft({"x": [0.0, 0.1, 0.5, 0.6, 1.2], "y": [1, 2, 3, 2, 1]})

    def test_calculus_operations(self) -> None:
        x = np.linspace(0, math.pi, 201)
        y = np.sin(x)
        integ = run_math_operation({"operation": "integrate", "x": x.tolist(), "y": y.tolist()})
        self.assertAlmostEqual(integ["summary"]["definiteIntegral"], 2.0, places=3)

        deriv = run_math_operation({"operation": "derivative", "x": x.tolist(), "y": (x ** 2).tolist()})
        self.assertAlmostEqual(deriv["y"][100], 2.0 * x[100], places=3)

    def test_statistics_tests_and_knife_edge_beam_lab(self) -> None:
        # Independent t-test
        g1 = [10.1, 10.3, 9.9, 10.0, 10.2]
        g2 = [12.0, 12.2, 11.8, 12.1, 11.9]
        st = run_statistical_test({"testType": "ttest_ind", "groups": [g1, g2], "groupNames": ["Ctrl", "Treat"]})
        self.assertTrue(st["significant"])
        self.assertLess(st["pValue"], 1e-6)

        # Knife-edge beam: w = 1.25 mm, x0 = 4.5 mm, Pmax = 10 mW, P0 = 0.2 mW
        x = np.linspace(0.0, 9.0, 91)
        p_true = 0.2 + 5.0 * (1.0 + special.erf(math.sqrt(2.0) * (x - 4.5) / 1.25))
        ke = analyze_knife_edge_beam({"positions": x.tolist(), "powers": p_true.tolist(), "positionUnit": "mm", "powerUnit": "mW"})
        self.assertAlmostEqual(ke["erfModel"]["beamRadius_1e2"], 1.25, places=4)
        self.assertAlmostEqual(ke["erfModel"]["centerPosition"], 4.5, places=4)
        self.assertAlmostEqual(ke["erfModel"]["fwhm"], 1.25 * math.sqrt(2.0 * math.log(2.0)), places=4)
        self.assertAlmostEqual(ke["erfModel"]["rSquared"], 1.0, places=7)

        # Uncertainty propagation: V = I * R -> dV = sqrt((R*dI)^2 + (I*dR)^2)
        up = propagate_uncertainty(
            {
                "expression": "I * R",
                "variables": {
                    "I": {"value": 2.0, "uncertainty": 0.1},
                    "R": {"value": 10.0, "uncertainty": 0.5},
                },
            }
        )
        self.assertAlmostEqual(up["value"], 20.0, places=6)
        self.assertAlmostEqual(up["uncertainty"], math.sqrt((10 * 0.1) ** 2 + (2 * 0.5) ** 2), places=6)

    def test_matrix_contours_image_roi_and_exports(self) -> None:
        xs = np.linspace(-2, 2, 21)
        ys = np.linspace(-2, 2, 21)
        xg, yg = np.meshgrid(xs, ys)
        z = xg ** 2 + yg ** 2
        c_res = process_matrix({"operation": "contours", "data": z.tolist(), "xMin": -2, "xMax": 2, "yMin": -2, "yMax": 2, "levels": 5})
        self.assertGreater(len(c_res["lines"]), 0)

        # Synthetic 40x40 image with uniform gray=100 except 10x10 square=200
        img_arr = np.full((40, 40), 100, dtype=np.uint8)
        img_arr[10:20, 10:20] = 200
        buf = io.BytesIO()
        Image.fromarray(img_arr, mode="L").save(buf, format="PNG")
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")

        meta = inspect_image({"base64": b64})
        self.assertEqual(meta["width"], 40)
        self.assertEqual(meta["min"], 100.0)
        self.assertEqual(meta["max"], 200.0)

        roi = analyze_image_roi(
            {
                "base64": b64,
                "pixelsPerUnit": 2.0,
                "unitName": "mm",
                "roi": {"type": "rectangle", "x": 10, "y": 10, "width": 10, "height": 10},
            }
        )
        self.assertEqual(roi["pixelCount"], 100)
        self.assertAlmostEqual(roi["mean"], 200.0, places=5)
        self.assertAlmostEqual(roi["calibratedArea"], 25.0, places=5)

        # Graph SVG & PNG export verification
        svg_out = export_graph_or_figure(
            {
                "format": "svg",
                "graph": {
                    "title": "Test Export",
                    "xAxis": {"title": "X", "units": "mm"},
                    "yAxis": {"title": "Y", "units": "mW"},
                    "curves": [{"name": "Run 1", "x": [0, 1, 2], "y": [0, 1, 4], "chartType": "line"}],
                },
            }
        )
        svg_text = base64.b64decode(svg_out["base64"]).decode("utf-8")
        self.assertIn("<svg", svg_text)
        self.assertIn("Test Export", svg_text)

        pdf_out = export_graph_or_figure(
            {"format": "pdf", "graph": {"curves": [{"name": "Run", "x": [0, 1], "y": [1, 2]}]}}
        )
        self.assertTrue(base64.b64decode(pdf_out["base64"]).startswith(b"%PDF-"))

    def test_automation_script_execution_and_guardrails(self) -> None:
        with self.assertRaises(ValidationError):
            execute_automation_script({"confirmed": False, "code": "print('hi')"})
        with self.assertRaises(ValidationError):
            execute_automation_script({"confirmed": True, "code": "import os"})

        res = execute_automation_script(
            {
                "confirmed": True,
                "workbooks": [
                    {
                        "name": "WB1",
                        "sheets": [
                            {
                                "name": "Data",
                                "columns": [
                                    {"name": "X", "values": [1, 2, 3]},
                                    {"name": "Y", "values": [2, 4, 6]},
                                ],
                            }
                        ],
                    }
                ],
                "code": (
                    "y = np.array(project.get_column('Data', 'Y'))\n"
                    "project.add_derived_column('Data', 'Y_sq', (y ** 2).tolist(), units='a.u.')\n"
                    "print('mean:', float(np.mean(y)))\n"
                ),
            }
        )
        self.assertEqual(res["createdColumns"][0]["values"], [4, 16, 36])
        self.assertIn("mean: 4.0", res["logs"][0])


if __name__ == "__main__":
    unittest.main(verbosity=2)
