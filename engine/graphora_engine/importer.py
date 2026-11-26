"""Scientific data import engine supporting CSV, TSV, TXT, JSON, XLSX, and Clipboard."""

from __future__ import annotations

import base64
import csv
import io
import json
import re
import zipfile
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from xml.etree import ElementTree as ET

from .validation import ValidationError

MISSING_TOKENS = {"", "na", "n/a", "nan", "null", "none", "#n/a", "#na", "--"}
EXCEL_EPOCH = datetime(1899, 12, 30)


def _detect_encoding(raw_bytes: bytes) -> str:
    if raw_bytes.startswith(b"\xef\xbb\xbf"):
        return "utf-8-sig"
    if raw_bytes.startswith((b"\xff\xfe", b"\xfe\xff")):
        return "utf-16"
    for enc in ("utf-8", "cp1252", "latin-1"):
        try:
            raw_bytes.decode(enc)
            return enc
        except UnicodeDecodeError:
            continue
    return "latin-1"


def _detect_delimiter(sample_lines: list[str]) -> str:
    text = "\n".join(sample_lines)
    candidates = [",", "\t", ";", "|"]
    counts = {d: sum(line.count(d) for line in sample_lines) for d in candidates}
    best_delim = max(candidates, key=lambda d: counts[d])
    if counts[best_delim] > 0:
        try:
            dialect = csv.Sniffer().sniff(text, delimiters=",\t;|")
            return dialect.delimiter
        except csv.Error:
            return best_delim
    # Whitespace-delimited scientific TXT fallback
    if any(re.search(r"\S+\s{2,}\S+|\S+\s+\S+", line.strip()) for line in sample_lines if line.strip()):
        return "whitespace"
    return ","


def _detect_decimal(rows: list[list[str]], delimiter: str) -> str:
    if delimiter == ",":
        return "."
    comma_nums = 0
    dot_nums = 0
    for row in rows[:50]:
        for cell in row:
            c = cell.strip()
            if re.fullmatch(r"[+-]?\d+,\d+(?:[eE][+-]?\d+)?", c):
                comma_nums += 1
            elif re.fullmatch(r"[+-]?\d+\.\d+(?:[eE][+-]?\d+)?", c):
                dot_nums += 1
    return "," if comma_nums > dot_nums else "."


def _parse_cell(
    raw: Any,
    *,
    decimal_sep: str = ".",
) -> tuple[Any, str]:
    """Parse cell text/value into typed Python value + inferred kind."""
    if raw is None:
        return None, "missing"
    if isinstance(raw, bool):
        return raw, "boolean"
    if isinstance(raw, int):
        return raw, "integer"
    if isinstance(raw, float):
        if raw != raw:
            return None, "missing"
        return raw, "float"

    s = str(raw).strip()
    if s.lower() in MISSING_TOKENS:
        return None, "missing"
    if s.lower() in {"true", "false"}:
        return s.lower() == "true", "boolean"

    norm = s
    if decimal_sep == "," and "," in norm and "." not in norm:
        norm = norm.replace(",", ".", 1)
    elif decimal_sep == "." and re.fullmatch(r"[+-]?\d{1,3}(,\d{3})+(\.\d+)?", norm):
        norm = norm.replace(",", "")

    if re.fullmatch(r"[+-]?\d+", norm):
        try:
            return int(norm), "integer"
        except ValueError:
            pass
    try:
        val = float(norm)
        if val == val and abs(val) != float("inf"):
            return val, "float"
    except ValueError:
        pass

    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%d-%m-%Y", "%m/%d/%Y", "%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S"):
        try:
            dt = datetime.strptime(s, fmt)
            return dt.isoformat(), "date" if "H" not in fmt else "time"
        except ValueError:
            continue

    if re.fullmatch(r"\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?", s):
        return s, "time"

    return s, "text"


def _infer_column_type(kinds: list[str]) -> str:
    non_missing = [k for k in kinds if k != "missing"]
    if not non_missing:
        return "text"
    unique = set(non_missing)
    if unique <= {"integer"}:
        return "integer"
    if unique <= {"integer", "float"}:
        return "float"
    if unique == {"boolean"}:
        return "boolean"
    if unique <= {"date", "time"}:
        return "date" if "date" in unique else "time"
    if len(unique) == 1:
        return non_missing[0]
    if unique <= {"integer", "float", "text"}:
        return "text"
    return "text"


