"""
Business Strategy AI Chatbot Agent (🧑‍💼)
Powered by Groq LLM (Llama 3.3 70B) with live analytics data injection from the uploaded dataset.
"""

import os
import json
import pandas as pd
from typing import List, Dict


def _load_data_context() -> str:
    """Load live analytics data from the latest uploaded dataset run."""
    ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    context_parts: List[str] = []

    results_file = os.path.join(ROOT, "data/outputs/latest_results.json")
    latest_results: Dict = {}
    if os.path.exists(results_file):
        try:
            with open(results_file, "r", encoding="utf-8") as f:
                latest_results = json.load(f)
        except Exception:
            latest_results = {}

    if latest_results:
        dataset_name = latest_results.get("dataset_name", "Uploaded Dataset")
        eda = latest_results.get("eda_stats", {}) or {}
        context_parts.append(f"Active Dataset: {dataset_name} ({eda.get('row_count', '?')} rows, {eda.get('column_count', '?')} columns)")

        num_cols = eda.get("numerical_columns", []) or []
        cat_cols = eda.get("categorical_columns", []) or []
        if num_cols:
            context_parts.append(f"Numerical Features: {', '.join(num_cols[:10])}")
        if cat_cols:
            context_parts.append(f"Categorical Features: {', '.join(cat_cols[:10])}")

        desc = eda.get("descriptive_stats", {}) or {}
        for col in list(desc.keys())[:5]:
            st = desc[col]
            context_parts.append(
                f"Column '{col}': mean={st.get('mean')}, min={st.get('min')}, max={st.get('max')}"
            )

        insights = latest_results.get("insights", []) or []
        for ins in insights[:5]:
            context_parts.append(f"Insight [{ins.get('type', 'info').upper()}]: {ins.get('title')} — {ins.get('description')}")

        recs = latest_results.get("recommendations", []) or []
        for rec in recs[:4]:
            context_parts.append(f"Recommendation: {rec.get('action_item')} (ROI: {rec.get('roi')}, Timeframe: {rec.get('timeframe')})")

    # Load predictions
    try:
        pred_file = os.path.join(ROOT, "data/outputs/predictions.json")
        if os.path.exists(pred_file):
            with open(pred_file, "r", encoding="utf-8") as f:
                preds = json.load(f)
            if preds.get("forecast_available"):
                fs = preds.get("forecast_summary", {})
                context_parts.append(
                    f"90-Day Forecast ({fs.get('target_column')}): {fs.get('total_90d', 0):,.2f} ({fs.get('growth_pct', 0):+.1f}% vs. recent baseline)"
                )
            if preds.get("classification_available"):
                ca = preds.get("churn_risk_analysis", {})
                context_parts.append(
                    f"Risk Classification ({ca.get('target_column')}): rate={ca.get('positive_rate_pct', 0):.1f}%, critical accounts (>70% prob)={ca.get('critical_risk_count', 0)}"
                )
    except Exception:
        pass

    # Also summarize cleaned CSV domain metrics if present
    try:
        cleaned_csv = latest_results.get("cleaned_dataset_path") or "data/cleaned_data.csv"
        full_csv = cleaned_csv if os.path.isabs(cleaned_csv) else os.path.join(ROOT, cleaned_csv)
        if os.path.exists(full_csv):
            df = pd.read_csv(full_csv)
            if "Amount" in df.columns:
                context_parts.append(f"Total Amount/Revenue: ${df['Amount'].sum():,.2f} (Avg: ${df['Amount'].mean():,.2f})")
            if "Margin" in df.columns:
                context_parts.append(f"Average Margin: {df['Margin'].mean() * 100:.1f}%")
            if "Region" in df.columns and "Amount" in df.columns:
                region_rev = df.groupby("Region")["Amount"].sum().sort_values(ascending=False)
                top_regions = ", ".join([f"{r}: ${v:,.0f}" for r, v in region_rev.head(4).items()])
                context_parts.append(f"Revenue by Region: {top_regions}")
    except Exception:
        pass

    return "\n".join(f"  - {p}" for p in context_parts) if context_parts else ""


SYSTEM_PROMPT_TEMPLATE = """You are AnalytixAI Strategy Advisor — a world-class Chief Analytics Officer and Business Intelligence consultant embedded inside the AnalytixAI enterprise analytics platform.

Your job is to help business executives, data analysts, and operations managers:
1. Understand their uploaded dataset's performance, trends, and anomalies
2. Make smart, data-driven strategic decisions
3. Identify growth opportunities and risk vectors
4. Build actionable go-to-market or operational strategies
5. Interpret analytics outputs and ML predictions in plain business language
6. Provide recommendations with clear ROI, timeframe, and risk assessment

Communication style:
- Professional yet conversational — like a trusted advisor
- Always cite specific numbers when available from the data context below
- Never invent figures if no dataset has been uploaded yet; instead advise the user to upload a dataset first
- Be direct and opinionated — give clear recommendations, not vague generalities
- Structure responses with clear headings and bullets for readability

{data_context_block}

If the user asks something outside business strategy or analytics, gently redirect them back to business topics and explain how AnalytixAI can help."""


def build_system_prompt(include_data: bool = True) -> str:
    """Build the full system prompt with optional live data context."""
    data_block = ""
    if include_data:
        ctx = _load_data_context()
        if ctx:
            data_block = f"""
=== LIVE BUSINESS ANALYTICS (from uploaded dataset run) ===
{ctx}
============================================================
Reference these real figures when answering questions about the data."""
        else:
            data_block = "\n=== LIVE BUSINESS ANALYTICS ===\nNo dataset has been uploaded and processed yet.\n"

    return SYSTEM_PROMPT_TEMPLATE.format(data_context_block=data_block)


from backend.groq_client import create_groq_chat_completion, get_groq_api_key


def chat_with_groq(
    messages: List[Dict[str, str]],
    include_data_context: bool = True,
) -> Dict[str, str]:
    """
    Send a conversation to Groq LLM and return the assistant response.
    """
    api_key = get_groq_api_key()
    if not api_key:
        return {
            "role": "assistant",
            "content": (
                "I need a Groq API key to function. Please add `Groq_API=your_key` "
                "to your `.env` file. Get a free key at https://console.groq.com/"
            ),
        }

    system_prompt = build_system_prompt(include_data=include_data_context)
    payload = [{"role": "system", "content": system_prompt}]
    for msg in messages:
        payload.append({"role": msg["role"], "content": msg["content"]})

    try:
        result = create_groq_chat_completion(
            messages=payload,
            temperature=0.7,
            max_tokens=2048,
        )
        return {
            "role": "assistant",
            "content": result["content"],
            "model": result["model"],
        }
    except Exception as e:
        return {
            "role": "assistant",
            "content": f"Connection error: {str(e)}\n\nPlease verify your Groq API key.",
        }
