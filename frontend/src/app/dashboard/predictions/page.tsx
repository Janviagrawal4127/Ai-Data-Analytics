"use client";

import React, { useState, useEffect } from "react";
import { fetchPredictionsData, PredictionData } from "@/lib/api";
import EmptyDatasetState from "@/components/ui/EmptyDatasetState";

export default function PredictionsPage() {
  const [selectedTab, setSelectedTab] = useState<"forecast" | "churn">("forecast");
  const [data, setData] = useState<PredictionData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchPredictionsData()
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Backend offline");
      })
      .finally(() => setIsLoading(false));
  }, []);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24 text-on-surface-variant font-mono text-sm gap-3">
        <span className="material-symbols-outlined animate-spin text-primary">progress_activity</span>
        Loading predictive model outputs...
      </div>
    );
  }

  if (!data?.has_data) {
    return (
      <EmptyDatasetState
        title="No Predictive Models Trained Yet"
        description="Upload a dataset first so the Predictive Analytics Agent can train OLS forecasting and Logistic Regression risk models."
        error={error}
      />
    );
  }

  const forecastSummary = data.forecast_summary;
  const forecast90 = data.revenue_forecast_90d || [];
  const churnAnalysis = data.churn_risk_analysis;
  const churnList = data.churn_risk_customers || churnAnalysis?.high_risk_customers || [];

  // Group 90-day forecast by month
  const monthlyForecast = (() => {
    const byMonth: Record<string, number> = {};
    for (const pt of forecast90) {
      const d = new Date(pt.date);
      const label = Number.isNaN(d.getTime())
        ? pt.date.slice(0, 7)
        : d.toLocaleString("default", { month: "short", year: "numeric" });
      byMonth[label] = (byMonth[label] || 0) + pt.predicted_sales;
    }
    return Object.entries(byMonth).map(([month, total]) => ({ month, total }));
  })();

  const weeklyBars = forecastSummary?.weekly_trajectory || [];
  const maxWeekly = Math.max(...weeklyBars.map((w) => w.value), 1);

  return (
    <div className="flex flex-col relative w-full h-full space-y-6 pb-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="material-symbols-outlined text-primary text-xl">auto_graph</span>
            <span className="font-label text-xs uppercase tracking-widest text-primary font-bold">
              Predictive AI Engine
            </span>
          </div>
          <h2 className="font-display text-2xl md:text-3xl font-bold text-on-surface">
            Forecasting &amp; Risk Modeling
          </h2>
          <p className="font-body text-sm text-on-surface-variant mt-1">
            Models trained directly on {data.dataset_rows?.toLocaleString() ?? 0} cleaned records from your uploaded dataset.
          </p>
        </div>

        {/* View Switcher */}
        <div className="flex items-center p-1 rounded-lg bg-surface-container/60 border border-white/5 self-start">
          <button
            onClick={() => setSelectedTab("forecast")}
            className={`px-4 py-1.5 rounded-md text-xs font-label font-semibold transition-all flex items-center gap-1.5 ${
              selectedTab === "forecast"
                ? "bg-primary text-on-primary shadow-[0_0_10px_rgba(124,58,237,0.3)]"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            <span className="material-symbols-outlined text-sm">trending_up</span>
            90-Day Forecast
          </button>
          <button
            onClick={() => setSelectedTab("churn")}
            className={`px-4 py-1.5 rounded-md text-xs font-label font-semibold transition-all flex items-center gap-1.5 ${
              selectedTab === "churn"
                ? "bg-primary text-on-primary shadow-[0_0_10px_rgba(124,58,237,0.3)]"
                : "text-on-surface-variant hover:text-on-surface"
            }`}
          >
            <span className="material-symbols-outlined text-sm">person_cancel</span>
            Risk Classification
          </button>
        </div>
      </div>

      {/* KPI Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="glass-card rounded-xl p-5 border border-white/5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-on-surface-variant mb-2">
            <span className="font-label text-xs">
              90-Day Projected {forecastSummary?.target_column || "Value"}
            </span>
            <span className="material-symbols-outlined text-emerald-400 text-lg">payments</span>
          </div>
          <div>
            <div className="font-display text-2xl font-bold text-on-surface">
              {data.forecast_available && forecastSummary
                ? forecastSummary.total_90d.toLocaleString(undefined, { maximumFractionDigits: 0 })
                : "N/A"}
            </div>
            <div className="text-xs text-emerald-400 mt-1 font-mono">
              {data.forecast_available && forecastSummary
                ? `${forecastSummary.growth_pct >= 0 ? "+" : ""}${forecastSummary.growth_pct}% vs. recent baseline`
                : "No time-series target"}
            </div>
          </div>
        </div>

        <div className="glass-card rounded-xl p-5 border border-white/5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-on-surface-variant mb-2">
            <span className="font-label text-xs">
              Observed {churnAnalysis?.target_column || "Positive"} Rate
            </span>
            <span className="material-symbols-outlined text-tertiary text-lg">donut_small</span>
          </div>
          <div>
            <div className="font-display text-2xl font-bold text-on-surface">
              {data.classification_available && churnAnalysis
                ? `${churnAnalysis.positive_rate_pct}%`
                : "N/A"}
            </div>
            <div className="text-xs text-on-surface-variant mt-1 font-mono">
              {data.classification_available && churnAnalysis
                ? `${churnAnalysis.positive_count} of ${churnAnalysis.total_records} records`
                : "No binary target"}
            </div>
          </div>
        </div>

        <div className="glass-card rounded-xl p-5 border border-white/5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-on-surface-variant mb-2">
            <span className="font-label text-xs">Critical Risk Records</span>
            <span className="material-symbols-outlined text-error text-lg">warning</span>
          </div>
          <div>
            <div className="font-display text-2xl font-bold text-error">
              {data.classification_available && churnAnalysis
                ? `${churnAnalysis.critical_risk_count} Records`
                : "N/A"}
            </div>
            <div className="text-xs text-error/80 mt-1 font-mono">&gt; 70% predicted probability</div>
          </div>
        </div>

        <div className="glass-card rounded-xl p-5 border border-white/5 flex flex-col justify-between">
          <div className="flex items-center justify-between text-on-surface-variant mb-2">
            <span className="font-label text-xs">Regression R² Score</span>
            <span className="material-symbols-outlined text-secondary text-lg">verified</span>
          </div>
          <div>
            <div className="font-display text-2xl font-bold text-secondary">
              {data.forecast_available && forecastSummary
                ? forecastSummary.model_metrics.r2
                : "N/A"}
            </div>
            <div className="text-xs text-secondary mt-1 font-mono">
              {data.forecast_available ? "Scikit-Learn OLS" : "Forecast unavailable"}
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      {selectedTab === "forecast" ? (
        data.forecast_available && forecastSummary ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 glass-card rounded-xl p-6 border border-white/5 flex flex-col justify-between">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h3 className="font-display text-base font-bold text-on-surface">
                    90-Day {forecastSummary.target_column} Projection (Weekly)
                  </h3>
                  <p className="text-xs text-on-surface-variant mt-0.5">
                    Linear trend fitted on {forecastSummary.model_metrics.total_periods} historical periods ({forecastSummary.date_column}).
                  </p>
                </div>
                <span className="text-[11px] font-mono px-2.5 py-1 rounded bg-primary/10 text-primary border border-primary/30">
                  90-Day Horizon
                </span>
              </div>

              <div className="w-full h-64 bg-surface-container-low/60 rounded-xl p-4 flex flex-col justify-between border border-white/5">
                <div className="flex justify-between text-[11px] font-mono text-outline-variant">
                  <span>Max Week: {maxWeekly.toLocaleString()}</span>
                  <span className="text-emerald-400">
                    Avg Daily: {forecastSummary.avg_daily_forecast.toLocaleString()}
                  </span>
                </div>

                <div className="w-full h-40 flex items-end gap-2 px-2 pt-6">
                  {weeklyBars.map((bar) => {
                    const heightPct = Math.max(8, Math.round((bar.value / maxWeekly) * 100));
                    return (
                      <div key={bar.label} className="flex-1 flex flex-col items-center h-full justify-end group">
                        <div
                          style={{ height: `${heightPct}%` }}
                          className="w-full rounded-t-md bg-gradient-to-t from-primary/30 to-primary group-hover:to-secondary transition-all relative"
                        >
                          <span className="opacity-0 group-hover:opacity-100 absolute -top-7 left-1/2 -translate-x-1/2 text-[10px] font-mono px-1.5 py-0.5 rounded bg-surface border border-white/10 text-on-surface whitespace-nowrap z-10">
                            {bar.value.toLocaleString()}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono text-outline-variant mt-2">{bar.label}</span>
                      </div>
                    );
                  })}
                </div>

                <div className="flex justify-between items-center text-[11px] font-mono text-outline-variant border-t border-white/5 pt-2">
                  <span>
                    {forecast90[0]?.date} → {forecast90[forecast90.length - 1]?.date}
                  </span>
                  <span className="text-secondary">
                    Slope: {forecastSummary.model_metrics.slope_per_day}/day
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
                {monthlyForecast.map((m) => (
                  <div key={m.month} className="p-3 rounded-lg bg-surface/40 border border-white/5">
                    <div className="text-xs text-on-surface-variant font-label">{m.month}</div>
                    <div className="text-base font-bold text-on-surface font-display mt-0.5">
                      {Math.round(m.total).toLocaleString()}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="glass-card rounded-xl p-6 border border-white/5 flex flex-col justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-on-surface mb-1">
                  Model Diagnostics
                </h3>
                <p className="text-xs text-on-surface-variant mb-4">
                  Metrics computed directly from your dataset split.
                </p>

                <div className="space-y-3 font-mono text-xs">
                  <div className="p-3 rounded-lg bg-surface/50 border border-white/5">
                    <div className="text-outline-variant text-[10px]">Algorithm</div>
                    <div className="text-primary font-semibold mt-0.5">{forecastSummary.model_metrics.algorithm}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-surface/50 border border-white/5">
                    <div className="text-outline-variant text-[10px]">Target / Date Columns</div>
                    <div className="text-on-surface mt-0.5">
                      {forecastSummary.target_column} ({forecastSummary.date_column})
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-surface/50 border border-white/5">
                    <div className="text-outline-variant text-[10px]">Train / Test Periods</div>
                    <div className="text-on-surface mt-0.5">
                      {forecastSummary.model_metrics.train_rows} Train / {forecastSummary.model_metrics.test_rows} Test
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-surface/50 border border-white/5">
                    <div className="text-outline-variant text-[10px]">MAE / RMSE</div>
                    <div className="text-emerald-400 font-semibold mt-0.5">
                      MAE: {forecastSummary.model_metrics.mae} · RMSE: {forecastSummary.model_metrics.rmse}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="glass-card rounded-xl p-8 border border-white/10 text-center space-y-2">
            <span className="material-symbols-outlined text-3xl text-outline">event_busy</span>
            <h3 className="font-display text-lg font-bold text-on-surface">Time-Series Forecast Not Applicable</h3>
            <p className="text-sm text-on-surface-variant max-w-xl mx-auto">
              {data.forecast_reason || "This dataset did not contain a parseable date column and numeric target."}
            </p>
          </div>
        )
      ) : data.classification_available && churnAnalysis ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 font-mono text-xs">
            <div className="glass-card rounded-xl p-4 border border-white/5">
              <div className="text-outline-variant text-[10px]">Classifier Accuracy</div>
              <div className="text-xl font-bold text-emerald-400 mt-1">
                {churnAnalysis.model_metrics.accuracy !== null
                  ? `${(churnAnalysis.model_metrics.accuracy * 100).toFixed(1)}%`
                  : "In-sample fit"}
              </div>
            </div>
            <div className="glass-card rounded-xl p-4 border border-white/5">
              <div className="text-outline-variant text-[10px]">ROC-AUC / F1 Score</div>
              <div className="text-xl font-bold text-secondary mt-1">
                {churnAnalysis.model_metrics.roc_auc ?? "—"} / {churnAnalysis.model_metrics.f1_score ?? "—"}
              </div>
            </div>
            <div className="glass-card rounded-xl p-4 border border-white/5">
              <div className="text-outline-variant text-[10px]">Training Features</div>
              <div className="text-on-surface mt-1 truncate">
                {churnAnalysis.feature_columns.join(", ")}
              </div>
            </div>
          </div>

          <div className="glass-card rounded-xl border border-white/5 overflow-hidden">
            <div className="p-5 border-b border-white/5 bg-surface-container-high/20">
              <h3 className="font-display text-base font-bold text-on-surface">
                Top High-Risk Records ({churnAnalysis.target_column})
              </h3>
              <p className="text-xs text-on-surface-variant mt-0.5">
                Ranked by predicted probability from Logistic Regression ({churnAnalysis.model_metrics.algorithm}).
              </p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left font-body text-xs border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-on-surface-variant text-[11px] font-mono bg-surface/30">
                    <th className="py-3 px-4 font-semibold">Entity ({churnAnalysis.entity_column})</th>
                    <th className="py-3 px-4 font-semibold">Segment</th>
                    <th className="py-3 px-4 font-semibold">Key Feature Values</th>
                    <th className="py-3 px-4 font-semibold text-center">Predicted Risk</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 font-mono">
                  {churnList.map((acc) => {
                    const score = Math.round(acc.churn_probability * 100);
                    const status = score >= 75 ? "Critical" : score >= 55 ? "High" : "Moderate";
                    const metricsStr = acc.key_metrics
                      ? Object.entries(acc.key_metrics)
                          .map(([k, v]) => `${k}: ${v}`)
                          .join(" · ")
                      : "—";
                    return (
                      <tr key={acc.customer_id} className="hover:bg-white/5 transition-colors">
                        <td className="py-3 px-4 font-bold text-on-surface">{acc.customer_id}</td>
                        <td className="py-3 px-4 text-on-surface-variant font-sans">{acc.segment}</td>
                        <td className="py-3 px-4 text-on-surface-variant">{metricsStr}</td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              score >= 75
                                ? "bg-error/20 text-error border border-error/30"
                                : "bg-amber-500/20 text-amber-400 border border-amber-500/30"
                            }`}
                          >
                            {score}% {status}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="glass-card rounded-xl p-8 border border-white/10 text-center space-y-2">
          <span className="material-symbols-outlined text-3xl text-outline">rule_folder</span>
          <h3 className="font-display text-lg font-bold text-on-surface">Risk Classification Not Applicable</h3>
          <p className="text-sm text-on-surface-variant max-w-xl mx-auto">
            {data.classification_reason || "No binary target column (0/1) was detected in this dataset."}
          </p>
        </div>
      )}
    </div>
  );
}