def _suggest_role(index: int, name: str, data_type: str, assigned_x: bool) -> tuple[str, bool]:
    low = name.lower()
    if "err" in low or "uncertainty" in low or "sigma" in low:
        if "x" in low:
            return "X Error", assigned_x
        return "Y Error", assigned_x
    if "weight" in low or low == "w":
        return "Weight", assigned_x
    if "label" in low or "sample" in low or "id" == low:
        return "Label", assigned_x
    if data_type in {"date", "time"}:
        return ("Date" if data_type == "date" else "Time"), assigned_x
    if data_type in {"integer", "float"}:
        if not assigned_x:
            return "X", True
        return "Y", assigned_x
    if index == 0 and data_type == "text":
        return "Category", assigned_x
    return "Label", assigned_x


def _col_ref_to_idx(ref: str) -> int:
    letters = re.match(r"([A-Za-z]+)", ref)
    if not letters:
        return 0
    idx = 0
    for ch in letters.group(1).upper():
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return idx - 1


def _read_xlsx_sheets(raw_bytes: bytes) -> dict[str, list[list[Any]]]:
    """Minimal reliable XLSX reader using stdlib zipfile + ElementTree."""
    with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
        names = set(zf.namelist())
        if "xl/workbook.xml" not in names:
            raise ValidationError("Invalid XLSX archive: missing xl/workbook.xml.")

        shared_strings: list[str] = []
        if "xl/sharedStrings.xml" in names:
            ss_root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in ss_root.iter():
                if si.tag.endswith("}si") or si.tag == "si":
                    parts = [t.text or "" for t in si.iter() if t.tag.endswith("}t") or t.tag == "t"]
                    shared_strings.append("".join(parts))

        rel_map: dict[str, str] = {}
        if "xl/_rels/workbook.xml.rels" in names:
            rel_root = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
            for rel in rel_root:
                rid = rel.attrib.get("Id", "")
                target = rel.attrib.get("Target", "").lstrip("/")
                if not target.startswith("xl/"):
                    target = f"xl/{target}"
                rel_map[rid] = target

        wb_root = ET.fromstring(zf.read("xl/workbook.xml"))
        sheets: dict[str, list[list[Any]]] = {}
        sheet_counter = 0
        for elem in wb_root.iter():
            if elem.tag.endswith("}sheet") or elem.tag == "sheet":
                sheet_counter += 1
                title = elem.attrib.get("name", f"Sheet{sheet_counter}")
                rid = None
                for k, v in elem.attrib.items():
                    if k.endswith("}id") or k == "r:id":
                        rid = v
                        break
                target = rel_map.get(rid or "", f"xl/worksheets/sheet{sheet_counter}.xml")
                if target not in names:
                    continue
                ws_root = ET.fromstring(zf.read(target))
                rows: list[list[Any]] = []
                for row_el in ws_root.iter():
                    if not (row_el.tag.endswith("}row") or row_el.tag == "row"):
                        continue
                    row_vals: dict[int, Any] = {}
                    max_col = -1
                    for c_el in row_el:
                        if not (c_el.tag.endswith("}c") or c_el.tag == "c"):
                            continue
                        ref = c_el.attrib.get("r", "")
                        col_idx = _col_ref_to_idx(ref) if ref else (max_col + 1)
                        max_col = max(max_col, col_idx)
                        c_type = c_el.attrib.get("t", "")
                        v_el = next((ch for ch in c_el if ch.tag.endswith("}v") or ch.tag == "v"), None)
                        is_el = next((ch for ch in c_el if ch.tag.endswith("}is") or ch.tag == "is"), None)
                        if c_type == "inlineStr" and is_el is not None:
                            parts = [t.text or "" for t in is_el.iter() if t.tag.endswith("}t") or t.tag == "t"]
                            row_vals[col_idx] = "".join(parts)
                        elif v_el is None or v_el.text is None:
                            row_vals[col_idx] = None
                        elif c_type == "s":
                            idx = int(v_el.text)
                            row_vals[col_idx] = shared_strings[idx] if 0 <= idx < len(shared_strings) else ""
                        elif c_type == "b":
                            row_vals[col_idx] = v_el.text == "1"
                        elif c_type in {"str", "e"}:
                            row_vals[col_idx] = v_el.text
                        else:
                            num_txt = v_el.text
                            try:
                                f = float(num_txt)
                                row_vals[col_idx] = int(f) if f.is_integer() and "." not in num_txt else f
                            except ValueError:
                                row_vals[col_idx] = num_txt
                    if max_col >= 0:
                        rows.append([row_vals.get(i) for i in range(max_col + 1)])
                sheets[title] = rows
        if not sheets:
            raise ValidationError("XLSX file contains no readable worksheets.")
        return sheets


