import os
import pandas as pd
import numpy as np
from typing import Dict, Any, List, Optional
from backend.state import GraphState

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _is_id_column(col_name: str, series: pd.Series) -> bool:
    lower = col_name.lower()
    return any(tok in lower for tok in ["id", "uuid", "_key"]) and series.nunique(dropna=True) >= len(series) * 0.5


def _pick_primary_numeric(df: pd.DataFrame) -> Optional[str]:
    num_cols = [str(c) for c in df.select_dtypes(include=["number"]).columns]
    non_id = [c for c in num_cols if not _is_id_column(c, df[c]) and df[c].nunique(dropna=True) > 2]
    preferred = next(
        (c for c in non_id if any(w in c.lower() for w in ["amount", "sales", "revenue", "price", "total", "value", "profit", "ltv"])),
        None,
    )
    if preferred:
        return preferred
    if non_id:
        # Pick column with highest variance
        return max(non_id, key=lambda c: float(df[c].var(ddof=0) or 0.0))
    return num_cols[0] if num_cols else None


def _pick_date_column(df: pd.DataFrame) -> Optional[str]:
    for col in df.columns:
        c_str = str(col)
        if any(w in c_str.lower() for w in ["date", "month", "year", "time", "timestamp"]):
            parsed = pd.to_datetime(df[c_str], errors="coerce")
            if parsed.notna().mean() > 0.6:
                return c_str
    return None


def visualization_node(state: GraphState) -> Dict[str, Any]:
    """
    Visualization Agent (📈): Formulates plotting specifications for dynamic datasets
    to render time trends, category breakdowns, distributions, and scatter correlations.
    """
    print("\n--- [Visualization Agent] ---")
    dataset_path = state.get("cleaned_dataset_path") or state.get("active_dataset_path")
    if not dataset_path:
        print("Error: No dataset path available for visualization.")
        return {"error": "Visualization failed: No dataset loaded."}

    resolved_path = dataset_path if os.path.isabs(dataset_path) else os.path.join(ROOT, dataset_path)
    if not os.path.exists(resolved_path):
        resolved_path = dataset_path

    print(f"Loading dataset for visualization: {resolved_path}")
    try:
        df = pd.read_csv(resolved_path)
        chart_specs: List[Dict[str, Any]] = []

        date_col = _pick_date_column(df)
        primary_num = _pick_primary_numeric(df)

        # 1. Time Trend Line Chart
        if date_col and primary_num:
            df_temp = df.copy()
            df_temp[date_col] = pd.to_datetime(df_temp[date_col], errors="coerce")
            df_temp = df_temp.dropna(subset=[date_col, primary_num])
            if not df_temp.empty:
                df_temp["Period"] = df_temp[date_col].dt.strftime("%Y-%m")
                if df_temp["Period"].nunique() < 2:
                    df_temp["Period"] = df_temp[date_col].dt.strftime("%Y-%m-%d")
                trend = df_temp.groupby("Period")[primary_num].sum().reset_index().sort_values("Period")
                chart_specs.append({
                    "type": "line",
                    "title": f"{primary_num} Trend Over Time",
                    "xKey": "Period",
                    "yKey": primary_num,
                    "data": [
                        {"Period": str(r["Period"]), primary_num: round(float(r[primary_num]), 2)}
                        for _, r in trend.iterrows()
                    ],
                })
                print(f"Generated Line Chart spec: {primary_num} Trend Over Time")

        # 2. Categorical Breakdown Bar Chart
        cat_cols = [
            str(c)
            for c in df.select_dtypes(exclude=["number"]).columns
            if not _is_id_column(str(c), df[c]) and str(c) != date_col and 2 <= df[c].nunique(dropna=True) <= 20
        ]
        preferred_cat = next(
            (c for c in cat_cols if any(w in c.lower() for w in ["category", "segment", "region", "type", "department", "product", "status"])),
            cat_cols[0] if cat_cols else None,
        )

        if preferred_cat and primary_num:
            grouped = df.groupby(preferred_cat)[primary_num].sum().reset_index().sort_values(primary_num, ascending=False).head(8)
            chart_specs.append({
                "type": "bar",
                "title": f"{primary_num} by {preferred_cat}",
                "xKey": preferred_cat,
                "yKey": primary_num,
                "data": [
                    {preferred_cat: str(r[preferred_cat]), primary_num: round(float(r[primary_num]), 2)}
                    for _, r in grouped.iterrows()
                ],
            })
            print(f"Generated Bar Chart spec: {primary_num} by {preferred_cat}")
        elif preferred_cat:
            grouped = df[preferred_cat].value_counts().head(8).reset_index()
            grouped.columns = [preferred_cat, "Count"]
            chart_specs.append({
                "type": "bar",
                "title": f"Record Count by {preferred_cat}",
                "xKey": preferred_cat,
                "yKey": "Count",
                "data": grouped.to_dict(orient="records"),
            })

        # 3. Binary / Low-Cardinality Distribution Pie Chart
        churn_col = next((str(c) for c in df.columns if "churn" in str(c).lower()), None)
        pie_col = churn_col or (cat_cols[1] if len(cat_cols) > 1 else preferred_cat)
        if pie_col and pie_col in df.columns:
            counts = df[pie_col].value_counts().head(6).reset_index()
            counts.columns = ["Label", "Count"]
            if churn_col and pie_col == churn_col and set(counts["Label"].tolist()).issubset({0, 1}):
                counts["Label"] = counts["Label"].map({1: "Churned", 0: "Active"})
            else:
                counts["Label"] = counts["Label"].astype(str)
            chart_specs.append({
                "type": "pie",
                "title": f"{pie_col} Distribution",
                "xKey": "Label",
                "yKey": "Count",
                "data": [
                    {"Label": str(r["Label"]), "Count": int(r["Count"])}
                    for _, r in counts.iterrows()
                ],
            })
            print(f"Generated Pie Chart spec: {pie_col} Distribution")

        # 4. Scatter Plot of top 2 numeric features
        numeric_candidates = [
            str(c)
            for c in df.select_dtypes(include=["number"]).columns
            if not _is_id_column(str(c), df[c]) and df[c].nunique(dropna=True) > 2
        ]
        if len(numeric_candidates) >= 2:
            x_col = numeric_candidates[0]
            y_col = primary_num if primary_num and primary_num != x_col else numeric_candidates[1]
            scatter_df = df[[x_col, y_col]].dropna().head(100)
            chart_specs.append({
                "type": "scatter",
                "title": f"{x_col} vs {y_col}",
                "xKey": x_col,
                "yKey": y_col,
                "data": [
                    {x_col: round(float(r[x_col]), 4), y_col: round(float(r[y_col]), 4)}
                    for _, r in scatter_df.iterrows()
                ],
            })
            print(f"Generated Scatter Plot spec: {x_col} vs {y_col}")

        if not chart_specs:
            chart_specs.append({
                "type": "bar",
                "title": "Dataset Record Summary",
                "xKey": "Dataset",
                "yKey": "Rows",
                "data": [{"Dataset": "Uploaded Records", "Rows": int(len(df))}],
            })

        completed = list(state.get("completed_steps", []))
        if "visualization" not in completed:
            completed.append("visualization")

        return {
            "chart_specs": chart_specs,
            "completed_steps": completed,
        }

    except Exception as e:
        print(f"Error in Visualization: {str(e)}")
        return {"error": f"Visualization failed: {str(e)}"}
