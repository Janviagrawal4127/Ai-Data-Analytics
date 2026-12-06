import os
import zipfile
import xml.etree.ElementTree as ET
import pandas as pd
from typing import Dict, Any, List
from backend.state import GraphState

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _read_csv_robust(active_path: str) -> pd.DataFrame:
    encodings = ["utf-8", "utf-8-sig", "cp1252", "latin-1"]
    last_err: Exception | None = None
    for enc in encodings:
        try:
            df = pd.read_csv(active_path, encoding=enc)
            # If single-column CSV with common alternative delimiter, re-parse with sep=None
            if df.shape[1] == 1:
                col_name = str(df.columns[0])
                if any(delim in col_name for delim in [";", "\t", "|"]):
                    df_alt = pd.read_csv(active_path, encoding=enc, sep=None, engine="python")
                    if df_alt.shape[1] > 1:
                        return df_alt
            return df
        except Exception as exc:
            last_err = exc
    if last_err:
        raise last_err
    return pd.read_csv(active_path)


def _read_xlsx_stdlib(active_path: str) -> pd.DataFrame:
    """Minimal pure-stdlib fallback for simple .xlsx files when openpyxl is unavailable."""
    with zipfile.ZipFile(active_path, "r") as zf:
        shared_strings: List[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in root.iter():
                if si.tag.endswith("}si"):
                    texts = [t.text or "" for t in si.iter() if t.tag.endswith("}t")]
                    shared_strings.append("".join(texts))

        sheet_name = next((n for n in sorted(zf.namelist()) if n.startswith("xl/worksheets/sheet") and n.endswith(".xml")), None)
        if not sheet_name:
            raise ValueError("No worksheet found inside .xlsx archive.")

        sheet_root = ET.fromstring(zf.read(sheet_name))
        rows: List[List[Any]] = []
        for row_el in sheet_root.iter():
            if not row_el.tag.endswith("}row"):
                continue
            row_vals: List[Any] = []
            for cell in row_el:
                if not cell.tag.endswith("}c"):
                    continue
                cell_type = cell.attrib.get("t", "")
                val_el = next((ch for ch in cell if ch.tag.endswith("}v")), None)
                if val_el is None or val_el.text is None:
                    inline_el = next((ch for ch in cell if ch.tag.endswith("}is")), None)
                    if inline_el is not None:
                        row_vals.append("".join(t.text or "" for t in inline_el.iter() if t.tag.endswith("}t")))
                    else:
                        row_vals.append(None)
                elif cell_type == "s":
                    idx = int(val_el.text)
                    row_vals.append(shared_strings[idx] if idx < len(shared_strings) else val_el.text)
                else:
                    raw_val = val_el.text
                    try:
                        row_vals.append(int(raw_val) if raw_val.isdigit() else float(raw_val))
                    except ValueError:
                        row_vals.append(raw_val)
            if row_vals:
                rows.append(row_vals)

        if len(rows) < 2:
            raise ValueError("Excel sheet has fewer than 2 rows (header + data required).")
        header = [str(h) if h is not None else f"Column_{i}" for i, h in enumerate(rows[0])]
        max_len = len(header)
        norm_rows = [r[:max_len] + [None] * max(0, max_len - len(r)) for r in rows[1:]]
        return pd.DataFrame(norm_rows, columns=header)


def _load_dataframe(active_path: str) -> pd.DataFrame:
    lower = active_path.lower()
    if lower.endswith(".csv"):
        return _read_csv_robust(active_path)
    if lower.endswith((".xlsx", ".xls")):
        try:
            return pd.read_excel(active_path)
        except ImportError:
            if lower.endswith(".xlsx"):
                return _read_xlsx_stdlib(active_path)
            raise RuntimeError("Legacy .xls upload requires 'xlrd' or 'openpyxl' to be installed.")
    if lower.endswith(".json"):
        try:
            return pd.read_json(active_path)
        except ValueError:
            return pd.read_json(active_path, lines=True)
    if lower.endswith(".parquet"):
        try:
            return pd.read_parquet(active_path)
        except ImportError as exc:
            raise RuntimeError("Parquet upload requires 'pyarrow' or 'fastparquet' to be installed.") from exc
    return _read_csv_robust(active_path)


def ingestion_node(state: GraphState) -> Dict[str, Any]:
    """
    Data Ingestion Agent (📥): Reads raw business uploads (CSV/Excel/JSON/Parquet)
    and maps them into pandas DataFrames, identifying schema features and raw data quality.
    """
    print("\n--- [Data Ingestion Agent] ---")
    active_path = state.get("active_dataset_path")
    if not active_path:
        print("Error: No active dataset path provided.")
        return {"error": "Ingestion failed: No active dataset path in state."}

    resolved_path = active_path if os.path.isabs(active_path) else os.path.join(ROOT, active_path)
    if not os.path.exists(resolved_path):
        resolved_path = active_path

    print(f"Loading dataset from: {resolved_path}")
    try:
        df = _load_dataframe(resolved_path)
        if df.empty:
            return {"error": "Ingestion failed: Uploaded dataset contains 0 rows."}

        # Normalize column names cleanly
        df.columns = [str(c).strip() or f"Column_{i}" for i, c in enumerate(df.columns)]

        print(f"Successfully loaded dataset with {df.shape[0]} rows and {df.shape[1]} columns.")

        # Capture pre-cleaning profile before saving raw copy
        total_cells = int(df.shape[0] * df.shape[1])
        total_missing = int(df.isnull().sum().sum())
        raw_columns: Dict[str, Dict[str, Any]] = {}
        for col in df.columns:
            miss_cnt = int(df[col].isnull().sum())
            raw_columns[str(col)] = {
                "dtype": str(df[col].dtype),
                "missing_count": miss_cnt,
                "missing_pct": round((miss_cnt / max(len(df), 1)) * 100, 2),
                "unique_count": int(df[col].nunique(dropna=True)),
            }

        memory_bytes = int(df.memory_usage(deep=True).sum())

        data_dir = os.path.join(ROOT, "data")
        os.makedirs(data_dir, exist_ok=True)
        raw_path = os.path.join(data_dir, "raw_data.csv")
        df.to_csv(raw_path, index=False)
        print(f"Saved raw dataset copy to: {raw_path}")

        numerical_cols = [str(c) for c in df.select_dtypes(include=["number"]).columns]
        categorical_cols = [str(c) for c in df.select_dtypes(exclude=["number"]).columns]

        existing_eda = dict(state.get("eda_stats", {}) or {})
        existing_eda["raw_profile"] = {
            "source_filename": os.path.basename(resolved_path),
            "row_count": int(df.shape[0]),
            "column_count": int(df.shape[1]),
            "total_missing_cells": total_missing,
            "missing_pct": round((total_missing / max(total_cells, 1)) * 100, 2),
            "memory_bytes": memory_bytes,
            "columns": raw_columns,
        }

        completed = list(state.get("completed_steps", []))
        if "ingest" not in completed:
            completed.append("ingest")

        return {
            "active_dataset_path": "data/raw_data.csv",
            "numerical_columns": numerical_cols,
            "categorical_columns": categorical_cols,
            "eda_stats": existing_eda,
            "completed_steps": completed,
        }

    except Exception as e:
        print(f"Error in data ingestion: {str(e)}")
        return {"error": f"Ingestion failed: {str(e)}"}