def _read_xml_table(raw_bytes: bytes) -> list[list[Any]]:
    """Parse structured tabular XML documents (<rows><row>...</row></rows> or record lists)."""
    try:
        root = ET.fromstring(raw_bytes.decode("utf-8", errors="replace"))
    except ET.ParseError as exc:
        raise ValidationError(f"Invalid XML file: {exc}") from exc

    records = [el for el in list(root) if list(el) or el.attrib]
    if len(records) == 1 and len(list(records[0])) > 1:
        # Handle wrapper like <dataset><records><record>...</record>...</records></dataset>
        nested = [el for el in list(records[0]) if list(el) or el.attrib]
        if nested:
            records = nested

    if not records:
        raise ValidationError("No repeating data records were found inside the XML document.")

    keys: list[str] = []
    seen: set[str] = set()
    parsed_dicts: list[dict[str, Any]] = []
    for rec in records:
        row_dict: dict[str, Any] = {}
        for k, v in rec.attrib.items():
            if k not in seen:
                seen.add(k)
                keys.append(k)
            row_dict[k] = v
        for child in list(rec):
            tag = child.tag.split("}")[-1]
            if tag not in seen:
                seen.add(tag)
                keys.append(tag)
            row_dict[tag] = (child.text or "").strip() if child.text is not None else ""
        parsed_dicts.append(row_dict)

    if not keys:
        return [["Value"]] + [[(r.text or "").strip()] for r in records]
    return [keys] + [[rd.get(k) for k in keys] for rd in parsed_dicts]


