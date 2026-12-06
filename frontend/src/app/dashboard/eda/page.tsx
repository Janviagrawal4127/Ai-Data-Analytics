"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { fetchLatestResults, getApiBaseUrl, PipelineResults } from "@/lib/api";
import EmptyDatasetState from "@/components/ui/EmptyDatasetState";

export default function EDAPage() {
  const [results, setResults] = useState<PipelineResults | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filterText, setFilterText] = useState("");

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
        Loading exploratory data analysis...
      </div>
    );
  }

  if (!results?.has_data) {
    return (
      <EmptyDatasetState
        title="No EDA Profile Available"
        description="Upload a dataset first so the EDA and Cleaning agents can profile features, missingness, and Pearson correlations."
        error={error}
      />
    );
  }

  const eda = results.eda_stats || {};
  const raw = eda.raw_profile;
  const audit = eda.cleaning_audit;
  const profiles = (eda.column_profiles || []).filter((p) =>
    p.name.toLowerCase().includes(filterText.toLowerCase())
  );
  const corrMatrix = eda.correlation_matrix || {};
  const corrCols = Object.keys(corrMatrix).slice(0, 8);
  const memMb = ((eda.memory_bytes || raw?.memory_bytes || 0) / (1024 * 1024)).toFixed(2);
  const imputedEntries = Object.entries(audit?.imputed_missing || {});
  const cappedEntries = Object.entries(audit?.capped_outliers || {});

  const corrCellStyle = (val: number) => {
    const abs = Math.abs(val);
    if (val === 1) return "bg-surface border border-white/5 text-white/40";
    if (val > 0) {
      if (abs >= 0.7) return "bg-secondary/70 border border-secondary/40 text-black font-bold";
      if (abs >= 0.35) return "bg-secondary/35 border border-secondary/20 text-white";
      return "bg-secondary/15 border border-secondary/10 text-white/80";
    }
    if (abs >= 0.6) return "bg-error/50 border border-error/40 text-white font-bold";
    if (abs >= 0.3) return "bg-error/25 border border-error/20 text-white";
    return "bg-error/10 border border-error/10 text-white/70";
  };

  return (
    <div className="max-w-7xl mx-auto space-y-stack-lg pb-10">
      {/* Header Section */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-4">
        <div>
          <div className="flex items-center gap-2 text-primary mb-1">
            <span className="material-symbols-outlined text-sm">folder_open</span>
            <span className="font-label text-label-sm uppercase tracking-wider">
              Dataset / {results.dataset_name}
            </span>
          </div>
          <h2 className="font-display text-display-lg text-white">Exploratory Data Analysis</h2>
          <p className="font-body text-body-lg text-on-surface-variant mt-2 max-w-2xl">
            Live profiling, cleaning audit, and Pearson correlation matrix computed from your uploaded dataset.
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link
            href="/dashboard/upload"
            className="px-4 py-2 rounded border border-primary/50 text-primary font-label text-label-md hover:bg-primary/10 transition-colors flex items-center gap-2"
          >
            <span className="material-symbols-outlined text-[18px]">upload_file</span>
            Upload New Dataset
          </Link>
          <a
            href={`${getApiBaseUrl()}/api/data/report?v=${encodeURIComponent(results.processed_at || "")}`}
            target="_blank"
            rel="noreferrer"
            className="px-4 py-2 rounded border border-secondary text-secondary font-label text-label-md hover:bg-secondary/10 transition-colors flex items-center gap-2"
          >
            <span className="material-symbols-outlined text-[18px]">download</span>
            Open HTML Report
          </a>
          <Link
            href="/dashboard/charts"
            className="px-4 py-2 rounded bg-gradient-to-r from-primary-container to-inverse-primary text-white font-label text-label-md font-semibold hover:shadow-[0_0_15px_rgba(124,58,237,0.3)] transition-all"
          >
            Explore Charts
          </Link>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-gutter">
        <div className="glass-card rounded-xl p-6">
          <div className="flex justify-between items-start mb-4">
            <span className="font-label text-label-md text-on-surface-variant">Total Records</span>
            <span className="material-symbols-outlined text-primary">dataset</span>
          </div>
          <div className="font-display text-[34px] leading-[42px] font-bold text-white">
            {(eda.row_count ?? 0).toLocaleString()}
          </div>
          <div className="mt-2 font-label text-label-sm text-tertiary">
            Raw upload: {(raw?.row_count ?? eda.row_count ?? 0).toLocaleString()} rows
          </div>
        </div>

        <div className="glass-card rounded-xl p-6">
          <div className="flex justify-between items-start mb-4">
            <span className="font-label text-label-md text-on-surface-variant">Total Features</span>
            <span className="material-symbols-outlined text-secondary">view_column</span>
          </div>
          <div className="font-display text-[34px] leading-[42px] font-bold text-white">{eda.column_count ?? 0}</div>
          <div className="mt-2 flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-secondary/10 text-secondary font-label text-[10px] uppercase border border-secondary/20">
              {(eda.numerical_columns || []).length} Num
            </span>
            <span className="px-2 py-0.5 rounded bg-primary/10 text-primary font-label text-[10px] uppercase border border-primary/20">
              {(eda.categorical_columns || []).length} Cat
            </span>
          </div>
        </div>

        <div className="glass-card rounded-xl p-6">
          <div className="flex justify-between items-start mb-4">
            <span className="font-label text-label-md text-on-surface-variant">Raw Missing Cells</span>
            <span className="material-symbols-outlined text-error">warning</span>
          </div>
          <div className="font-display text-[34px] leading-[42px] font-bold text-white">
            {raw?.missing_pct ?? 0}%
          </div>
          <div className="mt-2 font-label text-label-sm text-on-surface-variant">
            {raw?.total_missing_cells ?? 0} missing cells imputed
          </div>
        </div>

        <div className="glass-card rounded-xl p-6">
          <div className="flex justify-between items-start mb-4">
            <span className="font-label text-label-md text-on-surface-variant">Memory Usage</span>
            <span className="material-symbols-outlined text-outline">memory</span>
          </div>
          <div className="font-display text-[34px] leading-[42px] font-bold text-white">{memMb} MB</div>
          <div className="mt-2 font-label text-label-sm text-on-surface-variant">In-memory DataFrame footprint</div>
        </div>
      </div>

      {/* Feature Profiling & Quality Audit */}
      <div className="grid grid-cols-12 gap-gutter">
        <div className="col-span-12 lg:col-span-8 glass-card rounded-xl flex flex-col h-[540px]">
          <div className="p-6 border-b border-white/10 flex justify-between items-center bg-surface-container-lowest/50 rounded-t-xl">
            <div className="flex items-center gap-3">
              <span className="material-symbols-outlined text-primary">table_chart</span>
              <h3 className="font-display text-headline-md text-white">Feature Profiling</h3>
            </div>
            <input
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              className="bg-black/30 border border-white/10 rounded px-3 py-1.5 text-sm text-white focus:outline-none focus:border-primary/50 w-48 font-label"
              placeholder="Filter features..."
              type="text"
            />
          </div>
          <div className="flex-1 overflow-auto custom-scrollbar">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-surface/90 backdrop-blur z-10">
                <tr>
                  <th className="py-3 px-6 font-label text-label-sm text-on-surface-variant uppercase border-b border-white/10">Feature Name</th>
                  <th className="py-3 px-6 font-label text-label-sm text-on-surface-variant uppercase border-b border-white/10">Kind</th>
                  <th className="py-3 px-6 font-label text-label-sm text-on-surface-variant uppercase border-b border-white/10">Raw Missing</th>
                  <th className="py-3 px-6 font-label text-label-sm text-on-surface-variant uppercase border-b border-white/10">Unique</th>
                  <th className="py-3 px-6 font-label text-label-sm text-on-surface-variant uppercase border-b border-white/10">Distribution</th>
                </tr>
              </thead>
              <tbody className="font-body text-[14px]">
                {profiles.map((col) => (
                  <tr key={col.name} className="border-b border-white/5 hover:bg-surface-variant/30 transition-colors">
                    <td className="py-3 px-6 text-white font-medium font-mono text-xs">{col.name}</td>
                    <td className="py-3 px-6">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded font-label text-[10px] uppercase border ${
                          col.kind === "numeric"
                            ? "bg-secondary/10 text-secondary border-secondary/20"
                            : col.kind === "id"
                            ? "bg-surface-container-highest text-on-surface-variant border-white/10"
                            : "bg-primary/10 text-primary border-primary/20"
                        }`}
                      >
                        {col.kind}
                      </span>
                    </td>
                    <td className={`py-3 px-6 font-mono text-xs ${col.missing_pct > 0 ? "text-error font-bold" : "text-tertiary"}`}>
                      {col.missing_pct}% ({col.missing_count})
                    </td>
                    <td className="py-3 px-6 text-white font-mono text-xs">
                      {col.unique_count.toLocaleString()} ({col.unique_pct}%)
                    </td>
                    <td className="py-3 px-6">
                      <div className="w-28 h-6 flex items-end gap-[2px]">
                        {(col.distribution || []).slice(0, 8).map((bar, idx) => (
                          <div
                            key={idx}
                            title={`${bar.label}: ${bar.count}`}
                            className={`flex-1 rounded-t ${col.kind === "numeric" ? "bg-secondary/70" : "bg-primary/70"}`}
                            style={{ height: `${Math.max(12, bar.pct)}%` }}
                          ></div>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Data Cleaning Audit */}
        <div className="col-span-12 lg:col-span-4 glass-card rounded-xl p-6 flex flex-col h-[540px]">
          <div className="flex items-center justify-between mb-4 border-b border-white/10 pb-4">
            <h3 className="font-display text-headline-md text-white">Cleaning Audit Log</h3>
            <span className="px-2 py-1 rounded bg-emerald-500/10 text-emerald-400 font-label text-[10px] border border-emerald-500/20 uppercase">
              Applied
            </span>
          </div>
          <div className="flex-1 overflow-y-auto space-y-3 custom-scrollbar text-xs">
            <div className="p-3.5 rounded-lg bg-surface-container-highest/50 border border-white/5">
              <div className="font-semibold text-white">Duplicate Records</div>
              <p className="text-on-surface-variant mt-1">
                {audit?.removed_duplicates
                  ? `Removed ${audit.removed_duplicates} duplicate row(s).`
                  : "0 duplicate rows found."}
              </p>
            </div>

            <div className="p-3.5 rounded-lg bg-surface-container-highest/50 border border-white/5">
              <div className="font-semibold text-white">Missing Value Imputation</div>
              {imputedEntries.length > 0 ? (
                <ul className="mt-1 space-y-1 text-on-surface-variant font-mono">
                  {imputedEntries.map(([col, cnt]) => (
                    <li key={col}>
                      {col}: {cnt} imputed
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-on-surface-variant mt-1">No missing values detected.</p>
              )}
            </div>

            <div className="p-3.5 rounded-lg bg-surface-container-highest/50 border border-white/5">
              <div className="font-semibold text-white">IQR Outlier Capping</div>
              {cappedEntries.length > 0 ? (
                <ul className="mt-1 space-y-1 text-on-surface-variant font-mono">
                  {cappedEntries.map(([col, cnt]) => (
                    <li key={col}>
                      {col}: {cnt} outlier(s) capped
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-on-surface-variant mt-1">No numeric outliers exceeded 1.5×IQR bounds.</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Descriptive Statistics & Categorical Summaries */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter">
        <div className="lg:col-span-8 glass-card rounded-xl p-6">
          <div className="flex items-center gap-3 mb-4 border-b border-white/10 pb-3">
            <span className="material-symbols-outlined text-primary">calculate</span>
            <h3 className="font-display text-headline-md text-white">Descriptive Statistics (Numerical Columns)</h3>
          </div>
          {Object.keys(eda.descriptive_stats || {}).length > 0 ? (
            <div className="overflow-x-auto custom-scrollbar">
              <table className="w-full text-left font-mono text-xs border-collapse">
                <thead>
                  <tr className="border-b border-white/10 text-on-surface-variant text-[11px]">
                    <th className="py-2 pr-4">Column</th>
                    <th className="py-2 pr-4 text-right">Count</th>
                    <th className="py-2 pr-4 text-right">Mean</th>
                    <th className="py-2 pr-4 text-right">Std</th>
                    <th className="py-2 pr-4 text-right">Min</th>
                    <th className="py-2 pr-4 text-right">Median</th>
                    <th className="py-2 text-right">Max</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {Object.entries(eda.descriptive_stats || {}).map(([col, st]) => (
                    <tr key={col} className="hover:bg-white/5">
                      <td className="py-2.5 pr-4 text-on-surface font-semibold">{col}</td>
                      <td className="py-2.5 pr-4 text-right text-on-surface-variant">{st.count ?? "—"}</td>
                      <td className="py-2.5 pr-4 text-right text-secondary">{st.mean ?? "—"}</td>
                      <td className="py-2.5 pr-4 text-right text-on-surface-variant">{st.std ?? "—"}</td>
                      <td className="py-2.5 pr-4 text-right text-on-surface-variant">{st.min ?? "—"}</td>
                      <td className="py-2.5 pr-4 text-right text-primary">{st["50%"] ?? "—"}</td>
                      <td className="py-2.5 text-right text-emerald-400">{st.max ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-sm text-on-surface-variant">No numerical columns found in this dataset.</p>
          )}
        </div>

        <div className="lg:col-span-4 glass-card rounded-xl p-6">
          <div className="flex items-center gap-3 mb-4 border-b border-white/10 pb-3">
            <span className="material-symbols-outlined text-tertiary">category</span>
            <h3 className="font-display text-headline-md text-white">Categorical Top Values</h3>
          </div>
          {Object.keys(eda.categorical_summaries || {}).length > 0 ? (
            <div className="space-y-3 max-h-72 overflow-y-auto custom-scrollbar pr-1">
              {Object.entries(eda.categorical_summaries || {}).map(([col, counts]) => (
                <div key={col} className="p-3 rounded-lg bg-surface/40 border border-white/5 text-xs">
                  <div className="font-mono font-semibold text-primary mb-1.5">{col}</div>
                  <div className="space-y-1 font-mono text-[11px]">
                    {Object.entries(counts).map(([val, cnt]) => (
                      <div key={val} className="flex justify-between text-on-surface-variant">
                        <span className="truncate pr-2">{val}</span>
                        <span className="text-on-surface font-semibold">{cnt}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-on-surface-variant">No categorical columns found in this dataset.</p>
          )}
        </div>
      </div>

      {/* Correlation Matrix */}
      <div className="glass-card rounded-xl p-6">
        <div className="flex justify-between items-center mb-6 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <span className="material-symbols-outlined text-secondary">grid_view</span>
            <h3 className="font-display text-headline-md text-white">Correlation Matrix (Pearson)</h3>
          </div>
          <div className="flex items-center gap-2 text-xs font-label text-on-surface-variant">
            <span>-1.0</span>
            <div className="w-24 h-2 rounded bg-gradient-to-r from-error via-surface to-secondary"></div>
            <span>+1.0</span>
          </div>
        </div>

        {corrCols.length >= 2 ? (
          <div className="overflow-x-auto custom-scrollbar">
            <table className="w-full border-collapse text-xs font-mono">
              <thead>
                <tr>
                  <th className="p-2 text-left text-on-surface-variant"></th>
                  {corrCols.map((col) => (
                    <th key={col} className="p-2 text-center text-on-surface-variant font-normal truncate max-w-[110px]">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {corrCols.map((rowCol) => (
                  <tr key={rowCol}>
                    <td className="p-2 text-right pr-3 text-on-surface-variant font-medium whitespace-nowrap">
                      {rowCol}
                    </td>
                    {corrCols.map((colCol) => {
                      const val = Number(corrMatrix[rowCol]?.[colCol] ?? 0);
                      return (
                        <td key={colCol} className="p-1">
                          <div className={`h-10 rounded flex items-center justify-center ${corrCellStyle(val)}`}>
                            {val.toFixed(2)}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-on-surface-variant">
            At least 2 numerical columns are required to compute a Pearson correlation matrix.
          </p>
        )}
      </div>
    </div>
  );
}
