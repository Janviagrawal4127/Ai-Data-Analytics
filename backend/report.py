import os
import json
import html
from datetime import datetime
from typing import Dict, Any
from backend.state import GraphState


ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def report_node(state: GraphState) -> Dict[str, Any]:
    """
    Report Generator Agent (📄): Assembles actual EDA metrics, cleaning audit,
    chart specs, ML predictions, insights, and recommendations into an executive HTML summary.
    """
    print("\n--- [Report Generator Agent] ---")

    eda_stats = state.get("eda_stats", {}) or {}
    chart_specs = state.get("chart_specs", []) or []
    insights = state.get("insights", []) or []
    recommendations = state.get("recommendations", []) or []
    pred_path = state.get("predictions_path")

    predictions: Dict[str, Any] = {}
    if pred_path:
        resolved_pred = pred_path if os.path.isabs(pred_path) else os.path.join(ROOT, pred_path)
        if os.path.exists(resolved_pred):
            try:
                with open(resolved_pred, "r", encoding="utf-8") as f:
                    predictions = json.load(f)
            except Exception:
                predictions = {}

    raw_profile = eda_stats.get("raw_profile", {}) or {}
    dataset_name = html.escape(str(raw_profile.get("source_filename") or os.path.basename(state.get("active_dataset_path") or "Uploaded Dataset")))
    audit = eda_stats.get("cleaning_audit", {}) or {}
    imputed_count = sum(int(v) for v in (audit.get("imputed_missing", {}) or {}).values())
    capped_count = sum(int(v) for v in (audit.get("capped_outliers", {}) or {}).values())
    dup_count = int(audit.get("removed_duplicates", 0))
    generated_at = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    html_content = f"""<!DOCTYPE html>
<html>
<head>
    <meta charset="utf-8">
    <title>AnalytixAI Executive Analytics Report — {dataset_name}</title>
    <style>
        body {{
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
            background-color: #0f172a;
            color: #e2e8f0;
            margin: 0;
            padding: 40px 20px;
            line-height: 1.6;
        }}
        .container {{
            max-width: 960px;
            margin: 0 auto;
            background: #1e293b;
            padding: 32px;
            border-radius: 12px;
            border: 1px solid #334155;
        }}
        h1, h2, h3 {{ color: #a78bfa; margin-top: 0; }}
        h1 {{ border-bottom: 2px solid #7c3aed; padding-bottom: 12px; text-align: center; }}
        .meta {{ text-align: center; color: #94a3b8; font-size: 13px; margin-bottom: 28px; }}
        .section {{ margin-bottom: 32px; padding-bottom: 20px; border-bottom: 1px solid #334155; }}
        .section:last-child {{ border-bottom: none; }}
        .grid {{ display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px; margin-top: 14px; }}
        .card {{ background: #0f172a; padding: 16px; border-radius: 8px; border-left: 4px solid #64748b; }}
        .card.opportunity {{ border-left-color: #10b981; }}
        .card.risk {{ border-left-color: #ef4444; }}
        .card h4 {{ margin: 0 0 8px 0; color: #f8fafc; }}
        table {{ width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 14px; }}
        th, td {{ text-align: left; padding: 10px; border-bottom: 1px solid #334155; }}
        th {{ background-color: #0f172a; color: #38bdf8; }}
        .badge {{ display: inline-block; padding: 3px 10px; border-radius: 9999px; font-size: 12px; font-weight: bold; }}
        .badge.high {{ background-color: #065f46; color: #34d399; }}
        .badge.medium {{ background-color: #78350f; color: #fbbf24; }}
        .badge.low {{ background-color: #1e3a8a; color: #60a5fa; }}
    </style>
</head>
<body>
    <div class="container">
        <h1>AnalytixAI Executive Analytics Report</h1>
        <p class="meta">Dataset: <strong>{dataset_name}</strong> &middot; Generated: {generated_at}</p>

        <div class="section">
            <h2>1. Dataset Integrity & Quality Audit</h2>
            <ul>
                <li><strong>Raw Rows &rarr; Cleaned Rows:</strong> {audit.get("rows_before", eda_stats.get("row_count", "N/A"))} &rarr; {audit.get("rows_after", eda_stats.get("row_count", "N/A"))}</li>
                <li><strong>Total Features:</strong> {eda_stats.get("column_count", "N/A")}</li>
                <li><strong>Duplicates Removed:</strong> {dup_count}</li>
                <li><strong>Missing Values Imputed:</strong> {imputed_count} ({html.escape(", ".join(f"{k}: {v}" for k, v in (audit.get("imputed_missing") or {}).items()) or "None")})</li>
                <li><strong>Outliers IQR-Capped:</strong> {capped_count} ({html.escape(", ".join(f"{k}: {v}" for k, v in (audit.get("capped_outliers") or {}).items()) or "None")})</li>
            </ul>
        </div>

        <div class="section">
            <h2>2. Descriptive Statistics (Numerical Columns)</h2>
            <table>
                <thead>
                    <tr>
                        <th>Column</th>
                        <th>Mean</th>
                        <th>Std</th>
                        <th>Min</th>
                        <th>Median (50%)</th>
                        <th>Max</th>
                    </tr>
                </thead>
                <tbody>
"""

    desc_stats = eda_stats.get("descriptive_stats", {}) or {}
    if desc_stats:
        for col, st in desc_stats.items():
            html_content += (
                f"<tr><td><strong>{html.escape(str(col))}</strong></td>"
                f"<td>{st.get('mean', '—')}</td>"
                f"<td>{st.get('std', '—')}</td>"
                f"<td>{st.get('min', '—')}</td>"
                f"<td>{st.get('50%', '—')}</td>"
                f"<td>{st.get('max', '—')}</td></tr>"
            )
    else:
        html_content += "<tr><td colspan='6'>No numerical descriptive statistics available.</td></tr>"

    html_content += """
                </tbody>
            </table>
        </div>

        <div class="section">
            <h2>3. Categorical Dimensions Summary</h2>
            <table>
                <thead>
                    <tr>
                        <th>Categorical Column</th>
                        <th>Top Values & Counts</th>
                    </tr>
                </thead>
                <tbody>
"""

    cat_sums = eda_stats.get("categorical_summaries", {}) or {}
    if cat_sums:
        for col, counts in cat_sums.items():
            counts_str = ", ".join([f"{html.escape(str(k))}: {v}" for k, v in counts.items()])
            html_content += f"<tr><td><strong>{html.escape(str(col))}</strong></td><td>{counts_str}</td></tr>"
    else:
        html_content += "<tr><td colspan='2'>No categorical dimensions available.</td></tr>"

    html_content += """
                </tbody>
            </table>
        </div>

        <div class="section">
            <h2>4. Predictive Modeling Summary</h2>
            <ul>
"""
    if predictions.get("forecast_available"):
        fs = predictions.get("forecast_summary", {})
        mm = fs.get("model_metrics", {})
        html_content += (
            f"<li><strong>90-Day Forecast ({html.escape(str(fs.get('target_column', 'Target')))}):</strong> "
            f"Total Projected = {fs.get('total_90d', 0):,.2f} ({fs.get('growth_pct', 0):+.1f}% vs. recent baseline), "
            f"R&sup2; = {mm.get('r2', 'N/A')}, MAE = {mm.get('mae', 'N/A')}</li>"
        )
    else:
        html_content += f"<li><strong>90-Day Forecast:</strong> {html.escape(str(predictions.get('forecast_reason', 'Not applicable for this dataset.')))}</li>"

    if predictions.get("classification_available"):
        ca = predictions.get("churn_risk_analysis", {})
        cm = ca.get("model_metrics", {})
        html_content += (
            f"<li><strong>Risk Classification ({html.escape(str(ca.get('target_column', 'Target')))}):</strong> "
            f"Observed Rate = {ca.get('positive_rate_pct', 0):.1f}%, Critical Risk (&ge;70%) = {ca.get('critical_risk_count', 0)}, "
            f"Accuracy = {cm.get('accuracy', 'N/A')}, ROC-AUC = {cm.get('roc_auc', 'N/A')}</li>"
        )
    else:
        html_content += f"<li><strong>Risk Classification:</strong> {html.escape(str(predictions.get('classification_reason', 'Not applicable for this dataset.')))}</li>"

    html_content += """
            </ul>
        </div>

        <div class="section">
            <h2>5. Generated Chart Specifications</h2>
            <ul>
"""
    if chart_specs:
        for spec in chart_specs:
            html_content += (
                f"<li><strong>{html.escape(str(spec.get('title', 'Chart')))}</strong> "
                f"({html.escape(str(spec.get('type', 'bar')).upper())}: X={html.escape(str(spec.get('xKey', '')))}, Y={html.escape(str(spec.get('yKey', '')))})</li>"
            )
    else:
        html_content += "<li>No visual chart specifications generated.</li>"

    html_content += """
            </ul>
        </div>

        <div class="section">
            <h2>6. Strategic Business Insights</h2>
            <div class="grid">
"""
    if insights:
        for ins in insights:
            card_class = "opportunity" if ins.get("type") == "opportunity" else "risk"
            icon = "&#128161;" if card_class == "opportunity" else "&#9888;&#65039;"
            html_content += f"""
                <div class="card {card_class}">
                    <h4>{icon} {html.escape(str(ins.get('title', 'Insight')))}</h4>
                    <p>{html.escape(str(ins.get('description', '')))}</p>
                    <p style="margin-top: 10px; font-size: 13px; color: #94a3b8;">
                        <strong>Impact Target:</strong> {html.escape(str(ins.get('metric_impact', 'N/A')))}<br>
                        <strong>Confidence:</strong> {html.escape(str(ins.get('confidence', 'medium')).upper())}
                    </p>
                </div>
"""
    else:
        html_content += "<p>No insights discovered.</p>"

    html_content += """
            </div>
        </div>

        <div class="section">
            <h2>7. Actionable Priority Recommendations</h2>
            <table>
                <thead>
                    <tr>
                        <th>Action Item</th>
                        <th>Description</th>
                        <th>ROI</th>
                        <th>Timeframe</th>
                        <th>Effort</th>
                    </tr>
                </thead>
                <tbody>
"""
    if recommendations:
        for rec in recommendations:
            roi_val = str(rec.get("roi", "Medium"))
            roi_class = roi_val.lower() if roi_val.lower() in {"high", "medium", "low"} else "medium"
            html_content += f"""
                    <tr>
                        <td><strong>{html.escape(str(rec.get('action_item', '')))}</strong></td>
                        <td style="font-size: 13px; color: #cbd5e1;">{html.escape(str(rec.get('description', '')))}</td>
                        <td><span class="badge {roi_class}">{html.escape(roi_val)}</span></td>
                        <td style="font-size: 13px;">{html.escape(str(rec.get('timeframe', '')))}</td>
                        <td style="font-size: 13px; color: #94a3b8;">{html.escape(str(rec.get('effort', '')))}</td>
                    </tr>
"""
    else:
        html_content += "<tr><td colspan='5'>No business action recommendations formulated.</td></tr>"

    html_content += """
                </tbody>
            </table>
        </div>
    </div>
</body>
</html>
"""

    out_dir = os.path.join(ROOT, "data/outputs")
    os.makedirs(out_dir, exist_ok=True)
    report_abs = os.path.join(out_dir, "report.html")
    report_path = "data/outputs/report.html"
    with open(report_abs, "w", encoding="utf-8") as f:
        f.write(html_content)

    print(f"Successfully generated HTML report: {report_path}")

    completed = list(state.get("completed_steps", []))
    if "report" not in completed:
        completed.append("report")

    return {
        "report_path": report_path,
        "completed_steps": completed,
    }
