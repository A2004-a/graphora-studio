"""Build the standalone frozen Scientific Kernel sidecar executable for Tauri bundling."""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ENGINE_DIR = ROOT / "engine"
ENTRYPOINT = ENGINE_DIR / "main.py"
BINARIES_DIR = ROOT / "src-tauri" / "binaries"
SIDECAR_CONF = ROOT / "src-tauri" / "tauri.sidecar.conf.json"

HIDDEN_MODULES = [
    "graphora_engine",
    "graphora_engine.calculus",
    "graphora_engine.data_explorer",
    "graphora_engine.exporter",
    "graphora_engine.fft_signal",
    "graphora_engine.fitting",
    "graphora_engine.image_ops",
    "graphora_engine.importer",
    "graphora_engine.lab_physics",
    "graphora_engine.matrix_ops",
    "graphora_engine.numerical_lab",
    "graphora_engine.peaks",
    "graphora_engine.regression_advanced",
    "graphora_engine.report_export",
    "graphora_engine.scripting",
    "graphora_engine.server",
    "graphora_engine.signal_advanced",
    "graphora_engine.statistics_engine",
    "graphora_engine.symbolic_math",
    "graphora_engine.units",
    "graphora_engine.validation",
    "scipy._cyutility",
    "scipy.special._cdflib",
    "sklearn.utils._typedefs",
    "sklearn.neighbors._partition_nodes",
]


def detect_rust_target_triple(explicit: str | None = None) -> str:
    if explicit:
        return explicit.strip()
    env_triple = os.environ.get("TAURI_TARGET_TRIPLE") or os.environ.get("CARGO_BUILD_TARGET")
    if env_triple:
        return env_triple.strip()
    out = subprocess.check_output(["rustc", "-vV"], text=True)
    for line in out.splitlines():
        if line.startswith("host:"):
            return line.split(":", 1)[1].strip()
    raise RuntimeError("Could not determine Rust host target triple from `rustc -vV`.")


def build_sidecar(target_triple: str) -> Path:
    BINARIES_DIR.mkdir(parents=True, exist_ok=True)
    ext = ".exe" if "windows" in target_triple or (os.name == "nt" and target_triple == "") else ""
    dest_path = BINARIES_DIR / f"graphora-engine-{target_triple}{ext}"

    work_dir = ROOT / "build" / "pyinstaller-work"
    dist_dir = ROOT / "build" / "pyinstaller-dist"
    spec_dir = ROOT / "build" / "pyinstaller-spec"
    for folder in (work_dir, dist_dir, spec_dir):
        folder.mkdir(parents=True, exist_ok=True)

    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onefile",
        "--name",
        "graphora-engine",
        "--paths",
        str(ENGINE_DIR),
        "--distpath",
        str(dist_dir),
        "--workpath",
        str(work_dir),
        "--specpath",
        str(spec_dir),
        "--collect-submodules",
        "graphora_engine",
        "--collect-submodules",
        "scipy",
        "--collect-data",
        "matplotlib",
    ]
    if os.name == "nt":
        cmd.append("--noconsole")
    for mod in HIDDEN_MODULES:
        cmd.extend(["--hidden-import", mod])
    cmd.append(str(ENTRYPOINT))

    subprocess.run(cmd, cwd=str(ROOT), check=True)

    built_bin = dist_dir / f"graphora-engine{ext}"
    if not built_bin.is_file():
        raise FileNotFoundError(f"Expected PyInstaller binary missing: {built_bin}")
    shutil.copy2(built_bin, dest_path)
    if os.name != "nt":
        dest_path.chmod(dest_path.stat().st_mode | 0o755)

    SIDECAR_CONF.write_text(
        json.dumps({"bundle": {"externalBin": ["binaries/graphora-engine"]}}, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"Built sidecar: {dest_path}")
    print(f"Wrote Tauri sidecar override config: {SIDECAR_CONF}")
    return dest_path


def clean_artifacts() -> None:
    for path in (ROOT / "build", BINARIES_DIR, SIDECAR_CONF):
        if path.is_dir():
            shutil.rmtree(path, ignore_errors=True)
        elif path.is_file():
            path.unlink(missing_ok=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Build standalone Graphora Scientific Kernel sidecar binary.")
    parser.add_argument("--target", help="Explicit Rust target triple (e.g. x86_64-pc-windows-msvc)")
    parser.add_argument("--clean", action="store_true", help="Remove generated PyInstaller and sidecar artifacts")
    args = parser.parse_args()

    if args.clean:
        clean_artifacts()
        print("Cleaned sidecar build artifacts.")
        return 0

    triple = detect_rust_target_triple(args.target)
    build_sidecar(triple)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
