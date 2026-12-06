import json
import os
from typing import Dict, Any, List
from backend.state import GraphState


def insight_node(state: GraphState) -> Dict[str, Any]:
    """
    Insight Generator Agent (💡): Scans actual EDA stats, cleaning audits, correlation matrices,
    forecasting trends, and classification outputs to derive data-grounded opportunities and risks.
    """
    print("\n--- [Insight Generator Agent] ---")
    eda_stats = state.get("eda_stats", {}) or {}
    pred_path = state.get("predictions_path")

    predictions: Dict[str, Any] = {}
    if pred_path and os.path.exists(pred_path):
        try:
            with open(pred_path, "r", encoding="utf-8") as f:
                predictions = json.load(f)
        except Exception as e:
            print(f"Could not load predictions file: {str(e)}")

    insights_list: List[Dict[str, Any]] = []
    seen_titles = set()

    def add_insight(item: Dict[str, Any]):
        if item["title"] not in seen_titles:
            seen_titles.add(item["title"])
            insights_list.append(item)

    # 1. Analyze strongest correlation pairs across ALL numerical columns
    corr = eda_stats.get("correlation_matrix", {}) or {}
    num_cols = list(corr.keys())
    corr_pairs = []
    for i, col_a in enumerate(num_cols):
        if any(tok in col_a.lower() for tok in ["transactionid", "customerid", "uuid"]):
            continue
        for col_b in num_cols[i + 1 :]:
            if any(tok in col_b.lower() for tok in ["transactionid", "customerid", "uuid"]):
                continue
            val = corr.get(col_a, {}).get(col_b)
            if isinstance(val, (int, float)) and abs(val) >= 0.35:
                corr_pairs.append((abs(val), val, col_a, col_b))

    corr_pairs.sort(reverse=True)
    for _, val, col_a, col_b in corr_pairs[:3]:
        if val < 0:
            add_insight({
                "type": "risk",
                "title": f"Negative Correlation: {col_a} vs {col_b}",
                "category": "Statistical Elasticity",
                "description": f"Pearson correlation between {col_a} and {col_b} is {val:.2f}. Increases in {col_a} correspond with decreases in {col_b}.",
                "metric_impact": f"{col_b} Sensitivity",
                "metric_value": f"r = {val:.2f}",
                "confidence": "high" if abs(val) >= 0.6 else "medium",
            })
        else:
            add_insight({
                "type": "opportunity",
                "title": f"{col_a} Strongly Drives {col_b}",
                "category": "Key Growth Driver",
                "description": f"Strong positive correlation (r = {val:.2f}) indicates higher {col_a} aligns with higher {col_b}. Scaling {col_a} offers direct upside.",
                "metric_impact": col_b,
                "metric_value": f"r = +{val:.2f}",
                "confidence": "high" if abs(val) >= 0.6 else "medium",
            })

    # 2. Analyze forecast trajectory from predictions
    forecast_summary = predictions.get("forecast_summary", {})
    if predictions.get("forecast_available") and forecast_summary:
        growth_pct = float(forecast_summary.get("growth_pct", 0.0))
        target_col = forecast_summary.get("target_column", "Metric")
        total_90d = float(forecast_summary.get("total_90d", 0.0))
        if growth_pct >= 0:
            add_insight({
                "type": "opportunity",
                "title": f"Positive 90-Day Trajectory in {target_col}",
                "category": "Revenue & Volume Forecast",
                "description": f"OLS time-series regression projects {total_90d:,.2f} total {target_col} over the next 90 days ({growth_pct:+.1f}% vs. recent daily baseline).",
                "metric_impact": f"90-Day {target_col}",
                "metric_value": f"{growth_pct:+.1f}%",
                "confidence": "high",
            })
        else:
            add_insight({
                "type": "risk",
                "title": f"Projected Contraction in {target_col}",
                "category": "Forecast Risk",
                "description": f"OLS regression projects a {growth_pct:.1f}% daily decline in {target_col} over the next 90 days (projected total: {total_90d:,.2f}).",
                "metric_impact": f"90-Day {target_col}",
                "metric_value": f"{growth_pct:.1f}%",
                "confidence": "high",
            })

    # 3. Analyze classification / churn risk from predictions
    churn_analysis = predictions.get("churn_risk_analysis", {})
    if predictions.get("classification_available") and churn_analysis:
        target_name = churn_analysis.get("target_column", "Churn")
        pos_rate = float(churn_analysis.get("positive_rate_pct", 0.0))
        crit_cnt = int(churn_analysis.get("critical_risk_count", 0))
        high_risk_custs = churn_analysis.get("high_risk_customers", [])
        peak_prob = max([float(c.get("churn_probability", 0)) for c in high_risk_custs] or [0.0])
        add_insight({
            "type": "risk",
            "title": f"High-Risk {target_name} Exposure Detected",
            "category": "Retention & Risk Modeling",
            "description": f"Observed {target_name} rate is {pos_rate:.1f}% across {churn_analysis.get('total_records', 0)} records. Logistic regression flags {crit_cnt} accounts above 70% probability (peak: {peak_prob * 100:.1f}%).",
            "metric_impact": f"{target_name} Rate",
            "metric_value": f"{pos_rate:.1f}% ({crit_cnt} critical)",
            "confidence": "high",
        })

    # 4. Analyze data quality anomalies from cleaning audit
    audit = eda_stats.get("cleaning_audit", {})
    if audit:
        dups = int(audit.get("removed_duplicates", 0))
        imputed_map = audit.get("imputed_missing", {}) or {}
        capped_map = audit.get("capped_outliers", {}) or {}
        total_imputed = sum(int(v) for v in imputed_map.values())
        total_capped = sum(int(v) for v in capped_map.values())
        if dups > 0 or total_imputed > 0 or total_capped > 0:
            add_insight({
                "type": "risk",
                "title": "Upstream Data Quality Anomalies Remediated",
                "category": "Data Integrity",
                "description": f"Cleaning pipeline removed {dups} duplicate rows, imputed {total_imputed} missing cells across {len(imputed_map)} column(s), and IQR-capped {total_capped} outlier values.",
                "metric_impact": "Dataset Completeness",
                "metric_value": f"{dups + total_imputed + total_capped} fixes",
                "confidence": "high",
            })

    # 5. Analyze categorical concentration / niche segments
    cat_sums = eda_stats.get("categorical_summaries", {}) or {}
    for cat_col, counts in cat_sums.items():
        if any(tok in cat_col.lower() for tok in ["id", "date", "time"]):
            continue
        if len(counts) > 1:
            sorted_cats = sorted(counts.items(), key=lambda x: x[1], reverse=True)
            largest_cat, max_sz = sorted_cats[0]
            smallest_cat, min_sz = sorted_cats[-1]
            total_top = max(sum(counts.values()), 1)
            share_pct = round((max_sz / total_top) * 100, 1)
            add_insight({
                "type": "opportunity",
                "title": f"Segment Imbalance in {cat_col}: {largest_cat} vs {smallest_cat}",
                "category": "Segment Mix",
                "description": f"'{largest_cat}' leads {cat_col} with {max_sz} records ({share_pct}% share), while '{smallest_cat}' has {min_sz} records and may represent an under-served niche.",
                "metric_impact": f"{cat_col} Distribution",
                "metric_value": f"{share_pct}% top share",
                "confidence": "medium",
            })
            break

    # 6. Grounded fallback if dataset had no strong correlations/categories/targets
    if not insights_list:
        row_cnt = eda_stats.get("row_count", "unknown")
        col_cnt = eda_stats.get("column_count", "unknown")
        add_insight({
            "type": "opportunity",
            "title": "Dataset Profiled Successfully",
            "category": "Baseline Audit",
            "description": f"Analyzed {row_cnt} cleaned records across {col_cnt} features. No extreme correlation spikes or missing-value anomalies remain.",
            "metric_impact": "Data Readiness",
            "metric_value": f"{row_cnt} rows",
            "confidence": "medium",
        })

    print(f"Generated {len(insights_list)} strategic risk and opportunity cards.")
    for ins in insights_list:
        print(f" - [{ins['type'].upper()}] {ins['title']}")

    completed = list(state.get("completed_steps", []))
    if "insight" not in completed:
        completed.append("insight")

    return {
        "insights": insights_list,
        "completed_steps": completed,
    }
