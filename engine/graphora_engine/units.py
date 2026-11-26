"""Scientific unit registry, affine temperature conversion, and dimensional validation."""

from __future__ import annotations

from typing import Any

from .validation import ValidationError, safe_json_list

# Unit definitions: unit_name -> (dimension, factor_to_si, offset_to_si)
# For non-affine units: si_val = val * factor
# For affine temperature: K = C + 273.15, K = (F - 32)*5/9 + 273.15
UNIT_REGISTRY: dict[str, tuple[str, float, float]] = {
    # Length (SI: m)
    "m": ("length", 1.0, 0.0),
    "km": ("length", 1e3, 0.0),
    "cm": ("length", 1e-2, 0.0),
    "mm": ("length", 1e-3, 0.0),
    "um": ("length", 1e-6, 0.0),
    "µm": ("length", 1e-6, 0.0),
    "nm": ("length", 1e-9, 0.0),
    "pm": ("length", 1e-12, 0.0),
    "A": ("length", 1e-10, 0.0),
    "in": ("length", 0.0254, 0.0),
    # Time (SI: s)
    "s": ("time", 1.0, 0.0),
    "ms": ("time", 1e-3, 0.0),
    "us": ("time", 1e-6, 0.0),
    "µs": ("time", 1e-6, 0.0),
    "ns": ("time", 1e-9, 0.0),
    "min": ("time", 60.0, 0.0),
    "h": ("time", 3600.0, 0.0),
    # Mass (SI: kg)
    "kg": ("mass", 1.0, 0.0),
    "g": ("mass", 1e-3, 0.0),
    "mg": ("mass", 1e-6, 0.0),
    "ug": ("mass", 1e-9, 0.0),
    "µg": ("mass", 1e-9, 0.0),
    # Temperature (SI: K)
    "K": ("temperature", 1.0, 0.0),
    "C": ("temperature", 1.0, 273.15),
    "°C": ("temperature", 1.0, 273.15),
    "degC": ("temperature", 1.0, 273.15),
    "F": ("temperature", 5.0 / 9.0, 273.15 - 32.0 * 5.0 / 9.0),
    "°F": ("temperature", 5.0 / 9.0, 273.15 - 32.0 * 5.0 / 9.0),
    # Electric Current (SI: A_curr)
    "A_curr": ("current", 1.0, 0.0),
    "Amp": ("current", 1.0, 0.0),
    "mA": ("current", 1e-3, 0.0),
    "uA": ("current", 1e-6, 0.0),
    "µA": ("current", 1e-6, 0.0),
    "nA": ("current", 1e-9, 0.0),
    # Voltage (SI: V)
    "V": ("voltage", 1.0, 0.0),
    "kV": ("voltage", 1e3, 0.0),
    "mV": ("voltage", 1e-3, 0.0),
    "uV": ("voltage", 1e-6, 0.0),
    "µV": ("voltage", 1e-6, 0.0),
    # Resistance (SI: Ohm)
    "Ohm": ("resistance", 1.0, 0.0),
    "Ω": ("resistance", 1.0, 0.0),
    "kOhm": ("resistance", 1e3, 0.0),
    "MOhm": ("resistance", 1e6, 0.0),
    # Energy (SI: J)
    "J": ("energy", 1.0, 0.0),
    "kJ": ("energy", 1e3, 0.0),
    "mJ": ("energy", 1e-3, 0.0),
    "uJ": ("energy", 1e-6, 0.0),
    "eV": ("energy", 1.602176634e-19, 0.0),
    "keV": ("energy", 1.602176634e-16, 0.0),
    "cal": ("energy", 4.184, 0.0),
    # Frequency (SI: Hz)
    "Hz": ("frequency", 1.0, 0.0),
    "kHz": ("frequency", 1e3, 0.0),
    "MHz": ("frequency", 1e6, 0.0),
    "GHz": ("frequency", 1e9, 0.0),
    "THz": ("frequency", 1e12, 0.0),
    # Pressure (SI: Pa)
    "Pa": ("pressure", 1.0, 0.0),
    "kPa": ("pressure", 1e3, 0.0),
    "MPa": ("pressure", 1e6, 0.0),
    "bar": ("pressure", 1e5, 0.0),
    "mbar": ("pressure", 1e2, 0.0),
    "atm": ("pressure", 101325.0, 0.0),
    "Torr": ("pressure", 101325.0 / 760.0, 0.0),
    "psi": ("pressure", 6894.757293168, 0.0),
    # Force (SI: N)
    "N": ("force", 1.0, 0.0),
    "kN": ("force", 1e3, 0.0),
    "mN": ("force", 1e-3, 0.0),
    "dyn": ("force", 1e-5, 0.0),
    # Power (SI: W)
    "W": ("power", 1.0, 0.0),
    "kW": ("power", 1e3, 0.0),
    "mW": ("power", 1e-3, 0.0),
    "uW": ("power", 1e-6, 0.0),
    "µW": ("power", 1e-6, 0.0),
    "nW": ("power", 1e-9, 0.0),
    # Angle (SI: rad)
    "rad": ("angle", 1.0, 0.0),
    "mrad": ("angle", 1e-3, 0.0),
    "deg": ("angle", 3.141592653589793 / 180.0, 0.0),
    "°": ("angle", 3.141592653589793 / 180.0, 0.0),
}


def list_supported_units() -> dict[str, list[str]]:
    by_dim: dict[str, list[str]] = {}
    for unit, (dim, _, _) in UNIT_REGISTRY.items():
        by_dim.setdefault(dim, []).append(unit)
    return by_dim


def convert_units(payload: dict[str, Any]) -> dict[str, Any]:
    """Convert scalar or column array between dimensionally compatible units."""
    from_unit = (payload.get("fromUnit") or "").strip()
    to_unit = (payload.get("toUnit") or "").strip()
    if from_unit not in UNIT_REGISTRY:
        raise ValidationError(f"Unknown source unit '{from_unit}'.")
    if to_unit not in UNIT_REGISTRY:
        raise ValidationError(f"Unknown target unit '{to_unit}'.")

    dim_a, f_a, off_a = UNIT_REGISTRY[from_unit]
    dim_b, f_b, off_b = UNIT_REGISTRY[to_unit]
    if dim_a != dim_b:
        raise ValidationError(
            f"Incompatible unit dimensions: '{from_unit}' ({dim_a}) cannot be converted to '{to_unit}' ({dim_b})."
        )

    values = payload.get("values")
    if values is None:
        val = float(payload.get("value", 0.0))
        si = val * f_a + off_a
        converted = float(f"{(si - off_b) / f_b:.12g}")
        return {"fromUnit": from_unit, "toUnit": to_unit, "dimension": dim_a, "value": converted}

    out: list[float | None] = []
    for item in values:
        if item is None:
            out.append(None)
            continue
        try:
            num = float(item)
        except (TypeError, ValueError):
            out.append(None)
            continue
        si = num * f_a + off_a
        out.append(float(f"{(si - off_b) / f_b:.12g}"))

    return {
        "fromUnit": from_unit,
        "toUnit": to_unit,
        "dimension": dim_a,
        "values": safe_json_list(out),
    }
