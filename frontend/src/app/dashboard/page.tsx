"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { fetchLatestResults, PipelineResults } from "@/lib/api";
import EmptyDatasetState from "@/components/ui/EmptyDatasetState";

export default function DashboardPage() {
  const [results, setResults] = useState<PipelineResults | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeChartIdx, setActiveChartIdx] = useState(0);

  useEffect(() => {
    fetchLatestResults()
      .then((data) => {
        setResults(data);
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Backend offline");
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-on-surface-variant font-mono text-sm gap-3">
        <span className="material-symbols-outlined animate-spin text-primary">progress_activity</span>
        Loading live dataset metrics...
      </div>
    );
  }

  if (!results?.has_data) {
    return (
      <EmptyDatasetState
        title="No Dataset Processed Yet"
        description="Upload a CSV, JSON, Excel, or Parquet dataset to execute the 12-agent pipeline and populate Central Command with real metrics."
        error={error}
      />
    );
  }

  const eda = results.eda_stats || {};
  const audit = eda.cleaning_audit;
  const insights = results.insights || [];
  const recommendations = results.recommendations || [];
  const charts = results.chart_specs || [];
  const completedSteps = results.completed_steps || [];
  const topRisk = insights.find((i) => i.type === "risk");
  const activeChart = charts[activeChartIdx] || charts[0];

  const imputedTotal = audit
    ? Object.values(audit.imputed_missing || {}).reduce((a, b) => a + b, 0)
    : 0;
  const cappedTotal = audit
    ? Object.values(audit.capped_outliers || {}).reduce((a, b) => a + b, 0)
    : 0;
  const highConfidenceCount = insights.filter((i) => i.confidence === "high").length;

  // Render bars for active chart preview
  const chartPoints = (activeChart?.data || []).slice(0, 12);
  const numericYValues = chartPoints.map((pt) => Number(pt[activeChart?.yKey || ""] ?? 0));
  const maxY = Math.max(...numericYValues, 1);

  return (
    <div className="flex flex-col relative w-full h-full space-y-6">
      {/* Live Pipeline Ticker */}
      <div className="ticker-wrap border border-white/5 py-2.5 px-4 bg-surface-container-low rounded-xl overflow-hidden">
        <div className="font-label text-label-sm text-secondary flex flex-wrap gap-6 items-center">
          <span className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[14px]">bolt</span>
            Active Dataset: <strong className="text-on-surface">{results.dataset_name}</strong>
          </span>
          <span className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[14px]">cleaning_services</span>
            Cleaned: {audit?.removed_duplicates ?? 0} duplicates removed · {imputedTotal} nulls imputed · {cappedTotal} outliers capped
          </span>
          <span className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[14px]">description</span>
            {insights.length} insights &amp; {recommendations.length} recommendations compiled
          </span>
        </div>
      </div>

      {/* Top Risk Banner (only if real risk exists) */}
      {topRisk && (
        <div className="bg-error-container/20 border border-error/30 py-3 px-6 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 rounded-xl">
          <div className="flex items-center gap-3 text-error">
            <span className="material-symbols-outlined" style={{ fontVariationSettings: "'FILL' 1" }}>
              warning
            </span>
            <span className="font-label text-label-md">
              {topRisk.title}: {topRisk.description}
            </span>
          </div>
          <Link href="/dashboard/insights" className="text-error hover:text-white transition-colors shrink-0">
            <span className="font-label text-label-sm underline">Inspect Insights</span>
          </Link>
        </div>
      )}

      <div className="flex-1 space-y-6">
        <header className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-display-lg text-on-surface">Central Command</h2>
            <p className="font-body text-body-lg text-on-surface-variant mt-1">
              Live analytics snapshot for <span className="text-primary font-mono">{results.dataset_name}</span>
            </p>
          </div>
          <Link
            href="/dashboard/upload"
            className="px-4 py-2 rounded-lg bg-primary/15 border border-primary/40 text-primary font-label text-xs font-semibold hover:bg-primary/25 transition-colors self-start"
          >
            Upload New Dataset
          </Link>
        </header>

        {/* KPI Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-gutter">
          <div className="glass-card rounded-xl p-6 flex flex-col justify-between">
            <div className="flex justify-between items-start mb-4">
              <span className="font-label text-label-md text-on-surface-variant">Cleaned Dataset Rows</span>
              <div className="w-8 h-8 rounded bg-primary/10 flex items-center justify-center text-primary">
                <span className="material-symbols-outlined">table_rows</span>
              </div>
            </div>
            <div>
              <div className="font-display text-headline-lg font-bold text-on-surface">
                {(eda.row_count ?? 0).toLocaleString()}
              </div>
              <div className="text-xs font-mono text-tertiary mt-1">
                From {audit?.rows_before ?? eda.row_count ?? 0} raw rows
              </div>
            </div>
          </div>

          <div className="glass-card rounded-xl p-6 flex flex-col justify-between">
            <div className="flex justify-between items-start mb-4">
              <span className="font-label text-label-md text-on-surface-variant">Features Profiled</span>
              <div className="w-8 h-8 rounded bg-secondary/10 flex items-center justify-center text-secondary">
                <span className="material-symbols-outlined">view_column</span>
              </div>
            </div>
            <div>
              <div className="font-display text-headline-lg font-bold text-on-surface">{eda.column_count ?? 0}</div>
              <div className="text-xs font-mono text-on-surface-variant mt-1">
                {(eda.numerical_columns || []).length} numeric · {(eda.categorical_columns || []).length} categorical
              </div>
            </div>
          </div>

          <div className="glass-card rounded-xl p-6 flex flex-col justify-between">
            <div className="flex justify-between items-start mb-4">
              <span className="font-label text-label-md text-on-surface-variant">Insights Discovered</span>
              <div className="w-8 h-8 rounded bg-tertiary/10 flex items-center justify-center text-tertiary">
                <span className="material-symbols-outlined">tips_and_updates</span>
              </div>
            </div>
            <div>
              <div className="font-display text-headline-lg font-bold text-on-surface">{insights.length}</div>
              <div className="text-xs font-mono text-tertiary mt-1">{highConfidenceCount} high confidence</div>
            </div>
          </div>

          <div className="glass-card rounded-xl p-6 flex flex-col justify-between">
            <div className="flex justify-between items-start mb-4">
              <span className="font-label text-label-md text-on-surface-variant">Pipeline Steps Run</span>
              <div className="w-8 h-8 rounded bg-primary/10 flex items-center justify-center text-primary">
                <span className="material-symbols-outlined">smart_toy</span>
              </div>
            </div>
            <div>
              <div className="font-display text-headline-lg font-bold text-on-surface">{completedSteps.length}</div>
              <div className="text-xs font-mono text-on-surface-variant mt-1 truncate">
                {completedSteps.join(" → ")}
              </div>
            </div>
          </div>
        </div>

        {/* Lower Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter">
          {/* Primary Chart Preview from Uploaded Dataset */}
          <div className="glass-card rounded-xl lg:col-span-8 flex flex-col">
            <div className="p-6 border-b border-white/5 flex flex-wrap justify-between items-center gap-3">
              <div>
                <h3 className="font-display text-headline-md font-bold text-on-surface">
                  {activeChart?.title || "Dataset Chart Preview"}
                </h3>
                <p className="text-xs text-on-surface-variant font-mono mt-0.5">
                  {activeChart ? `${activeChart.xKey} vs ${activeChart.yKey}` : "No chart spec generated"}
                </p>
              </div>
              {charts.length > 1 && (
                <div className="flex flex-wrap gap-2">
                  {charts.map((c, idx) => (
                    <button
                      key={c.title}
                      onClick={() => setActiveChartIdx(idx)}
                      className={`px-3 py-1 rounded text-label-sm font-label border ${
                        idx === activeChartIdx
                          ? "bg-primary/20 text-primary border-primary/40"
                          : "bg-surface-container-high text-on-surface border-white/10"
                      }`}
                    >
                      {c.type.toUpperCase()}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="p-6 flex-1 min-h-[280px] flex items-end justify-between gap-2">
              {chartPoints.length > 0 ? (
                chartPoints.map((pt, i) => {
                  const val = Number(pt[activeChart.yKey] ?? 0);
                  const heightPct = Math.max(8, Math.round((val / maxY) * 100));
                  const label = String(pt[activeChart.xKey] ?? `#${i + 1}`);
                  return (
                    <div key={i} className="flex-1 flex flex-col items-center h-56 justify-end group min-w-0">
                      <div
                        style={{ height: `${heightPct}%` }}
                        className="w-full max-w-[44px] bg-gradient-to-t from-primary/30 to-secondary/80 rounded-t relative transition-all group-hover:brightness-125"
                      >
                        <div className="absolute -top-8 left-1/2 -translate-x-1/2 opacity-0 group-hover:opacity-100 bg-surface-container-highest px-2 py-1 rounded text-[10px] font-mono transition-opacity z-10 border border-white/10 whitespace-nowrap">
                          {val.toLocaleString()}
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-on-surface-variant mt-2 truncate w-full text-center">
                        {label}
                      </span>
                    </div>
                  );
                })
              ) : (
                <div className="w-full text-center text-sm text-on-surface-variant py-16">
                  No chartable series found in this dataset.
                </div>
              )}
            </div>
          </div>

          {/* Right Summary Cards */}
          <div className="lg:col-span-4 space-y-gutter flex flex-col">
            <div className="glass-card rounded-xl p-6 flex-1">
              <h3 className="font-display text-headline-md font-bold text-on-surface mb-4">Cleaning &amp; Quality Audit</h3>
              <div className="space-y-3 font-mono text-xs">
                <div className="flex justify-between py-1.5 border-b border-white/5">
                  <span className="text-on-surface-variant">Duplicates Removed</span>
                  <span className="text-on-surface font-semibold">{audit?.removed_duplicates ?? 0}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-white/5">
                  <span className="text-on-surface-variant">Nulls Imputed</span>
                  <span className="text-secondary font-semibold">{imputedTotal}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-white/5">
                  <span className="text-on-surface-variant">Outliers Capped (IQR)</span>
                  <span className="text-primary font-semibold">{cappedTotal}</span>
                </div>
                <div className="flex justify-between py-1.5">
                  <span className="text-on-surface-variant">Raw Missing Rate</span>
                  <span className="text-tertiary font-semibold">{eda.raw_profile?.missing_pct ?? 0}%</span>
                </div>
              </div>
            </div>

            <div className="glass-card rounded-xl p-6 bg-gradient-to-br from-surface to-primary-container/10 border-primary/20">
              <div className="flex items-center gap-3 mb-2">
                <span className="material-symbols-outlined text-primary">auto_awesome</span>
                <h4 className="font-label text-label-md font-bold text-primary">Top Recommendation</h4>
              </div>
              <p className="font-body text-body-md text-on-surface-variant text-sm mb-4">
                {recommendations[0]
                  ? `${recommendations[0].action_item}: ${recommendations[0].description}`
                  : "No recommendations generated yet."}
              </p>
              <Link
                href="/dashboard/reports"
                className="text-label-sm font-label text-secondary hover:text-white transition-colors flex items-center gap-1"
              >
                View Full Report <span className="material-symbols-outlined text-[14px]">arrow_forward</span>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
