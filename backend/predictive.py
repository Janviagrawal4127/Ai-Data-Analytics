import os
import json
import math
import numpy as np
import pandas as pd
from typing import Dict, Any, List, Optional
from sklearn.linear_model import LinearRegression, LogisticRegression
from sklearn.model_selection import train_test_split
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import r2_score, mean_absolute_error, mean_squared_error, accuracy_score, f1_score, roc_auc_score
from backend.state import GraphState


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def _safe_float(val: Any, default: float = 0.0) -> float:
    try:
        f = float(val)
        return default if (math.isnan(f) or math.isinf(f)) else round(f, 4)
    except Exception:
        return default


def _is_id_col(col_name: str, series: pd.Series) -> bool:
    lower = col_name.lower()
    return any(tok in lower for tok in ["id", "uuid", "_key"]) and series.nunique(dropna=True) >= len(series) * 0.4


def _detect_date_col(df: pd.DataFrame) -> Optional[str]:
    for col in df.columns:
        c_str = str(col)
        if any(w in c_str.lower() for w in ["date", "month", "year", "time", "timestamp"]):
            parsed = pd.to_datetime(df[c_str], errors="coerce")
            if parsed.notna().mean() > 0.6:
                return c_str
    return None


def _detect_numeric_target(df: pd.DataFrame) -> Optional[str]:
    num_cols = [
        str(c) for c in df.select_dtypes(include=["number"]).columns
        if not _is_id_col(str(c), df[c]) and df[c].nunique(dropna=True) > 2
    ]
    preferred = next(
        (c for c in num_cols if any(w in c.lower() for w in ["amount", "sales", "revenue", "price", "total", "value", "income", "profit"])),
        None,
    )
    if preferred:
        return preferred
    return max(num_cols, key=lambda c: float(df[c].var(ddof=0) or 0.0)) if num_cols else None


def _detect_binary_target(df: pd.DataFrame) -> Optional[str]:
    for col in df.columns:
        c_str = str(col)
        if any(w in c_str.lower() for w in ["churn", "attrition", "target", "label", "default", "converted", "fraud"]):
            vals = set(pd.to_numeric(df[c_str], errors="coerce").dropna().unique().tolist())
            if len(vals) == 2:
                return c_str
    # Fallback: any binary {0, 1} numeric column
    for col in df.select_dtypes(include=["number"]).columns:
        c_str = str(col)
        if _is_id_col(c_str, df[c_str]):
            continue
        vals = set(df[c_str].dropna().unique().tolist())
        if vals == {0, 1} or vals == {0.0, 1.0}:
            return c_str
    return None


