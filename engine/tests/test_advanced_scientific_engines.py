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

from graphora_engine.calculus import run_math_operation
from graphora_engine.data_explorer import explore_worksheet
from graphora_engine.exporter import export_graph_or_figure
from graphora_engine.fitting import fit_curve
from graphora_engine.image_ops import auto_digitize_curve, detect_image_particles, process_image
from graphora_engine.importer import import_batch, inspect_and_import
from graphora_engine.lab_physics import analyze_knife_edge_beam
from graphora_engine.matrix_ops import process_matrix
from graphora_engine.numerical_lab import run_numerical_solver
from graphora_engine.regression_advanced import (
    compare_datasets,
    run_advanced_regression,
    run_bootstrap_or_monte_carlo,
)
from graphora_engine.report_export import export_scientific_report
from graphora_engine.scripting import execute_automation_script
from graphora_engine.signal_advanced import run_advanced_signal
from graphora_engine.statistics_engine import run_statistical_test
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

        pdf_rep = export_scientific_report({"format": "pdf", "title": "PDF Rep", "markdown": "# Report\n" + ("Long scientific sentence word " * 8)})
        self.assertTrue(base64.b64decode(pdf_rep["base64"]).startswith(b"%PDF-"))

    def test_exporter_all_chart_types_and_audit_bugfixes(self) -> None:
        # 1. Extended chart types & dual right-Y axis export cleanly to valid SVG
        chart_payloads = [
            {"title": "ECDF", "chartType": "ecdf", "curves": [{"name": "Sample", "x": [1, 2, 3, 4], "y": [10, 20, 15, 30], "color": "#1d4ed8"}]},
            {"title": "Density", "chartType": "density", "curves": [{"name": "Dist", "x": [1, 2, 3, 4, 5], "y": [1.1, 2.0, 2.3, 3.8, 4.9], "color": "#059669"}]},
            {"title": "QQ", "chartType": "qq_plot", "curves": [{"name": "Norm", "x": [1, 2, 3, 4, 5], "y": [1.0, 2.1, 2.9, 4.0, 5.2], "color": "#7c3aed"}]},
            {"title": "Stacked", "chartType": "stacked_bar", "curves": [{"name": "A", "x": [1, 2], "y": [3, 4], "color": "#1d4ed8"}, {"name": "B", "x": [1, 2], "y": [2, 5], "color": "#dc2626"}]},
            {"title": "Box", "chartType": "box", "curves": [{"name": "G1", "x": [1, 2, 3, 4], "y": [5, 7, 8, 12], "color": "#1d4ed8"}]},
            {"title": "Pie", "chartType": "pie", "curves": [{"name": "Shares", "x": ["Q1", "Q2", "Q3"], "y": [30, 50, 20]}]},
            {"title": "Scatter3D", "chartType": "scatter3d", "curves": [{"name": "Pts", "x": [0, 1, 2], "y": [1, 2, 3], "z": [2, 4, 1], "color": "#1d4ed8"}]},
            {"title": "Heatmap", "chartType": "heatmap", "matrix": {"data": [[1, 2], [3, 4]], "colormap": "viridis", "xMin": 0, "xMax": 1, "yMin": 0, "yMax": 1}},
            {
                "title": "Dual Y",
                "chartType": "line",
                "xAxis": {"title": "Time"},
                "yAxis": {"id": "yL", "title": "Left"},
                "yAxisRight": {"id": "yR", "title": "Right"},
                "curves": [
                    {"name": "C1", "x": [0, 1, 2], "y": [1, 2, 3], "color": "#1d4ed8"},
                    {"name": "C2", "x": [0, 1, 2], "y": [100, 200, 300], "yAxisId": "yR", "color": "#dc2626"},
                ],
                "annotations": [{"type": "rect", "x": 0.2, "y": 1.2, "x2": 1.5, "y2": 2.5, "color": "#059669", "fillColor": "#059669"}],
            },
        ]
        for g in chart_payloads:
            svg = export_graph_or_figure({"format": "svg", "graph": g})
            self.assertIn("<svg", base64.b64decode(svg["base64"]).decode("utf-8"))

        # 2. Custom fitting parameters named S/I/gamma are not shadowed by SymPy built-ins
        xv = np.linspace(0, 4, 30)
        yv = 2.5 * np.exp(-0.7 * xv)
        fit_custom = fit_curve({"model": "custom", "customEquation": "S * exp(-gamma * x)", "x": xv.tolist(), "y": yv.tolist()})
        params = {p["name"]: p["value"] for p in fit_custom["parameters"]}
        self.assertAlmostEqual(params["S"], 2.5, places=3)
        self.assertAlmostEqual(params["gamma"], 0.7, places=3)

        # 3. Unsorted X exponential decay fit converges accurately
        rng = np.random.default_rng(3)
        perm = rng.permutation(xv.size)
        fit_unsorted = fit_curve({"model": "exponential_decay", "x": xv[perm].tolist(), "y": (1.0 + 3.0 * np.exp(-xv[perm] / 1.5)).tolist()})
        self.assertGreater(fit_unsorted["metrics"]["rSquared"], 0.999)

        # 4. Edge-case ValidationErrors in Matrix NaN, Wilcoxon identical pairs, Constant normality, Script getattr, Short filter
        with self.assertRaises(ValidationError):
            process_matrix({"operation": "smooth", "data": [[None, None], [None, None]]})
        with self.assertRaises(ValidationError):
            run_statistical_test({"testType": "wilcoxon", "groups": [[1, 2, 3], [1, 2, 3]]})
        with self.assertRaises(ValidationError):
            run_statistical_test({"testType": "normality", "groups": [[5, 5, 5, 5]]})
        with self.assertRaises(ValidationError):
            execute_automation_script({"confirmed": True, "code": "getattr(project, 'logs')"})
        with self.assertRaises(ValidationError):
            run_math_operation({"operation": "filter", "filterType": "lowpass", "cutoffHz": 5, "x": list(range(8)), "y": list(range(8))})

    def test_v2_scientific_numerical_linalg_image_stats_and_exports(self) -> None:
        # 1. XML, ASC/DAT comments & multi-file batch import
        asc = inspect_and_import({"fileName": "scan.asc", "text": "; Header note\n// Instrument v2\nX\tY\n1\t2\n2\t4\n"})
        self.assertEqual(asc["totalRows"], 2)
        xml_res = inspect_and_import({
            "fileName": "table.xml",
            "text": "<dataset><row><x>1</x><y>10</y></row><row><x>2</x><y>20</y></row></dataset>",
        })
        self.assertEqual([c["values"] for c in xml_res["columns"]], [[1, 2], [10, 20]])
        batch = import_batch({"files": [{"fileName": "a.csv", "text": "x,y\n1,2\n"}, {"fileName": "b.csv", "text": "x,y\n3,4\n"}]})
        self.assertEqual(batch["count"], 2)

        # 2. Matrix Linear Algebra & Binary Ops
        mat_a = [[4.0, 1.0], [1.0, 3.0]]
        det_res = process_matrix({"operation": "linalg", "subOp": "determinant", "data": mat_a})
        self.assertAlmostEqual(det_res["determinant"], 11.0, places=6)
        sol_res = process_matrix({"operation": "linalg", "subOp": "solve", "data": mat_a, "bVector": [1.0, 2.0]})
        self.assertAlmostEqual(sol_res["solution"][0], 1.0 / 11.0, places=5)
        self.assertAlmostEqual(sol_res["solution"][1], 7.0 / 11.0, places=5)
        eig_res = process_matrix({"operation": "linalg", "subOp": "eigen", "data": mat_a})
        self.assertEqual(eig_res["rank"], 2)
        svd_res = process_matrix({"operation": "linalg", "subOp": "svd", "data": mat_a})
        self.assertEqual(len(svd_res["singularValues"]), 2)
        mul_res = process_matrix({"operation": "binary", "binaryOp": "matmul", "data": mat_a, "matrixB": [[1, 0], [0, 2]]})
        self.assertEqual(mul_res["data"], [[4.0, 2.0], [1.0, 6.0]])

        # 3. Symbolic Limits & Taylor Series
        lim_res = run_symbolic_math({"operation": "limit", "expression": "sin(x)/x", "variable": "x", "point": "0"})
        self.assertAlmostEqual(lim_res["numericValue"], 1.0, places=6)
        ser_res = run_symbolic_math({"operation": "series", "expression": "exp(x)", "variable": "x", "point": 0, "order": 4})
        self.assertIn("x**3/6", ser_res["result"])

        # 4. Numerical Solvers: Root Finding, Optimization, ODE solve_ivp & Sweep
        root_res = run_numerical_solver({"mode": "root", "expression": "x^2 - 2", "variable": "x", "a": 0, "b": 3})
        self.assertAlmostEqual(root_res["root"], math.sqrt(2.0), places=5)
        min_res = run_numerical_solver({"mode": "minimize", "expression": "(x - 3)^2 + 5", "variables": ["x"], "initialGuess": [0.0]})
        self.assertAlmostEqual(min_res["xOpt"]["x"], 3.0, places=4)
        self.assertAlmostEqual(min_res["fMin"], 5.0, places=4)
        ode_res = run_numerical_solver({
            "mode": "ode",
            "tSpan": [0.0, 4.0],
            "nPoints": 50,
            "equations": [{"var": "y", "expr": "-0.5 * y"}],
            "y0": {"y": 2.0},
        })
        self.assertAlmostEqual(ode_res["series"]["y"][-1], 2.0 * math.exp(-2.0), places=3)
        swp_res = run_numerical_solver({
            "mode": "sweep",
            "sweepKind": "expression",
            "expression": "a * x",
            "xRange": [0.0, 2.0, 10],
            "sweepParam": "a",
            "sweepValues": [1.0, 3.0],
        })
        self.assertAlmostEqual(swp_res["curves"][1]["y"][-1], 6.0, places=5)

        # 5. Statistics (Kruskal, Kendall, Permutation, 2-way ANOVA, Dist Fit) & Ridge / Fit Bands
        kr = run_statistical_test({"testType": "kruskal", "groups": [[1, 2, 3], [10, 11, 12], [20, 21, 22]]})
        self.assertTrue(kr["significant"])
        kt = run_statistical_test({"testType": "kendall", "groups": [[1, 2, 3, 4, 5], [2, 4, 6, 8, 10]]})
        self.assertAlmostEqual(kt["tau"], 1.0, places=6)
        pm = run_statistical_test({"testType": "permutation", "groups": [[1, 2, 3, 4], [10, 11, 12, 13]], "nPermutations": 300})
        self.assertLess(pm["pValue"], 0.05)
        tw = run_statistical_test({
            "testType": "two_way_anova",
            "factorA": ["Lo", "Lo", "Lo", "Lo", "Hi", "Hi", "Hi", "Hi"],
            "factorB": ["B1", "B1", "B2", "B2", "B1", "B1", "B2", "B2"],
            "values": [10, 11, 20, 21, 30, 31, 40, 41],
        })
        self.assertLess(tw["pFactorA"], 0.01)
        df = run_statistical_test({"testType": "dist_fit", "groups": [[1.2, 2.5, 3.1, 2.8, 3.5, 2.9, 2.2]]})
        self.assertEqual(len(df["candidates"]), 4)
        ridge = run_advanced_regression({"method": "ridge", "predictors": [[1, 2, 3, 4, 5], [2, 4, 6, 8, 10]], "y": [3, 5, 7, 9, 11], "alpha": 0.1})
        self.assertGreater(ridge["rSquared"], 0.99)
        fit_bands = fit_curve({"model": "linear", "x": [1, 2, 3, 4, 5], "y": [2.1, 3.9, 6.2, 7.9, 10.1]})
        self.assertEqual(len(fit_bands["curve"]["ci95Lower"]), len(fit_bands["curve"]["x"]))

        # 6. Dual-Axis Beam Ellipticity & Image Filters / Particles / Auto-Digitizer
        px = np.linspace(-3, 3, 40)
        pow_x = 0.1 + 5.0 * (1.0 + np.array([math.erf(math.sqrt(2) * v / 0.8) for v in px]))
        pow_y = 0.1 + 5.0 * (1.0 + np.array([math.erf(math.sqrt(2) * v / 1.6) for v in px]))
        ke_dual = analyze_knife_edge_beam({"position": px.tolist(), "power": pow_x.tolist(), "positionY": px.tolist(), "powerY": pow_y.tolist()})
        self.assertAlmostEqual(ke_dual["dualAxis"]["ellipticity"], 0.5, delta=0.03)
        self.assertEqual(len(ke_dual["dualAxis"]["reconstructed2DMatrix"]), 24)

        img_arr = np.zeros((40, 40), dtype=np.uint8)
        img_arr[6:12, 6:12] = 240
        img_arr[24:30, 26:32] = 240
        buf = io.BytesIO()
        Image.fromarray(img_arr, mode="L").save(buf, format="PNG")
        b64_dots = base64.b64encode(buf.getvalue()).decode("ascii")
        self.assertEqual(detect_image_particles({"base64": b64_dots})["particleCount"], 2)
        for img_op in ["median", "sobel", "canny", "otsu", "contrast_stretch", "background_subtract"]:
            self.assertEqual(process_image({"base64": b64_dots, "operation": img_op})["width"], 40)

        plot_img = np.full((50, 50), 255, dtype=np.uint8)
        for x_i in range(5, 45):
            plot_img[45 - x_i, x_i] = 10
        buf2 = io.BytesIO()
        Image.fromarray(plot_img, mode="L").save(buf2, format="PNG")
        b64_line = base64.b64encode(buf2.getvalue()).decode("ascii")
        dig = auto_digitize_curve({
            "base64": b64_line,
            "p1": {"px": 5, "py": 45},
            "p2": {"px": 45, "py": 45},
            "p3": {"px": 5, "py": 45},
            "p4": {"px": 5, "py": 5},
            "x1Data": 0.0,
            "x2Data": 10.0,
            "y1Data": 0.0,
            "y2Data": 10.0,
            "samples": 20,
        })
        self.assertGreater(dig["count"], 10)
        self.assertAlmostEqual(dig["points"][-1]["y"], dig["points"][-1]["x"], delta=0.8)

        # 7. New Matplotlib chart exports
        for ct in ["streamline", "pareto", "strip", "pp_plot", "rose", "residuals", "bode", "nyquist"]:
            g_svg = export_graph_or_figure({
                "format": "svg",
                "graph": {
                    "title": f"Test {ct}",
                    "chartType": ct,
                    "curves": [{"name": "S1", "x": [1, 2, 3, 4], "y": [2, 5, 3, 6], "z": [-10, -20, -45, -70], "xErr": [1, 0, -1, 0], "yErr": [0, 1, 0, -1], "color": "#1d4ed8"}],
                },
            })
            self.assertIn("<svg", base64.b64decode(g_svg["base64"]).decode("utf-8"))

        # 8. Publication EPS export, asymmetric error bars, colorbar, rich text, fillTo & bordered Figure Studio export
        eps_res = export_graph_or_figure({
            "format": "eps",
            "widthInches": 5.5,
            "heightInches": 4.0,
            "graph": {
                "title": "Decay \\alpha_1^2",
                "chartType": "line_symbol",
                "style": {
                    "fontSize": 11,
                    "titleFontSize": 14,
                    "titleColor": "#0f172a",
                    "showLegend": True,
                    "legendConfig": {"title": "Samples", "columns": 1, "borderWidth": 1},
                    "colorbar": {"enabled": True, "title": "Temp (K)", "cmap": "viridis", "vmin": 100, "vmax": 400},
                },
                "xAxis": {"title": "Voltage", "prefix": "$", "suffix": "V", "thousandsSep": True, "tickDirection": "both", "axisColor": "#334155"},
                "yAxis": {"title": "Current", "tickFormat": "fixed", "tickDecimals": 2},
                "curves": [
                    {
                        "name": "Run 1",
                        "x": [1, 2, 3, 4],
                        "y": [10.0, 20.0, 15.0, 30.0],
                        "yError": [1.5, 2.0, 1.0, 3.0],
                        "yErrorLow": [0.5, 0.8, 2.0, 1.0],
                        "symbol": "star",
                        "fillTo": "zero",
                        "fillColor": "#2563eb",
                        "fillOpacity": 0.2,
                        "color": "#1d4ed8",
                    },
                    {
                        "name": "Run 2",
                        "x": [1, 2, 3, 4],
                        "y": [8.0, 16.0, 19.0, 24.0],
                        "symbol": "hexagon",
                        "color": "#dc2626",
                    },
                ],
                "annotations": [
                    {"type": "callout", "text": "Peak \\lambda", "x": 2.0, "y": 20.0, "color": "#0f172a"},
                    {"type": "ellipse", "x": 1.5, "y": 15.0, "x2": 2.5, "y2": 25.0, "color": "#059669"},
                ],
            },
        })
        eps_text = base64.b64decode(eps_res["base64"]).decode("latin-1")
        self.assertIn("%!PS-Adobe", eps_text)

        fig_svg = export_graph_or_figure({
            "format": "svg",
            "widthInches": 8.0,
            "heightInches": 6.0,
            "figure": {
                "width": 1000,
                "height": 700,
                "backgroundColor": "#ffffff",
                "items": [
                    {
                        "id": "p1",
                        "type": "graph",
                        "graphId": "g1",
                        "x": 30,
                        "y": 30,
                        "width": 440,
                        "height": 300,
                        "zIndex": 1,
                        "panelBackground": "#f8fafc",
                        "borderColor": "#94a3b8",
                        "borderWidth": 1.2,
                    },
                    {"id": "l1", "type": "label", "text": "A", "x": 36, "y": 34, "width": 30, "height": 20, "zIndex": 2},
                    {"id": "r1", "type": "rect", "x": 45, "y": 45, "width": 120, "height": 60, "color": "#0f172a", "fillColor": "rgba(37, 99, 235, 0.12)", "zIndex": 3},
                    {"id": "sb1", "type": "scalebar", "x": 80, "y": 600, "width": 120, "height": 24, "scaleLength": 50, "scaleUnits": "µm", "zIndex": 4},
                ],
            },
            "graphsById": {
                "g1": {
                    "title": "Panel A",
                    "chartType": "line",
                    "curves": [{"name": "S", "x": [0, 1, 2], "y": [1, 3, 2], "color": "#0072B2"}],
                }
            },
        })
        self.assertIn("<svg", base64.b64decode(fig_svg["base64"]).decode("utf-8"))

    def test_exporter_skips_null_rows_and_synthesizes_index_x(self):
        res_sparse = export_graph_or_figure({
            "format": "svg",
            "widthInches": 5.0,
            "heightInches": 3.5,
            "graph": {
                "title": "Sparse Pairs",
                "chartType": "line_symbol",
                "xAxis": {"title": "X", "scale": "linear", "autoRange": True},
                "yAxis": {"title": "Y", "scale": "linear", "autoRange": True},
                "curves": [
                    {
                        "name": "Series 1",
                        "x": [1, 2, 3, 5, None, None, ""],
                        "y": [2, 4, 4, 6, None, 0, None],
                        "color": "#1d4ed8",
                        "symbol": "circle",
                    },
                    {
                        "name": "Index Only",
                        "x": [],
                        "y": [10, 20, None, 30],
                        "color": "#059669",
                    },
                ],
            },
        })
        svg_txt = base64.b64decode(res_sparse["base64"]).decode("utf-8")
        self.assertIn("<svg", svg_txt)
        self.assertIn("Sparse Pairs", svg_txt)

        res_3d = export_graph_or_figure({
            "format": "svg",
            "widthInches": 5.0,
            "heightInches": 4.0,
            "graph": {
                "title": "Scatter 3D",
                "chartType": "scatter3d",
                "xAxis": {"title": "X"},
                "yAxis": {"title": "Y"},
                "curves": [
                    {
                        "name": "3D Points",
                        "x": [1, 2, 3],
                        "y": [2, 3, 4],
                        "z": [5, 6, 7],
                        "color": "#1d4ed8",
                        "symbolSize": 5,
                    }
                ],
            },
        })
        self.assertIn("<svg", base64.b64decode(res_3d["base64"]).decode("utf-8"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
