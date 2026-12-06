"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { fetchLatestResults, getApiBaseUrl, PipelineResults } from "@/lib/api";
import EmptyDatasetState from "@/components/ui/EmptyDatasetState";

const REPORT_SECTIONS = [
  { id: "exec_summary", label: "Dataset Summary & Metrics", checked: true },
  { id: "data_quality", label: "Data Quality & Imputation Log", checked: true },
  { id: "predictions", label: "ML Forecast & Risk Summary", checked: true },
  { id: "insights", label: "Strategic Opportunities & Risks", checked: true },
  { id: "recommendations", label: "Prioritized Operational Actions", checked: true },
];

export default function ReportsPage() {
  const [results, setResults] = useState<PipelineResults | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sections, setSections] = useState(REPORT_SECTIONS);
  const [format, setFormat] = useState<"html" | "markdown">("html");
  const [previewMode, setPreviewMode] = useState<"structured" | "html">("structured");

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
        Loading compiled executive report...
      </div>
    );
  }

  if (!results?.has_data) {
    return (
      <EmptyDatasetState
        title="No Executive Report Generated Yet"
        description="Upload a dataset first so the Report Generator agent can compile a live HTML and Markdown summary."
        error={error}
      />
    );
  }

  const eda = results.eda_stats || {};
  const audit = eda.cleaning_audit;
  const preds = results.predictions;
  const insights = results.insights || [];
  const recommendations = results.recommendations || [];
  const isSectionVisible = (id: string) => sections.find((s) => s.id === id)?.checked ?? true;

  const toggleSection = (id: string) => {
    setSections((prev) =>
      prev.map((s) => (s.id === id ? { ...s, checked: !s.checked } : s))
    );
  };

  const imputedTotal = audit
    ? Object.values(audit.imputed_missing || {}).reduce((a, b) => a + b, 0)
    : 0;
  const cappedTotal = audit
    ? Object.values(audit.capped_outliers || {}).reduce((a, b) => a + b, 0)
    : 0;

  const handleDownload = async () => {
    if (format === "html") {
      const res = await fetch(`${getApiBaseUrl()}/api/data/report?v=${encodeURIComponent(results.processed_at || Date.now().toString())}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const htmlText = await res.text();
      const blob = new Blob([htmlText], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${results.dataset_name || "analytixai"}_report.html`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    const mdLines = [
      `# AnalytixAI Executive Report — ${results.dataset_name}`,
      `Processed at: ${results.processed_at || ""}`,
      "",
      `## Dataset Summary`,
      `- Cleaned Rows: ${eda.row_count ?? 0}`,
      `- Features: ${eda.column_count ?? 0}`,
      `- Duplicates Removed: ${audit?.removed_duplicates ?? 0}`,
      `- Missing Values Imputed: ${imputedTotal}`,
      `- Outliers Capped: ${cappedTotal}`,
      "",
      `## Strategic Insights`,
      ...insights.map((i) => `- **[${i.type.toUpperCase()}] ${i.title}**: ${i.description}`),
      "",
      `## Recommendations`,
      ...recommendations.map((r) => `- **${r.action_item}** (ROI: ${r.roi}, Timeframe: ${r.timeframe}): ${r.description}`),
    ];
    const blob = new Blob([mdLines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${results.dataset_name || "analytixai"}_report.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex w-full h-[calc(100vh-6rem)] -m-6 overflow-hidden">
      {/* Left Configuration Panel */}
      <aside className="w-80 border-r border-white/5 bg-surface-container-low/50 backdrop-blur-xl flex flex-col h-full custom-scrollbar overflow-y-auto p-5">
        <div className="flex items-center gap-2 mb-4">
          <span className="material-symbols-outlined text-primary text-xl">description</span>
          <h2 className="font-display text-base font-bold text-on-surface">Report Builder</h2>
        </div>

        <div className="space-y-1.5 mb-5">
          <label className="font-label text-xs uppercase tracking-wider text-on-surface-variant font-semibold">
            Source Dataset
          </label>
          <div className="p-3 rounded-lg bg-surface-container/60 border border-white/5 flex items-center justify-between text-xs font-mono text-on-surface">
            <span className="truncate pr-2">{results.dataset_name}</span>
            <span className="text-[10px] text-emerald-400 font-sans shrink-0">Live</span>
          </div>
        </div>

        <div className="space-y-2 mb-6">
          <label className="font-label text-xs uppercase tracking-wider text-on-surface-variant font-semibold">
            Report Sections
          </label>
          <div className="space-y-2">
            {sections.map((sec) => (
              <label
                key={sec.id}
                className="flex items-center gap-2.5 p-2 rounded-lg bg-surface/30 hover:bg-surface-container/40 border border-white/5 cursor-pointer text-xs"
              >
                <input
                  type="checkbox"
                  checked={sec.checked}
                  onChange={() => toggleSection(sec.id)}
                  className="rounded border-white/20 text-primary bg-transparent w-4 h-4 cursor-pointer"
                />
                <span className="text-on-surface font-body">{sec.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="space-y-2 mb-6">
          <label className="font-label text-xs uppercase tracking-wider text-on-surface-variant font-semibold">
            Export Format
          </label>
          <div className="grid grid-cols-2 gap-2">
            {[
              { id: "html", label: "HTML", icon: "code" },
              { id: "markdown", label: "Markdown", icon: "terminal" },
            ].map((f) => (
              <button
                key={f.id}
                onClick={() => setFormat(f.id as "html" | "markdown")}
                className={`flex flex-col items-center justify-center p-2.5 rounded-lg border text-xs transition-all ${
                  format === f.id
                    ? "bg-primary/20 border-primary text-primary font-semibold"
                    : "bg-surface/30 border-white/5 text-on-surface-variant hover:text-on-surface"
                }`}
              >
                <span className="material-symbols-outlined text-lg mb-1">{f.icon}</span>
                <span>{f.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="mt-auto pt-4 border-t border-white/5">
          <button
            onClick={handleDownload}
            className="w-full py-2.5 rounded-lg bg-primary hover:brightness-110 text-on-primary font-label text-xs font-semibold flex items-center justify-center gap-2"
          >
            <span className="material-symbols-outlined text-sm">download</span>
            Download {format.toUpperCase()} Report
          </button>
        </div>
      </aside>

      {/* Right Document Preview */}
      <section className="flex-1 flex flex-col h-full bg-background overflow-hidden">
        <div className="px-6 py-3 border-b border-white/5 bg-surface-container-high/30 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-outline font-semibold">Live Report Preview</span>
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white/5 text-on-surface-variant border border-white/5">
              {results.dataset_name}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex p-0.5 rounded-lg bg-surface/60 border border-white/10 text-xs">
              <button
                onClick={() => setPreviewMode("structured")}
                className={`px-2.5 py-1 rounded ${previewMode === "structured" ? "bg-primary text-on-primary font-semibold" : "text-on-surface-variant"}`}
              >
                Summary
              </button>
              <button
                onClick={() => setPreviewMode("html")}
                className={`px-2.5 py-1 rounded ${previewMode === "html" ? "bg-primary text-on-primary font-semibold" : "text-on-surface-variant"}`}
              >
                Rendered HTML
              </button>
            </div>
            <Link
              href="/dashboard/upload"
              className="px-3 py-1.5 rounded-lg bg-primary/15 hover:bg-primary/25 text-primary text-xs font-label font-medium border border-primary/30 flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-sm">upload_file</span>
              New Dataset
            </Link>
            <a
              href={`${getApiBaseUrl()}/api/data/report?v=${encodeURIComponent(results.processed_at || "")}`}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-on-surface text-xs font-label font-medium border border-white/10 flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-sm">open_in_new</span>
              Open Full HTML
            </a>
          </div>
        </div>

        {previewMode === "html" ? (
          <div className="flex-1 p-4">
            <iframe
              key={results.processed_at || results.dataset_name}
              title="Compiled HTML Executive Report"
              src={`${getApiBaseUrl()}/api/data/report?v=${encodeURIComponent(results.processed_at || Date.now().toString())}`}
              className="w-full h-full rounded-xl border border-white/10 bg-[#0f172a]"
            />
          </div>
        ) : (
        <div className="flex-1 overflow-y-auto custom-scrollbar p-8 flex justify-center">
          <div className="w-full max-w-4xl bg-surface-container/40 border border-white/10 rounded-xl p-8 shadow-2xl space-y-8">
            <div className="border-b border-white/10 pb-6 flex items-center justify-between">
              <div>
                <span className="text-xs font-mono uppercase tracking-wider text-primary font-bold">
                  AnalytixAI Autonomous Intelligence Swarm
                </span>
                <h1 className="font-display text-2xl md:text-3xl font-bold text-on-surface mt-1">
                  Executive Analytics Report
                </h1>
                <p className="text-xs text-on-surface-variant mt-1 font-mono">
                  Dataset: {results.dataset_name} ({eda.row_count ?? 0} cleaned records) · Processed{" "}
                  {results.processed_at ? new Date(results.processed_at).toLocaleString() : ""}
                </p>
              </div>
              <div className="w-12 h-12 rounded-xl bg-primary/20 border border-primary/40 flex items-center justify-center text-primary">
                <span className="material-symbols-outlined text-2xl">analytics</span>
              </div>
            </div>

            {isSectionVisible("exec_summary") && (
              <div>
                <h2 className="font-display text-base font-bold text-primary mb-3">
                  1. Dataset Summary &amp; Dimensions
                </h2>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs">
                  <div className="p-3 rounded-lg bg-surface/60 border border-white/5">
                    <div className="text-outline-variant text-[10px]">Cleaned Rows</div>
                    <div className="text-emerald-400 font-bold text-base mt-0.5">{eda.row_count ?? 0}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-surface/60 border border-white/5">
                    <div className="text-outline-variant text-[10px]">Features</div>
                    <div className="text-on-surface font-bold text-base mt-0.5">{eda.column_count ?? 0}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-surface/60 border border-white/5">
                    <div className="text-outline-variant text-[10px]">Insights</div>
                    <div className="text-tertiary font-bold text-base mt-0.5">{insights.length}</div>
                  </div>
                  <div className="p-3 rounded-lg bg-surface/60 border border-white/5">
                    <div className="text-outline-variant text-[10px]">Recommendations</div>
                    <div className="text-primary font-bold text-base mt-0.5">{recommendations.length}</div>
                  </div>
                </div>
              </div>
            )}

            {isSectionVisible("data_quality") && (
              <div>
                <h2 className="font-display text-base font-bold text-primary mb-3">
                  2. Data Quality &amp; Imputation Audit
                </h2>
                <div className="p-4 rounded-lg bg-surface/40 border border-white/5 text-xs space-y-1.5 font-mono">
                  <div className="text-emerald-400">
                    ✓ Deduplication: {audit?.removed_duplicates ?? 0} duplicate rows removed.
                  </div>
                  <div className="text-on-surface">
                    ✓ Null Imputation: {imputedTotal} missing cells imputed across {Object.keys(audit?.imputed_missing || {}).length} column(s).
                  </div>
                  <div className="text-secondary">
                    ✓ Outlier Capping: {cappedTotal} outlier values capped to 1.5×IQR boundaries.
                  </div>
                </div>
              </div>
            )}

            {isSectionVisible("predictions") && (
              <div>
                <h2 className="font-display text-base font-bold text-primary mb-3">
                  3. Predictive ML Summary
                </h2>
                <div className="p-4 rounded-lg bg-surface/40 border border-white/5 text-xs space-y-2 font-mono">
                  <div>
                    <strong>90-Day Forecast:</strong>{" "}
                    {preds?.forecast_available && preds.forecast_summary
                      ? `${preds.forecast_summary.target_column}: ${preds.forecast_summary.total_90d.toLocaleString()} (${preds.forecast_summary.growth_pct >= 0 ? "+" : ""}${preds.forecast_summary.growth_pct}%), R² = ${preds.forecast_summary.model_metrics.r2}`
                      : preds?.forecast_reason || "Not applicable"}
                  </div>
                  <div>
                    <strong>Risk Classification:</strong>{" "}
                    {preds?.classification_available && preds.churn_risk_analysis
                      ? `${preds.churn_risk_analysis.target_column}: ${preds.churn_risk_analysis.positive_rate_pct}% rate, ${preds.churn_risk_analysis.critical_risk_count} critical records`
                      : preds?.classification_reason || "Not applicable"}
                  </div>
                </div>
              </div>
            )}

            {isSectionVisible("insights") && (
              <div>
                <h2 className="font-display text-base font-bold text-primary mb-3">
                  4. Key Strategic Opportunities &amp; Risks
                </h2>
                <div className="space-y-3 text-xs">
                  {insights.map((ins, i) => (
                    <div
                      key={i}
                      className={`p-3 rounded-lg border ${
                        ins.type === "opportunity"
                          ? "bg-emerald-500/10 border-emerald-500/20"
                          : "bg-error/10 border-error/20"
                      }`}
                    >
                      <div className={`font-bold ${ins.type === "opportunity" ? "text-emerald-400" : "text-error"}`}>
                        [{ins.type.toUpperCase()}] {ins.title}
                      </div>
                      <p className="text-on-surface-variant mt-1">{ins.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {isSectionVisible("recommendations") && (
              <div>
                <h2 className="font-display text-base font-bold text-primary mb-3">
                  5. Prioritized Operational Recommendations
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left font-mono text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-white/10 text-outline-variant text-[11px]">
                        <th className="pb-2">Action Item</th>
                        <th className="pb-2">ROI</th>
                        <th className="pb-2">Timeframe</th>
                        <th className="pb-2">Effort</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {recommendations.map((rec, i) => (
                        <tr key={i}>
                          <td className="py-2 text-on-surface">{rec.action_item}</td>
                          <td className="py-2 text-emerald-400">{rec.roi}</td>
                          <td className="py-2 text-on-surface-variant">{rec.timeframe}</td>
                          <td className="py-2 text-secondary">{rec.effort}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
        )}
      </section>
    </div>
  );
}