def inspect_and_import(payload: dict[str, Any]) -> dict[str, Any]:
    """Preview or import structured tabular data with explicit metadata and warnings."""
    source_type = (payload.get("sourceType") or "auto").lower()
    file_name = payload.get("fileName") or "imported_data.csv"
    text_content: str | None = payload.get("text")
    base64_content: str | None = payload.get("base64")
    file_path: str | None = payload.get("filePath")

    raw_bytes: bytes | None = None
    if file_path:
        p = Path(file_path)
        if not p.exists():
            raise ValidationError(f"File not found: {file_path}")
        raw_bytes = p.read_bytes()
        file_name = p.name
    elif base64_content is not None:
        raw_bytes = base64.b64decode(base64_content)
    elif text_content is not None:
        raw_bytes = text_content.encode("utf-8")
    else:
        raise ValidationError("No input data provided (expected filePath, base64, or text).")

    ext = Path(file_name).suffix.lower()
    if source_type == "auto":
        if ext in {".xlsx"}:
            source_type = "xlsx"
        elif ext in {".xml"}:
            source_type = "xml"
        elif ext in {".json"}:
            source_type = "json"
        elif ext in {".tsv"}:
            source_type = "tsv"
        elif ext in {".txt", ".dat", ".asc"}:
            source_type = "txt"
        else:
            source_type = "csv"

    warnings: list[str] = []
    detected_encoding = "utf-8"
    detected_delimiter = payload.get("delimiter") or "auto"
    detected_decimal = payload.get("decimalSeparator") or "auto"
    sheet_names: list[str] = []
    selected_sheet = payload.get("sheetName")

    raw_rows: list[list[Any]] = []
    if source_type == "xlsx":
        sheets = _read_xlsx_sheets(raw_bytes)
        sheet_names = list(sheets.keys())
        if not selected_sheet or selected_sheet not in sheets:
            selected_sheet = sheet_names[0]
        raw_rows = sheets[selected_sheet]
        detected_encoding = "xlsx-xml"
        detected_delimiter = "excel-cell"
        if detected_decimal == "auto":
            detected_decimal = "."
    elif source_type == "xml":
        raw_rows = _read_xml_table(raw_bytes)
        detected_encoding = "xml-utf8"
        detected_delimiter = "xml-record"
        if detected_decimal == "auto":
            detected_decimal = "."
    elif source_type == "json":
        detected_encoding = _detect_encoding(raw_bytes)
        decoded = raw_bytes.decode(detected_encoding)
        parsed = json.loads(decoded)
        if isinstance(parsed, list):
            if parsed and isinstance(parsed[0], dict):
                keys = list(dict.fromkeys(k for row in parsed if isinstance(row, dict) for k in row.keys()))
                raw_rows = [keys] + [[row.get(k) if isinstance(row, dict) else None for k in keys] for row in parsed]
            elif parsed and isinstance(parsed[0], list):
                raw_rows = parsed
            else:
                raw_rows = [["Value"]] + [[v] for v in parsed]
        elif isinstance(parsed, dict):
            # Support {colName: [...], ...}
            if all(isinstance(v, list) for v in parsed.values()):
                keys = list(parsed.keys())
                max_len = max((len(v) for v in parsed.values()), default=0)
                raw_rows = [keys] + [
                    [parsed[k][i] if i < len(parsed[k]) else None for k in keys]
                    for i in range(max_len)
                ]
            else:
                raw_rows = [["Key", "Value"]] + [[k, v] for k, v in parsed.items()]
        else:
            raise ValidationError("Unsupported JSON structure; expected array of rows/objects or column dictionary.")
        detected_delimiter = "json"
        if detected_decimal == "auto":
            detected_decimal = "."
    else:
        detected_encoding = payload.get("encoding") or _detect_encoding(raw_bytes)
        decoded = raw_bytes.decode(detected_encoding, errors="replace")
        all_lines = decoded.splitlines()
        skip_rows = int(payload.get("skipRows") or 0)
        if skip_rows > 0:
            all_lines = all_lines[skip_rows:]
        non_empty_lines = [
            ln
            for ln in all_lines
            if ln.strip() and not ln.lstrip().startswith(("#", ";", "%", "//"))
        ]
        if len(non_empty_lines) < len(all_lines):
            skipped_comments = len(all_lines) - len(non_empty_lines)
            if skipped_comments > 0:
                warnings.append(f"Skipped {skipped_comments} blank or comment header lines.")

        if detected_delimiter == "auto":
            detected_delimiter = "\t" if source_type == "tsv" else _detect_delimiter(non_empty_lines[:25])

        if detected_delimiter == "whitespace":
            raw_rows = [re.split(r"\s+", ln.strip()) for ln in non_empty_lines]
        else:
            reader = csv.reader(non_empty_lines, delimiter=detected_delimiter)
            raw_rows = [row for row in reader]

        if detected_decimal == "auto":
            str_rows = [[str(c) for c in r] for r in raw_rows[1:50]]
            detected_decimal = _detect_decimal(str_rows, detected_delimiter)

    if not raw_rows:
        raise ValidationError("No tabular rows were found in the provided input.")

    max_cols = max(len(r) for r in raw_rows)
    normalized_rows = [list(r) + [None] * (max_cols - len(r)) for r in raw_rows]

    has_header_opt = payload.get("hasHeader", "auto")
    if has_header_opt == "auto":
        first_row = normalized_rows[0]
        second_row = normalized_rows[1] if len(normalized_rows) > 1 else []
        first_numeric = sum(1 for c in first_row if _parse_cell(c, decimal_sep=detected_decimal)[1] in {"integer", "float"})
        second_numeric = sum(1 for c in second_row if _parse_cell(c, decimal_sep=detected_decimal)[1] in {"integer", "float"})
        has_header = (first_numeric < max(1, max_cols // 2 + 1)) and (second_numeric >= first_numeric)
        if source_type in {"json", "xlsx"} and first_numeric == 0:
            has_header = True
    else:
        has_header = bool(has_header_opt)

    if has_header:
        header_row = [str(c).strip() if c is not None and str(c).strip() else f"Col_{i+1}" for i, c in enumerate(normalized_rows[0])]
        data_rows = normalized_rows[1:]
    else:
        header_row = [f"Col_{i+1}" for i in range(max_cols)]
        data_rows = normalized_rows

    # Detect optional second row as units if formatted like [mm] or (mW)
    units_row = [""] * max_cols
    if has_header and data_rows and all(
        c is None or re.fullmatch(r"[\[\(].*[\]\)]", str(c).strip()) for c in data_rows[0] if c is not None and str(c).strip()
    ) and any(str(c).strip() for c in data_rows[0] if c is not None):
        units_row = [str(c).strip("[]() ") if c is not None else "" for c in data_rows[0]]
        data_rows = data_rows[1:]

    preview_only = bool(payload.get("previewOnly", False))
    target_rows = data_rows[:100] if preview_only else data_rows

    col_overrides: dict[Any, dict[str, Any]] = payload.get("columnOverrides") or {}
    columns_out: list[dict[str, Any]] = []
    assigned_x = False

    for c_idx in range(max_cols):
        parsed_vals: list[Any] = []
        kinds: list[str] = []
        missing_count = 0
        for row in target_rows:
            val, kind = _parse_cell(row[c_idx], decimal_sep=detected_decimal)
            parsed_vals.append(val)
            kinds.append(kind)
            if kind == "missing":
                missing_count += 1

        inferred_type = _infer_column_type(kinds)
        override = col_overrides.get(str(c_idx)) or col_overrides.get(c_idx) or {}
        col_name = override.get("name") or header_row[c_idx]
        col_units = override.get("units", units_row[c_idx])
        default_role, assigned_x = _suggest_role(c_idx, col_name, inferred_type, assigned_x)
        col_role = override.get("role") or default_role

        if missing_count > 0:
            warnings.append(f"Column '{col_name}' contains {missing_count} missing/non-numeric entries.")

        # Coerce mixed integer/float cleanly to float if needed
        if inferred_type == "float":
            parsed_vals = [float(v) if isinstance(v, (int, float)) else v for v in parsed_vals]

        columns_out.append(
            {
                "index": c_idx,
                "name": col_name,
                "units": col_units,
                "dataType": inferred_type,
                "role": col_role,
                "missingCount": missing_count,
                "values": parsed_vals,
            }
        )

    return {
        "fileName": file_name,
        "sourceType": source_type,
        "detectedEncoding": detected_encoding,
        "detectedDelimiter": detected_delimiter,
        "detectedDecimal": detected_decimal,
        "hasHeader": has_header,
        "sheetNames": sheet_names,
        "selectedSheet": selected_sheet,
        "totalRows": len(data_rows),
        "previewRows": len(target_rows),
        "columns": columns_out,
        "warnings": list(dict.fromkeys(warnings)),
    }


def excel_serial_to_iso(serial: float) -> str:
    """Convert an Excel serial date number into ISO-8601 string."""
    return (EXCEL_EPOCH + timedelta(days=serial)).isoformat()


def import_batch(payload: dict[str, Any]) -> dict[str, Any]:
    """Import multiple file payloads in a single kernel call cleanly."""
    files = payload.get("files") or []
    if not isinstance(files, list) or not files:
        raise ValidationError("Expected a non-empty 'files' array for batch import.")

    results: list[dict[str, Any]] = []
    warnings: list[str] = []
    for idx, item in enumerate(files):
        if not isinstance(item, dict):
            continue
        merged = {
            **{k: v for k, v in payload.items() if k != "files"},
            **item,
            "previewOnly": False,
        }
        res = inspect_and_import(merged)
        results.append(res)
        for w in res.get("warnings") or []:
            warnings.append(f"[{res.get('fileName', f'File {idx+1}')}] {w}")

    return {"files": results, "count": len(results), "warnings": warnings}
