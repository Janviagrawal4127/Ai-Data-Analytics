import os
import pandas as pd
import numpy as np
from typing import Dict, Any
from backend.state import GraphState


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def cleaning_node(state: GraphState) -> Dict[str, Any]:
    """
    Data Quality & Cleaning Agent (🧹): Scans for null values, duplicate rows,
    and outliers; performs statistical imputation and value capping.
    """
    print("\n--- [Data Quality & Cleaning Agent] ---")
    active_path = state.get("active_dataset_path")
    if not active_path:
        print("Error: No dataset path available in state.")
        return {"error": "Cleaning failed: No active dataset path."}

    resolved_path = active_path if os.path.isabs(active_path) else os.path.join(ROOT, active_path)
    if not os.path.exists(resolved_path):
        resolved_path = active_path

    print(f"Loading dataset for cleaning: {resolved_path}")
    try:
        df = pd.read_csv(resolved_path)
        original_shape = df.shape

        # 1. Duplicate Handling
        duplicates_count = int(df.duplicated().sum())
        df = df.drop_duplicates()
        print(f"Identified and removed {duplicates_count} duplicate rows.")

        # 2. Missing Value Imputation
        imputed_counts: Dict[str, int] = {}
        for col in df.columns:
            null_count = int(df[col].isnull().sum())
            if null_count > 0:
                imputed_counts[str(col)] = null_count
                if pd.api.types.is_numeric_dtype(df[col]):
                    median_val = df[col].median()
                    fill_val = 0.0 if pd.isna(median_val) else median_val
                    df[col] = df[col].fillna(fill_val)
                    print(f"Column '{col}': Imputed {null_count} nulls with median ({fill_val}).")
                else:
                    mode_series = df[col].mode(dropna=True)
                    mode_val = mode_series.iloc[0] if not mode_series.empty else "Unknown"
                    df[col] = df[col].fillna(mode_val)
                    print(f"Column '{col}': Imputed {null_count} nulls with mode ('{mode_val}').")

        # 3. Outlier Capping (IQR Method)
        capped_counts: Dict[str, int] = {}
        numerical_cols = state.get("numerical_columns", [])
        if not numerical_cols:
            numerical_cols = [str(c) for c in df.select_dtypes(include=["number"]).columns]

        for col in numerical_cols:
            if col in df.columns and pd.api.types.is_numeric_dtype(df[col]) and df[col].nunique(dropna=True) > 2:
                q1 = df[col].quantile(0.25)
                q3 = df[col].quantile(0.75)
                iqr = q3 - q1
                if pd.isna(iqr) or iqr == 0:
                    continue
                lower_bound = q1 - 1.5 * iqr
                upper_bound = q3 + 1.5 * iqr

                outliers_mask = (df[col] < lower_bound) | (df[col] > upper_bound)
                outliers_count = int(outliers_mask.sum())

                if outliers_count > 0:
                    capped_counts[str(col)] = outliers_count
                    df[col] = np.clip(df[col], lower_bound, upper_bound)
                    print(f"Column '{col}': Capped {outliers_count} outliers to [{lower_bound:.2f}, {upper_bound:.2f}].")

        data_dir = os.path.join(ROOT, "data")
        os.makedirs(data_dir, exist_ok=True)
        cleaned_abs = os.path.join(data_dir, "cleaned_data.csv")
        df.to_csv(cleaned_abs, index=False)
        cleaned_path = "data/cleaned_data.csv"
        print(f"Saved cleaned dataset to: {cleaned_path}")
        print(f"Cleaned shape: {df.shape} (Original shape was {original_shape})")

        completed = list(state.get("completed_steps", []))
        if "clean" not in completed:
            completed.append("clean")

        existing_eda = dict(state.get("eda_stats", {}) or {})
        existing_eda["cleaning_audit"] = {
            "removed_duplicates": duplicates_count,
            "imputed_missing": imputed_counts,
            "capped_outliers": capped_counts,
            "rows_before": int(original_shape[0]),
            "rows_after": int(df.shape[0]),
        }

        return {
            "cleaned_dataset_path": cleaned_path,
            "active_dataset_path": cleaned_path,
            "completed_steps": completed,
            "eda_stats": existing_eda,
        }

    except Exception as e:
        print(f"Error in data cleaning: {str(e)}")
        return {"error": f"Cleaning failed: {str(e)}"}