def predictive_node(state: GraphState) -> Dict[str, Any]:
    """
    Predictive Analytics Agent (🔮): Trains OLS regression for 90-day forecasting
    and Logistic Regression for binary/churn risk scoring using actual uploaded dataset data.
    """
    print("\n--- [Predictive Analytics Agent] ---")
    dataset_path = state.get("cleaned_dataset_path") or state.get("active_dataset_path")
    if not dataset_path:
        print("Error: No dataset path available for predictions.")
        return {"error": "Predictive analytics failed: No dataset loaded."}

    resolved_path = dataset_path if os.path.isabs(dataset_path) else os.path.join(ROOT, dataset_path)
    if not os.path.exists(resolved_path):
        resolved_path = dataset_path

    print(f"Loading dataset for predictive modeling: {resolved_path}")
    try:
        df = pd.read_csv(resolved_path)
        predictions_output: Dict[str, Any] = {
            "dataset_rows": int(len(df)),
            "forecast_available": False,
            "classification_available": False,
        }

        # 1. 90-Day Time Series Forecast
        date_col = _detect_date_col(df)
        target_col = _detect_numeric_target(df)

        if date_col and target_col:
            df_ts = df.copy()
            df_ts[date_col] = pd.to_datetime(df_ts[date_col], errors="coerce")
            df_ts = df_ts.dropna(subset=[date_col, target_col])

            daily_sales = df_ts.groupby(df_ts[date_col].dt.date)[target_col].sum().reset_index()
            daily_sales.columns = ["Date", "Sales"]
            daily_sales = daily_sales.sort_values("Date")

            if len(daily_sales) > 3:
                dates = pd.to_datetime(daily_sales["Date"])
                start_date = dates.min()
                X = (dates - start_date).dt.days.values.reshape(-1, 1)
                y = daily_sales["Sales"].values

                # Evaluate on 80/20 split when enough time points exist
                train_rows = len(daily_sales)
                test_rows = 0
                if len(daily_sales) >= 10:
                    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, shuffle=False)
                    eval_model = LinearRegression()
                    eval_model.fit(X_train, y_train)
                    y_pred_test = eval_model.predict(X_test)
                    r2 = _safe_float(r2_score(y_test, y_pred_test))
                    mae = _safe_float(mean_absolute_error(y_test, y_pred_test))
                    rmse = _safe_float(math.sqrt(mean_squared_error(y_test, y_pred_test)))
                    train_rows = len(X_train)
                    test_rows = len(X_test)
                else:
                    eval_model = LinearRegression().fit(X, y)
                    y_pred_all = eval_model.predict(X)
                    r2 = _safe_float(r2_score(y, y_pred_all))
                    mae = _safe_float(mean_absolute_error(y, y_pred_all))
                    rmse = _safe_float(math.sqrt(mean_squared_error(y, y_pred_all)))

                # Fit on full history for forward 90-day forecast
                model = LinearRegression()
                model.fit(X, y)

                last_day = int(X.max())
                future_days = np.arange(last_day + 1, last_day + 91).reshape(-1, 1)
                future_preds = [max(0.0, float(v)) for v in model.predict(future_days)]
                future_dates = pd.date_range(start=dates.max() + pd.Timedelta(days=1), periods=90)

                forecast_list = [
                    {"date": d.strftime("%Y-%m-%d"), "predicted_sales": round(val, 2)}
                    for d, val in zip(future_dates, future_preds)
                ]

                # Historical recent baseline comparison
                recent_avg_daily = float(daily_sales["Sales"].tail(min(len(daily_sales), 90)).mean())
                forecast_avg_daily = float(np.mean(future_preds)) if future_preds else 0.0
                growth_pct = (
                    round(((forecast_avg_daily - recent_avg_daily) / recent_avg_daily) * 100, 2)
                    if recent_avg_daily > 0
                    else 0.0
                )

                # Weekly buckets (12 weeks) from actual forecast
                weekly_bars = []
                for w in range(12):
                    chunk = future_preds[w * 7 : (w + 1) * 7]
                    if chunk:
                        weekly_bars.append({
                            "label": f"W{w + 1}",
                            "value": round(sum(chunk), 2),
                        })

                predictions_output["forecast_available"] = True
                predictions_output["revenue_forecast_90d"] = forecast_list
                predictions_output["forecast_summary"] = {
                    "target_column": target_col,
                    "date_column": date_col,
                    "total_90d": round(sum(future_preds), 2),
                    "avg_daily_forecast": round(forecast_avg_daily, 2),
                    "recent_avg_daily": round(recent_avg_daily, 2),
                    "growth_pct": growth_pct,
                    "weekly_trajectory": weekly_bars,
                    "model_metrics": {
                        "algorithm": "Ordinary Least Squares (LinearRegression)",
                        "r2": r2,
                        "mae": mae,
                        "rmse": rmse,
                        "slope_per_day": _safe_float(model.coef_[0]),
                        "train_rows": int(train_rows),
                        "test_rows": int(test_rows),
                        "total_periods": int(len(daily_sales)),
                    },
                }
                print(f"Generated 90-day forecast on '{target_col}'. Projected total: {sum(future_preds):.2f}")
            else:
                predictions_output["forecast_reason"] = (
                    f"Only {len(daily_sales)} unique date periods found in '{date_col}'; at least 4 are required for trend regression."
                )
        else:
            predictions_output["forecast_reason"] = (
                "No date/time column paired with a numeric target column was detected in this dataset."
            )

        # 2. Binary Classification / Churn Risk Mapping
        churn_col = _detect_binary_target(df)
        cust_col = next(
            (str(c) for c in df.columns if any(k in str(c).lower() for k in ["customerid", "customer_id", "account", "user_id", "client"])),
            None,
        )
        if not cust_col:
            cust_col = next((str(c) for c in df.columns if _is_id_col(str(c), df[c])), None)

        if churn_col and churn_col in df.columns:
            exclude_cols = {churn_col, date_col}
            if cust_col:
                exclude_cols.add(cust_col)
            feature_cols = [
                str(c)
                for c in df.select_dtypes(include=["number"]).columns
                if str(c) not in exclude_cols and not _is_id_col(str(c), df[c]) and df[c].nunique(dropna=True) > 1
            ]

            if feature_cols:
                df_churn = df[[churn_col] + feature_cols].dropna()
                X_churn = df_churn[feature_cols]
                y_churn = pd.to_numeric(df_churn[churn_col], errors="coerce").dropna().astype(int)
                X_churn = X_churn.loc[y_churn.index]

                if y_churn.nunique() > 1 and len(X_churn) > 10:
                    scaler = StandardScaler()
                    X_scaled = scaler.fit_transform(X_churn)

                    # Evaluate on 80/20 split when class counts permit stratify
                    class_counts = y_churn.value_counts()
                    can_split = len(X_churn) >= 20 and int(class_counts.min()) >= 4
                    acc, f1, roc_auc = None, None, None
                    cls_train_rows = len(X_churn)
                    cls_test_rows = 0

                    if can_split:
                        X_tr, X_te, y_tr, y_te = train_test_split(
                            X_scaled, y_churn, test_size=0.2, random_state=42, stratify=y_churn
                        )
                        eval_clf = LogisticRegression(max_iter=1000)
                        eval_clf.fit(X_tr, y_tr)
                        preds_te = eval_clf.predict(X_te)
                        probs_te = eval_clf.predict_proba(X_te)[:, 1]
                        acc = _safe_float(accuracy_score(y_te, preds_te))
                        f1 = _safe_float(f1_score(y_te, preds_te, zero_division=0))
                        roc_auc = _safe_float(roc_auc_score(y_te, probs_te))
                        cls_train_rows = len(X_tr)
                        cls_test_rows = len(X_te)

                    clf = LogisticRegression(max_iter=1000)
                    clf.fit(X_scaled, y_churn)

                    full_X = scaler.transform(df[feature_cols].fillna(df[feature_cols].median()))
                    probs = clf.predict_proba(full_X)[:, 1]

                    df_risks = df.copy()
                    df_risks["churn_probability"] = probs
                    if cust_col and cust_col in df_risks.columns:
                        df_risks["_entity_id"] = df_risks[cust_col].astype(str)
                    else:
                        df_risks["_entity_id"] = [f"ROW-{i + 1}" for i in range(len(df_risks))]

                    # Deduplicate by entity if customer ID repeats, keeping highest risk probability
                    df_risks_sorted = df_risks.sort_values("churn_probability", ascending=False)
                    if cust_col:
                        df_risks_sorted = df_risks_sorted.drop_duplicates(subset=["_entity_id"])

                    region_col = next((str(c) for c in df.columns if any(k in str(c).lower() for k in ["region", "segment", "category", "country", "location"])), None)
                    ltv_col = next((str(c) for c in df.columns if "ltv" in str(c).lower()), None)
                    cac_col = next((str(c) for c in df.columns if "cac" in str(c).lower()), None)
                    margin_col = next((str(c) for c in df.columns if "margin" in str(c).lower()), None)

                    top_risk_df = df_risks_sorted.head(15)
                    high_risk_records: List[Dict[str, Any]] = []
                    for _, row in top_risk_df.iterrows():
                        prob_val = round(float(row["churn_probability"]), 4)
                        rec: Dict[str, Any] = {
                            "customer_id": str(row["_entity_id"]),
                            "churn_probability": prob_val,
                            "segment": str(row[region_col]) if region_col and pd.notna(row[region_col]) else "—",
                            "ltv": _safe_float(row[ltv_col]) if ltv_col else None,
                            "cac": _safe_float(row[cac_col]) if cac_col else None,
                            "margin": _safe_float(row[margin_col]) if margin_col else None,
                        }
                        if cust_col:
                            rec[cust_col] = str(row[cust_col])
                        # Attach first 2 numeric feature values for generic datasets
                        rec["key_metrics"] = {
                            fc: _safe_float(row[fc]) for fc in feature_cols[:3]
                        }
                        high_risk_records.append(rec)

                    positive_rate = round(float(y_churn.mean()) * 100, 2)
                    positive_count = int(y_churn.sum())
                    critical_count = int((probs >= 0.7).sum())

                    predictions_output["classification_available"] = True
                    predictions_output["churn_risk_customers"] = high_risk_records
                    predictions_output["churn_risk_analysis"] = {
                        "target_column": churn_col,
                        "entity_column": cust_col or "Row Index",
                        "feature_columns": feature_cols,
                        "positive_rate_pct": positive_rate,
                        "positive_count": positive_count,
                        "total_records": int(len(df)),
                        "critical_risk_count": critical_count,
                        "model_metrics": {
                            "algorithm": "Logistic Regression (StandardScaler)",
                            "accuracy": acc,
                            "f1_score": f1,
                            "roc_auc": roc_auc,
                            "train_rows": int(cls_train_rows),
                            "test_rows": int(cls_test_rows),
                        },
                        "feature_importances": {
                            col: _safe_float(coef) for col, coef in zip(feature_cols, clf.coef_[0])
                        },
                        "high_risk_customers": high_risk_records,
                    }
                    print(f"Classification model trained on '{churn_col}' using {feature_cols}.")
                else:
                    predictions_output["classification_reason"] = (
                        f"Column '{churn_col}' lacks sufficient multi-class samples ({len(X_churn)} rows) for Logistic Regression."
                    )
            else:
                predictions_output["classification_reason"] = (
                    "No numeric feature columns found to train the risk classifier."
                )
        else:
            predictions_output["classification_reason"] = (
                "No binary target column (e.g., Churn / 0-1 indicator) detected in this dataset."
            )

        out_dir = os.path.join(ROOT, "data/outputs")
        os.makedirs(out_dir, exist_ok=True)
        pred_abs = os.path.join(out_dir, "predictions.json")
        pred_path = "data/outputs/predictions.json"
        with open(pred_abs, "w", encoding="utf-8") as f:
            json.dump(predictions_output, f, indent=2)

        print(f"Saved prediction results to: {pred_path}")

        completed = list(state.get("completed_steps", []))
        if "predictive" not in completed:
            completed.append("predictive")

        return {
            "predictions_path": pred_path,
            "completed_steps": completed,
        }

    except Exception as e:
        print(f"Error in Predictive Agent: {str(e)}")
        return {"error": f"Predictive analytics failed: {str(e)}"}
