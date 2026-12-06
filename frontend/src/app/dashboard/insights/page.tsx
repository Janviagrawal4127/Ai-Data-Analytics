"use client";

import React, { useEffect, useState } from "react";
import { fetchLatestResults, PipelineResults } from "@/lib/api";
import EmptyDatasetState from "@/components/ui/EmptyDatasetState";

export default function InsightsPage() {
  const [results, setResults] = useState<PipelineResults | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<"all" | "opportunity" | "risk">("all");

  useEffect(() => {
    fetchLatestResults()
      .then((data) => {
        setResults(data);
        setError(null);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Backend offline"))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-on-surface-variant font-mono text-sm gap-3">
        <span className="material-symbols-outlined animate-spin text-primary">progress_activity</span>
        Loading strategic insights...
      </div>
    );
  }

  if (!results?.has_data) {
    return (
      <EmptyDatasetState
        title="No Insights Generated Yet"
        description="Upload a dataset so the Insight and Recommendation agents can analyze correlations, anomalies, and risks."
        error={error}
      />
    );
  }

  const insights = results.insights || [];
  const recommendations = results.recommendations || [];
  const filteredInsights = insights.filter((item) =>
    filter === "all" ? true : item.type === filter
  );
  const opportunityCount = insights.filter((i) => i.type === "opportunity").length;
  const riskCount = insights.filter((i) => i.type === "risk").length;

  return (
    <div className="flex flex-col relative w-full h-full space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="material-symbols-outlined text-tertiary text-xl">tips_and_updates</span>
            <span className="font-label text-xs uppercase tracking-widest text-tertiary font-bold">
              Autonomous Intelligence · {results.dataset_name}
            </span>
          </div>
          <h2 className="font-display text-2xl md:text-3xl font-bold text-on-surface">
            Strategic Insights &amp; Recommendations
          </h2>
          <p className="font-body text-sm text-on-surface-variant mt-1">
            Derived directly from your uploaded dataset by the Insight Generator and Recommendation agents.
          </p>
        </div>

        {/* Filter Tabs */}
        <div className="flex items-center p-1 rounded-lg bg-surface-container/60 border border-white/5 self-start">
          <button
            onClick={() => setFilter("all")}
            className={`px-3 py-1.5 rounded-md text-xs font-label font-semibold transition-all ${
              filter === "all"
                ? "bg-primary text-on-primary shadow-[0_0_10px_rgba(124,58,237,0.3)]"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            All ({insights.length})
          </button>
          <button
            onClick={() => setFilter("opportunity")}
            className={`px-3 py-1.5 rounded-md text-xs font-label font-semibold transition-all flex items-center gap-1 ${
              filter === "opportunity"
                ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            Opportunities ({opportunityCount})
          </button>
          <button
            onClick={() => setFilter("risk")}
            className={`px-3 py-1.5 rounded-md text-xs font-label font-semibold transition-all flex items-center gap-1 ${
              filter === "risk"
                ? "bg-error/20 text-error border border-error/30"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            Risks ({riskCount})
          </button>
        </div>
      </div>

      {/* Insights Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
        {filteredInsights.map((insight, idx) => {
          const isOpp = insight.type === "opportunity";
          const linkedRec = recommendations.find((r) => r.linked_insight === insight.title);
          return (
            <div
              key={`${insight.title}-${idx}`}
              className={`glass-card rounded-xl p-5 border transition-all duration-300 flex flex-col justify-between ${
                isOpp ? "border-emerald-500/20" : "border-error/20"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-3">
                  <span
                    className={`px-2.5 py-0.5 rounded text-[10px] font-mono font-bold flex items-center gap-1 ${
                      isOpp
                        ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/30"
                        : "bg-error/10 text-error border border-error/30"
                    }`}
                  >
                    <span className="material-symbols-outlined text-xs">
                      {isOpp ? "trending_up" : "warning"}
                    </span>
                    {isOpp ? "OPPORTUNITY" : "RISK"}
                  </span>
                  <span className="text-[10px] font-mono text-outline-variant uppercase">
                    {insight.confidence} confidence
                  </span>
                </div>

                <h3 className="font-display text-base font-bold text-on-surface mb-2 leading-snug">
                  {insight.title}
                </h3>

                <p className="font-body text-xs text-on-surface-variant leading-relaxed mb-4">
                  {insight.description}
                </p>

                <div className="p-3 rounded-lg bg-surface/50 border border-white/5 flex items-center justify-between mb-4">
                  <span className="text-[11px] font-label text-outline-variant">
                    {insight.metric_impact}
                  </span>
                  <span className={`font-mono text-xs font-bold ${isOpp ? "text-emerald-400" : "text-error"}`}>
                    {insight.metric_value || "Observed"}
                  </span>
                </div>
              </div>

              {linkedRec && (
                <div className="pt-3 border-t border-white/5 text-[11px] text-on-surface">
                  <span className="font-semibold text-primary">Recommended Action: </span>
                  {linkedRec.action_item} ({linkedRec.timeframe})
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Recommendations Table */}
      {recommendations.length > 0 && (
        <div className="glass-card rounded-xl border border-white/5 overflow-hidden">
          <div className="p-5 border-b border-white/5 bg-surface-container-high/20">
            <h3 className="font-display text-base font-bold text-on-surface">
              Prioritized Action Plan ({recommendations.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-white/10 text-on-surface-variant font-mono text-[11px] bg-surface/30">
                  <th className="py-3 px-4">Action Item</th>
                  <th className="py-3 px-4">Description</th>
                  <th className="py-3 px-4">ROI</th>
                  <th className="py-3 px-4">Timeframe</th>
                  <th className="py-3 px-4">Effort</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {recommendations.map((rec, i) => (
                  <tr key={i} className="hover:bg-white/5">
                    <td className="py-3 px-4 font-semibold text-on-surface">{rec.action_item}</td>
                    <td className="py-3 px-4 text-on-surface-variant">{rec.description}</td>
                    <td className="py-3 px-4 font-mono text-emerald-400">{rec.roi}</td>
                    <td className="py-3 px-4 font-mono text-on-surface-variant">{rec.timeframe}</td>
                    <td className="py-3 px-4 font-mono text-on-surface-variant">{rec.effort}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
