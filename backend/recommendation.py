from typing import Dict, Any, List
from backend.state import GraphState


def recommendation_node(state: GraphState) -> Dict[str, Any]:
    """
    Recommendation Agent (🎯): Formulates strategic operational actions
    linked directly to discovered dataset insights with ROI, timeframe, and effort estimates.
    """
    print("\n--- [Recommendation Agent] ---")
    insights = state.get("insights", []) or []
    recommendations: List[Dict[str, Any]] = []

    for ins in insights:
        title = ins.get("title", "")
        lower = title.lower()
        impact = ins.get("metric_impact", "Business KPI")
        metric_val = ins.get("metric_value", "")

        if "negative correlation" in lower or "elasticity" in lower or "contraction" in lower:
            recommendations.append({
                "action_item": f"Mitigate {impact} Downside",
                "description": f"Address the trend behind '{title}' ({metric_val}). Run controlled pricing or operational tests to stabilize {impact}.",
                "roi": "High",
                "timeframe": "Medium (2-4 weeks)",
                "effort": "Medium",
                "linked_insight": title,
            })
        elif "churn" in lower or "retention" in lower or "risk exposure" in lower:
            recommendations.append({
                "action_item": "Launch Targeted Retention Intervention",
                "description": f"Prioritize outreach and retention incentives for accounts flagged in '{title}' ({metric_val}).",
                "roi": "High",
                "timeframe": "Short (1-2 weeks)",
                "effort": "Low",
                "linked_insight": title,
            })
        elif "drives" in lower or "positive" in lower or "trajectory" in lower:
            recommendations.append({
                "action_item": f"Double Down on {impact} Drivers",
                "description": f"Capitalize on '{title}' ({metric_val}) by prioritizing campaigns and workflows that amplify this driver.",
                "roi": "High",
                "timeframe": "Short (1-2 weeks)",
                "effort": "Low",
                "linked_insight": title,
            })
        elif "quality" in lower or "anomalies" in lower:
            recommendations.append({
                "action_item": "Enforce Upstream Ingestion Validation",
                "description": f"Add schema and duplicate guards at data capture to prevent recurring anomalies ({metric_val}).",
                "roi": "Medium",
                "timeframe": "Short (1 week)",
                "effort": "Low",
                "linked_insight": title,
            })
        elif "segment" in lower or "niche" in lower or "category" in lower:
            recommendations.append({
                "action_item": f"Rebalance Mix Across {impact}",
                "description": f"Test targeted acquisition in under-represented segments surfaced by '{title}' ({metric_val}).",
                "roi": "Medium",
                "timeframe": "Medium (2-3 weeks)",
                "effort": "Medium",
                "linked_insight": title,
            })

    if not recommendations:
        recommendations.append({
            "action_item": "Schedule Periodic Dataset Audits & Benchmarking",
            "description": "Continue tracking descriptive KPIs and re-run predictive modeling as new records arrive.",
            "roi": "Medium",
            "timeframe": "Short (1-2 weeks)",
            "effort": "Low",
            "linked_insight": insights[0].get("title", "Dataset Baseline") if insights else "Dataset Baseline",
        })

    print(f"Formulated {len(recommendations)} prioritized recommendation items.")
    for rec in recommendations:
        print(f" - Recommended: '{rec['action_item']}' (ROI: {rec['roi']}, Timeframe: {rec['timeframe']})")

    completed = list(state.get("completed_steps", []))
    if "recommendation" not in completed:
        completed.append("recommendation")

    return {
        "recommendations": recommendations,
        "completed_steps": completed,
    }
