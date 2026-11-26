"""End-to-end integration test driving live GRAPHORA STUDIO UI + Python Scientific Kernel."""

from __future__ import annotations

import os
import socket
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
ARTIFACT_DIR = ROOT / "test-results"
_DIRECT_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def wait_for_http(url: str, timeout_s: float = 20.0) -> None:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            with _DIRECT_OPENER.open(url, timeout=2) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.3)
    raise RuntimeError(f"Timed out waiting for {url}")


def main() -> None:
    ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)
    kernel_port = _find_free_port()
    vite_port = _find_free_port()
    env = os.environ.copy()
    env["PYTHONPATH"] = str(ROOT / "engine")
    env["PYTHONDONTWRITEBYTECODE"] = "1"
    env["GRAPHORA_API_PORT"] = str(kernel_port)

    kernel_proc = subprocess.Popen(
        [sys.executable, "-m", "graphora_engine.server", "--port", str(kernel_port)],
        cwd=str(ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )
    import shutil

    vite_bin = ROOT / "node_modules" / "vite" / "bin" / "vite.js"
    node_exe = shutil.which("node")
    vite_cmd = (
        [node_exe, str(vite_bin), "--host", "127.0.0.1", "--port", str(vite_port), "--strictPort"]
        if vite_bin.exists() and node_exe
        else ["cmd", "/c", "npm", "run", "dev", "--", "--host", "127.0.0.1", "--port", str(vite_port), "--strictPort"]
    )
    vite_proc = subprocess.Popen(
        vite_cmd,
        cwd=str(ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
    )

    try:
        try:
            wait_for_http(f"http://127.0.0.1:{kernel_port}/api/v1/health", timeout_s=30)
            wait_for_http(f"http://127.0.0.1:{vite_port}/", timeout_s=30)
        except Exception:
            if kernel_proc.poll() is not None and kernel_proc.stderr is not None:
                print("Kernel stderr:", kernel_proc.stderr.read().decode(errors="replace"))
            if vite_proc.poll() is not None and vite_proc.stderr is not None:
                print("Vite stderr:", vite_proc.stderr.read().decode(errors="replace"))
            raise
        print(f"Servers online: Kernel :{kernel_port} + Vite :{vite_port}")

        console_errors: list[str] = []
        page_errors: list[str] = []

        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            page = browser.new_page(viewport={"width": 1440, "height": 900})
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            page.goto(f"http://127.0.0.1:{vite_port}/", wait_until="networkidle")
            page.wait_for_timeout(800)

            # 1. Verify boot title, Kernel Ready badge, and initial workbook
            assert "GRAPHORA STUDIO" in page.title()
            page.get_by_text("Kernel Ready").wait_for(timeout=8000)
            page.screenshot(path=str(ARTIFACT_DIR / "01_initial_workspace.png"))

            # 2. Load Sample: Gaussian Laser Beam Knife-Edge via Samples & Start modal
            page.get_by_role("button", name="Samples & Start").click()
            page.get_by_text("Gaussian Laser Beam Knife-Edge").wait_for()
            page.get_by_role("button", name="Load Sample Dataset").first.click()
            page.wait_for_timeout(600)
            page.screenshot(path=str(ARTIFACT_DIR / "02_sample_beam_loaded.png"))

            # 3. Switch to Analysis ribbon and run Knife-Edge Laser Beam Lab
            page.get_by_role("button", name="Analysis", exact=True).click()
            page.get_by_role("button", name="Knife-Edge Laser Lab").click()
            page.get_by_role("button", name="Analyze Beam").click()
            page.get_by_text("Integrated erf Model (Primary)").wait_for(timeout=10000)
            # Verify beam radius ~ 1.25 mm computed accurately
            import re
            body_txt = page.locator(".modal-window").inner_text()
            m = re.search(r"Beam Radius w \(1/e²\)\s+([0-9.]+)", body_txt)
            assert m is not None, f"Could not find Beam Radius in modal: {body_txt}"
            w_est = float(m.group(1))
            assert 1.24 <= w_est <= 1.26, f"Expected beam radius ~1.25 mm, got {w_est}"
            page.get_by_role("button", name="Plot Beam & Save Report").click()
            page.wait_for_timeout(600)
            page.screenshot(path=str(ARTIFACT_DIR / "03_knife_edge_plot.png"))

            # 4. Run Nonlinear Gaussian Curve Fit on the Peak Spectroscopy sample
            page.get_by_role("button", name="Home", exact=True).click()
            page.get_by_role("button", name="Samples & Start").click()
            page.get_by_role("button", name="Load Sample Dataset").nth(1).click()
            page.wait_for_timeout(500)

            page.get_by_role("button", name="Analysis", exact=True).click()
            page.get_by_role("button", name="Peak Analysis").click()
            page.get_by_role("button", name="Detect Peaks").click()
            page.get_by_role("cell", name="505", exact=False).wait_for(timeout=10000)
            page.get_by_role("button", name="Annotate & Save Report").click()
            page.wait_for_timeout(500)

            # 4b. Run Nonlinear Multi-Gaussian Curve Fit on the 3-peak spectrum
            page.get_by_role("button", name="Analysis", exact=True).click()
            page.get_by_role("button", name="Nonlinear Curve Fit").click()
            page.get_by_label("Mathematical Model").select_option("multi_gaussian")
            page.get_by_label("Number of Peaks").fill("3")
            page.get_by_role("button", name="Execute Fit").click()
            page.get_by_text("Converged: true").wait_for(timeout=10000)
            fit_banner = page.locator(".modal-window .alert-info").inner_text()
            r2_m = re.search(r"R²=([0-9.]+)", fit_banner)
            assert r2_m is not None and float(r2_m.group(1)) > 0.96, f"Expected R² > 0.96 on 3-peak fit, got {fit_banner}"
            page.get_by_role("button", name="Overlay on Graph & Save Report").click()
            page.wait_for_timeout(500)

            # 5. Open Figure Studio and add a panel
            page.get_by_role("button", name="Tools", exact=True).click()
            page.get_by_role("button", name="Figure Composition Studio").click()
            page.get_by_role("button", name="Add Graph Panel").click()
            page.get_by_role("button", name="Auto-Grid Layout").click()
            page.screenshot(path=str(ARTIFACT_DIR / "04_figure_studio.png"))

            # 6. Toggle Dark Theme and inspect UI
            page.locator('button[title^="Theme:"]').click()
            page.wait_for_timeout(300)
            page.screenshot(path=str(ARTIFACT_DIR / "05_dark_theme.png"))

            # 7. Verify Import Wizard with pasted CSV data
            page.get_by_role("button", name="Home", exact=True).click()
            page.get_by_role("button", name="Import Data").click()
            page.locator("textarea").fill("Time,Voltage\n0.0,1.0\n0.5,2.5\n1.0,4.0\n")
            page.get_by_text("Detected: TXT").wait_for(timeout=8000)
            page.get_by_role("button", name="Import Into New Workbook").click()
            page.wait_for_timeout(500)
            inspector_text = page.locator(".side-pane.right").inner_text()
            wb_input_val = page.locator(".side-pane.right input").first.input_value()
            assert "WORKBOOK" in inspector_text and wb_input_val == "pasted_data", (
                f"Expected inspector synced to imported workbook, got: {inspector_text} / {wb_input_val}"
            )
            page.screenshot(path=str(ARTIFACT_DIR / "06_imported_workbook.png"))

            # 8. Verify Workbook Formula Bar & Undo/Redo
            page.locator('input[aria-label="Formula bar"]').fill("=A1*10 + B1")
            page.get_by_role("button", name="Apply Cell").click()
            page.wait_for_timeout(200)
            page.get_by_role("button", name="Undo (Ctrl+Z)").click()
            page.wait_for_timeout(200)

            # 9. Verify FFT Sample & Spectral Analysis
            page.get_by_role("button", name="Home", exact=True).click()
            page.get_by_role("button", name="Samples & Start").click()
            page.get_by_role("button", name="Load Sample Dataset").nth(2).click()
            page.wait_for_timeout(400)
            page.get_by_role("button", name="Analysis", exact=True).click()
            page.get_by_role("button", name="FFT & Spectrum").click()
            page.get_by_role("button", name="Compute Spectrum").click()
            page.get_by_text("Dominant Peak = 35").wait_for(timeout=10000)
            page.get_by_role("button", name="Create Spectrum Worksheet & Plot").click()
            page.wait_for_timeout(400)

            # 10. Verify Matrix creation, Transpose, Linear Algebra & Heatmap plot
            page.get_by_role("button", name="Matrix", exact=True).click()
            page.get_by_role("button", name="New 2D Matrix").click()
            page.get_by_role("button", name="Transpose").click()
            page.wait_for_timeout(300)
            page.get_by_role("button", name="Eigen").click()
            page.get_by_text("Eigenvalues:").wait_for(timeout=6000)
            page.get_by_role("button", name="Heatmap", exact=True).click()
            page.wait_for_timeout(300)

            # 11. Verify Statistics Modal (Descriptive Stats)
            page.get_by_role("button", name="Statistics", exact=True).click()
            page.get_by_role("button", name="Descriptive Stats").click()
            page.get_by_role("button", name="Run Analysis & Save").click()
            page.get_by_text("descriptive").first.wait_for(timeout=10000)
            page.get_by_role("button", name="Close", exact=True).click()

            # 12. Verify Signal Spectrogram Modal on FFT Time Series
            page.get_by_role("button", name="Analysis", exact=True).click()
            page.get_by_role("button", name="Spectrogram & Filter").click()
            page.locator(".modal-window select").first.select_option("spectrogram")
            page.get_by_role("button", name="Execute Signal Analysis").click()
            page.locator(".modal-window pre").wait_for(timeout=10000)
            page.get_by_role("button", name="Close", exact=True).click()

            # 13. Verify Data Explorer, Compare, ECDF Graph, Sec Y Axis & Box Zoom
            page.get_by_role("button", name="Data", exact=True).click()
            page.get_by_role("button", name="Data Explorer & Compare").click()
            page.get_by_text("Column Quality & Outlier Diagnostics").wait_for(timeout=10000)
            page.get_by_role("button", name="Dataset Comparison").click()
            page.get_by_role("button", name="Compare", exact=True).click()
            page.get_by_text("Pearson r").wait_for(timeout=10000)
            page.get_by_role("button", name="Close", exact=True).click()

            page.get_by_role("button", name="Plot", exact=True).click()
            page.get_by_role("button", name="ECDF", exact=True).click()
            page.wait_for_timeout(300)
            page.get_by_role("button", name="+ Sec Y").click()
            page.get_by_role("button", name="- Sec Y").wait_for(timeout=4000)
            page.get_by_role("button", name="Box Zoom").click()
            canvas_box = page.locator("canvas").first.bounding_box()
            assert canvas_box is not None
            page.mouse.move(canvas_box["x"] + 150, canvas_box["y"] + 120)
            page.mouse.down()
            page.mouse.move(canvas_box["x"] + 300, canvas_box["y"] + 240)
            page.mouse.up()
            page.get_by_role("button", name="Zoom Back").wait_for(timeout=4000)
            page.get_by_role("button", name="Zoom Back").click()
            page.get_by_role("button", name="Auto-Fit").click()

            # 14. Verify Scientific Symbolic Calculator & SI Unit Converter
            page.get_by_role("button", name="Analysis", exact=True).click()
            page.get_by_role("button", name="Calculator & Units").click()
            page.get_by_role("button", name="Compute", exact=True).click()
            page.get_by_text("Result:").wait_for(timeout=10000)
            page.get_by_role("button", name="SI & Lab Unit Converter").click()
            page.locator(".modal-window input").first.fill("2.5")
            page.get_by_role("button", name="Convert", exact=True).click()
            page.get_by_text("2500 um").wait_for(timeout=10000)
            page.get_by_role("button", name="Close", exact=True).click()

            # 15. Verify Multiple OLS Regression & Monte Carlo Simulation
            page.get_by_role("button", name="Analysis", exact=True).click()
            page.get_by_role("button", name="Multiple OLS / Monte Carlo").click()
            pred_cb = page.locator(".modal-window input[type='checkbox']").first
            if not pred_cb.is_checked():
                pred_cb.check()
            page.get_by_role("button", name="Run Regression").click()
            page.locator(".modal-window pre", has_text="rSquared").wait_for(timeout=10000)
            page.get_by_role("button", name="Monte Carlo & Bootstrap").click()
            page.get_by_role("button", name="Run Simulation").click()
            page.locator(".modal-window pre", has_text="ci95Lower").wait_for(timeout=10000)
            page.get_by_role("button", name="Close", exact=True).click()

            # 16. Verify Batch Multi-Dataset Analysis
            page.get_by_role("button", name="Analysis", exact=True).click()
            page.get_by_role("button", name="Batch Analysis").click()
            batch_cb = page.locator(".modal-window input[type='checkbox']").first
            if not batch_cb.is_checked():
                batch_cb.check()
            page.get_by_role("button", name="Run Batch").click()
            page.locator(".modal-window .badge-success", has_text="OK").first.wait_for(timeout=10000)
            page.get_by_role("button", name="Close", exact=True).click()

            # 17. Verify Lab Report Export & Preferences Keyboard Shortcuts
            page.get_by_role("button", name="Tools", exact=True).click()
            page.get_by_role("button", name="Lab Report").click()
            page.get_by_role("button", name="Insert Analysis Summaries").click()
            assert "Verified Analysis Results" in page.locator(".doc-viewport textarea").input_value()
            page.get_by_role("button", name="Export HTML").click()
            page.wait_for_timeout(400)
            page.get_by_role("button", name="View", exact=True).click()
            page.get_by_role("button", name="Preferences").click()
            page.get_by_text("Keyboard Shortcuts").wait_for(timeout=5000)
            page.get_by_role("button", name="Done", exact=True).click()

            # 18. Verify Calculus & Butterworth Filter Modal
            page.get_by_role("button", name="Analysis", exact=True).click()
            page.get_by_role("button", name="Calculus & Filter").click()
            page.locator(".modal-window select").nth(2).select_option("filter")
            page.get_by_role("button", name="Compute & Append Derived Column").click()
            page.get_by_text("Added derived column").wait_for(timeout=10000)
            page.get_by_role("button", name="Close", exact=True).click()

            # 19. Verify Template Save & Style Template Manager
            page.get_by_role("button", name="Tools", exact=True).click()
            page.get_by_role("button", name="Save Template Preset").click()
            page.get_by_role("button", name="Templates & Presets").click()
            page.get_by_text("Graph & Style Template Manager").wait_for(timeout=5000)
            page.get_by_role("button", name="Apply", exact=True).first.click()

            # 20. Verify Python Automation Script Runner
            page.get_by_role("button", name="Tools", exact=True).click()
            page.get_by_role("button", name="Python Automation Script").click()
            page.locator(".doc-viewport input[type='checkbox']").check()
            page.get_by_role("button", name="Run Script").click()
            page.locator(".doc-viewport").get_by_text("Sheets:").wait_for(timeout=10000)

            # 21. Verify Image Analysis Processing & Graph Plot Digitizer
            import io
            from PIL import Image as PilImage

            img_buf = io.BytesIO()
            PilImage.new("RGB", (200, 160), color=(240, 240, 240)).save(img_buf, format="PNG")
            page.locator('input[type="file"][accept*="image/png"]').set_input_files(
                {"name": "synthetic_curve.png", "mimeType": "image/png", "buffer": img_buf.getvalue()}
            )
            page.get_by_role("button", name="Grayscale").wait_for(timeout=10000)
            page.get_by_role("button", name="Grayscale").click()
            page.get_by_text("Mode / Type: L").wait_for(timeout=6000)
            page.get_by_role("button", name="Rotate 90°").click()
            page.get_by_text("160 × 200 px").wait_for(timeout=6000)
            page.get_by_role("button", name="Plot Digitizer", exact=True).click()
            img_box = page.locator(".doc-viewport canvas").first.bounding_box()
            assert img_box is not None
            w_px, h_px = img_box["width"], img_box["height"]
            for fx, fy in [(0.15, 0.85), (0.85, 0.85), (0.15, 0.85), (0.15, 0.15), (0.35, 0.65), (0.70, 0.35)]:
                page.mouse.click(img_box["x"] + w_px * fx, img_box["y"] + h_px * fy)
            page.get_by_text("Pick Points (2)").wait_for(timeout=4000)
            page.get_by_role("button", name="Extract to Workbook & Plot").click()
            page.get_by_role("button", name="Auto-Fit").wait_for(timeout=6000)

            # 22. Verify Publication Graph SVG Export
            page.get_by_role("button", name="Export", exact=True).click()
            page.get_by_role("button", name="Export Graph / Figure (SVG, PDF, PNG, TIFF)").click()
            page.get_by_role("button", name="Export File").click()
            page.wait_for_timeout(400)

            # 23. Verify Numerical ODE Solver & Parameter Sweep Save to Plot
            page.get_by_role("button", name="Analysis", exact=True).click()
            page.get_by_role("button", name="ODE / Root Solver").click()
            page.get_by_role("button", name="Run Solver").click()
            page.get_by_text("Integrated").wait_for(timeout=10000)
            page.get_by_role("button", name="Save to Workbook & Plot").click()
            page.wait_for_timeout(400)

            # 24. Verify Visual Workflow Pipeline Builder execution
            page.get_by_role("button", name="Tools", exact=True).click()
            page.get_by_role("button", name="Visual Workflow Builder").click()
            page.get_by_role("button", name="Execute Pipeline").click()
            page.locator(".doc-viewport .badge-success", has_text="DONE").first.wait_for(timeout=12000)

            # 25. Verify Workbook Data Cleaning Modal & Outlier Highlighter
            page.locator(".doc-tab", has_text="Simulation").first.click()
            page.get_by_role("button", name="Clean & Math").click()
            page.get_by_role("button", name="Missing Imputation").click()
            page.get_by_role("button", name="Close", exact=True).click()
            page.get_by_role("button", name="Outliers").click()

            # 26. Verify Ctrl+K Command Palette & Experimental Lab Templates
            page.get_by_role("button", name="Ctrl+K").click()
            page.locator('input[aria-label="Command palette search"]').fill("Experiment")
            page.keyboard.press("Enter")
            page.get_by_text("Experimental Research Lab Templates").wait_for(timeout=5000)
            page.get_by_role("button", name="Launch Experiment Workspace").first.click()
            page.wait_for_timeout(400)

            # 27. Verify Precision Graph Editor (Objects, Rulers, Grid, Snap) & Multi-Panel Figure Composer + EPS Preview
            page.get_by_role("button", name="Plot", exact=True).click()
            page.get_by_role("button", name="Line + Symbol", exact=True).click()
            page.get_by_role("button", name="Objects", exact=True).click()
            page.get_by_text("Graph Objects & Layers").wait_for(timeout=5000)
            page.get_by_role("button", name="Rulers", exact=True).click()
            page.get_by_role("button", name="Grid", exact=True).click()
            page.get_by_role("button", name="Snap", exact=True).click()

            page.get_by_role("button", name="Tools", exact=True).click()
            page.get_by_role("button", name="Figure Composition Studio").click()
            page.get_by_text("Figure Objects & Layers").wait_for(timeout=5000)
            page.get_by_role("button", name="Add Graph Panel").click()
            page.get_by_role("button", name="+ Shape").click()
            page.get_by_role("button", name="Link Axes").click()
            page.get_by_text("Opt-In Link Axes Across Panels:").wait_for(timeout=4000)
            page.get_by_role("button", name="Export Multi-Panel Figure").click()
            page.get_by_role("button", name="Preview Render").click()
            page.locator('img[alt="Export Render Preview"]').wait_for(timeout=12000)
            page.locator(".modal-window select").nth(3).select_option("eps")
            page.get_by_role("button", name="Export File").click()
            page.wait_for_timeout(400)

            browser.close()

        assert not page_errors, f"Uncaught page errors: {page_errors}"
        assert not console_errors, f"Browser console errors: {console_errors}"
        print("E2E Playwright Suite PASSED cleanly (0 console errors, 0 page errors).")
    finally:
        for proc in (vite_proc, kernel_proc):
            if proc.poll() is None:
                proc.terminate()
                try:
                    proc.wait(timeout=3)
                    continue
                except subprocess.TimeoutExpired:
                    pass
                if os.name == "nt":
                    try:
                        subprocess.run(
                            ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                            stdout=subprocess.DEVNULL,
                            stderr=subprocess.DEVNULL,
                            timeout=4,
                            check=False,
                        )
                    except Exception:
                        pass
                try:
                    proc.kill()
                    proc.wait(timeout=2)
                except Exception:
                    pass
        if "--cleanup" in sys.argv and ARTIFACT_DIR.exists():
            import shutil
            shutil.rmtree(ARTIFACT_DIR, ignore_errors=True)


if __name__ == "__main__":
    main()
