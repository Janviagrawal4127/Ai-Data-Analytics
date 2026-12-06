import os
import math
import numpy as np
import pandas as pd
from typing import Dict, Any, List, Optional
from backend.state import GraphState


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _clean_number(val: Any) -> Optional[float]:
    try:
        f = float(val)
        if math.isnan(f) or math.isinf(f):
            return None
        return round(f, 4)
    except Exception:
        return None


def _detect_column_kind(col_name: str, series: pd.Series) -> str:
    lower = col_name.lower()
    if any(tok in lower for tok in ["id", "_key", "uuid"]) and series.nunique(dropna=True) >= len(series) * 0.5:
        return "id"
    if pd.api.types.is_numeric_dtype(series):
        return "numeric"
    if any(tok in lower for tok in ["date", "time", "month", "year", "timestamp"]):
        parsed = pd.to_datetime(series, errors="coerce")
        if parsed.notna().mean() > 0.7:
            return "datetime"
    return "categorical"


def _build_distribution(series: pd.Series, kind: str) -> List[Dict[str, Any]]:
    if kind == "numeric":
        clean = pd.to_numeric(series, errors="coerce").dropna()
        if clean.empty:
            return []
        if clean.nunique() <= 5:
            counts = clean.value_counts().sort_index()
            max_cnt = max(int(counts.max()), 1)
            return [
                {"label": str(k), "count": int(v), "pct": round((int(v) / max_cnt) * 100, 1)}
                for k, v in counts.items()
            ]
        hist, edges = np.histogram(clean.values, bins=8)
        max_cnt = max(int(hist.max()), 1)
        return [
            {
                "label": f"{edges[i]:.1f}-{edges[i + 1]:.1f}",
                "count": int(hist[i]),
                "pct": round((int(hist[i]) / max_cnt) * 100, 1),
            }
            for i in range(len(hist))
        ]
    counts = series.astype(str).value_counts().head(5)
    total = max(len(series), 1)
    return [
        {"label": str(k), "count": int(v), "pct": round((int(v) / total) * 100, 1)}
        for k, v in counts.items()
    ]


def eda_node(state: GraphState) -> Dict[str, Any]:
    """
    EDA Agent (📊): Calculates descriptive statistics, Pearson correlations,
    categorical summaries, and per-column profiling for the active dataset.
    """
    print("\n--- [EDA Agent] ---")
    dataset_path = state.get("cleaned_dataset_path") or state.get("active_dataset_path")
    if not dataset_path:
        print("Error: No dataset path available for EDA.")
        return {"error": "EDA failed: No dataset loaded."}

    resolved_path = dataset_path if os.path.isabs(dataset_path) else os.path.join(ROOT, dataset_path)
    if not os.path.exists(resolved_path):
        resolved_path = dataset_path

    print(f"Loading dataset for EDA: {resolved_path}")
    try:
        df = pd.read_csv(resolved_path)
        num_rows, num_cols = df.shape

        numeric_df = df.select_dtypes(include=["number"])
        describe_dict: Dict[str, Dict[str, Optional[float]]] = {}
        for col in numeric_df.columns:
            desc = numeric_df[col].describe()
            describe_dict[str(col)] = {str(k): _clean_number(v) for k, v in desc.items()}

        corr_matrix: Dict[str, Dict[str, float]] = {}
        if numeric_df.shape[1] > 1:
            corr = numeric_df.corr(method="pearson")
            for col in corr.columns:
                corr_matrix[str(col)] = {
                    str(k): (_clean_number(v) if _clean_number(v) is not None else 0.0)
                    for k, v in corr[col].items()
                }

        categorical_df = df.select_dtypes(exclude=["number"])
        cat_summaries: Dict[str, Dict[str, int]] = {}
        for col in categorical_df.columns:
            counts = categorical_df[col].value_counts().head(5)
            cat_summaries[str(col)] = {str(k): int(v) for k, v in counts.items()}

        current_eda = dict(state.get("eda_stats", {}) or {})
        raw_profile = current_eda.get("raw_profile", {}) or {}
        raw_cols_map = raw_profile.get("columns", {}) or {}

        column_profiles: List[Dict[str, Any]] = []
        for col in df.columns:
            col_str = str(col)
            series = df[col]
            kind = _detect_column_kind(col_str, series)
            raw_col_info = raw_cols_map.get(col_str, {})
            missing_before = int(raw_col_info.get("missing_count", int(series.isnull().sum())))
            missing_pct = float(
                raw_col_info.get("missing_pct", round((int(series.isnull().sum()) / max(num_rows, 1)) * 100, 2))
            )
            unique_cnt = int(series.nunique(dropna=True))
            unique_pct = round((unique_cnt / max(num_rows, 1)) * 100, 1)

            profile: Dict[str, Any] = {
                "name": col_str,
                "dtype": str(series.dtype),
                "kind": kind,
                "missing_count": missing_before,
                "missing_pct": missing_pct,
                "unique_count": unique_cnt,
                "unique_pct": unique_pct,
                "distribution": _build_distribution(series, kind),
            }
            if kind == "numeric":
                profile["mean"] = _clean_number(series.mean())
                profile["min"] = _clean_number(series.min())
                profile["max"] = _clean_number(series.max())
                profile["std"] = _clean_number(series.std())
            column_profiles.append(profile)

        print("EDA analysis completed.")
        print(f"Processed {num_rows} rows. Numeric columns analyzed: {list(numeric_df.columns)}")

        new_eda = {
            **current_eda,
            "row_count": int(num_rows),
            "column_count": int(num_cols),
            "numerical_columns": [str(c) for c in numeric_df.columns],
            "categorical_columns": [str(c) for c in categorical_df.columns],
            "memory_bytes": int(df.memory_usage(deep=True).sum()),
            "descriptive_stats": describe_dict,
            "correlation_matrix": corr_matrix,
            "categorical_summaries": cat_summaries,
            "column_profiles": column_profiles,
        }

        completed = list(state.get("completed_steps", []))
        if "eda" not in completed:
            completed.append("eda")

        return {
            "eda_stats": new_eda,
            "completed_steps": completed,
        }

    except Exception as e:
        print(f"Error in EDA: {str(e)}")
        return {"error": f"EDA failed: {str(e)}"}
