"use client";

import React, { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { getApiBaseUrl, getWsTelemetryUrl, PipelineResults } from "@/lib/api";

type UploadStatus = "idle" | "running" | "done" | "error";

interface PipelineStep {
  name: string;
  label: string;
  done: boolean;
  active: boolean;
}

const PIPELINE_STEPS = [
  { name: "ingest", label: "Data Ingestion" },
  { name: "clean", label: "Data Cleaning" },
  { name: "preprocessing", label: "Preprocessing" },
  { name: "eda", label: "EDA Analysis" },
  { name: "visualization", label: "Visualization Specs" },
  { name: "predictive", label: "Predictive ML" },
  { name: "insight", label: "Insight Generation" },
  { name: "recommendation", label: "Recommendations" },
  { name: "report", label: "Report Compilation" },
];

const DATA_SOURCES = [
  { icon: "description", label: "CSV File", ext: ".csv" },
  { icon: "data_object", label: "JSON File", ext: ".json" },
  { icon: "table_chart", label: "Parquet", ext: ".parquet" },
  { icon: "grid_on", label: "Excel", ext: ".xlsx" },
];

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export default function DataUploadPage() {
  const [status, setStatus] = useState<UploadStatus>("idle");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileSize, setFileSize] = useState<string | null>(null);
  const [steps, setSteps] = useState<PipelineStep[]>(
    PIPELINE_STEPS.map((s) => ({ ...s, done: false, active: false }))
  );
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [resultSummary, setResultSummary] = useState<string>("");
  const [isDragging, setIsDragging] = useState(false);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [activeDatasetOnServer, setActiveDatasetOnServer] = useState<string | null>(null);
  const [latestResult, setLatestResult] = useState<PipelineResults | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const checkHealth = async () => {
      try {
        const res = await fetch(`${getApiBaseUrl()}/api/health`, {
          signal: AbortSignal.timeout(4000),
        });
        if (!res.ok) throw new Error("Offline");
        const data = await res.json();
        setBackendOnline(true);
        setActiveDatasetOnServer(data.pipeline_status?.active_dataset || null);
      } catch {
        setBackendOnline(false);
      }
    };
    checkHealth();
  }, []);

  const formatSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1048576).toFixed(2)} MB`;
  };

  const handleFile = (file: File) => {
    setSelectedFile(file);
    setFileName(file.name);
    setFileSize(formatSize(file.size));
    setStatus("idle");
    setSteps(PIPELINE_STEPS.map((s) => ({ ...s, done: false, active: false })));
    setResultSummary("");
    setErrorMsg("");
  };

  const onFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    e.target.value = "";
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) handleFile(file);
  };

  const runPipeline = async () => {
    if (!selectedFile || !fileName) return;
    setStatus("running");
    setErrorMsg("");
    setResultSummary("");
    setSteps(PIPELINE_STEPS.map((s, idx) => ({ ...s, done: false, active: idx === 0 })));

    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(getWsTelemetryUrl());
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "agent_event" && Array.isArray(msg.completed_steps)) {
            const completedSet = new Set<string>(msg.completed_steps);
            setSteps(
              PIPELINE_STEPS.map((s) => {
                const isDone = completedSet.has(s.name);
                return {
                  ...s,
                  done: isDone,
                  active: !isDone && msg.agent === s.name,
                };
              })
            );
          }
        } catch {
          // ignore malformed telemetry
        }
      };
    } catch {
      // WebSocket telemetry is optional; HTTP response still updates final steps
    }

    try {
      const buffer = await selectedFile.arrayBuffer();
      const contentBase64 = arrayBufferToBase64(buffer);

      const response = await fetch(`${getApiBaseUrl()}/api/pipeline/upload`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: selectedFile.name,
          content_base64: contentBase64,
        }),
        signal: AbortSignal.timeout(180000),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.detail || `Pipeline failed with HTTP ${response.status}`);
      }

      const completed = new Set<string>(data.completed_steps || []);
      setSteps(
        PIPELINE_STEPS.map((s) => ({
          ...s,
          done: completed.has(s.name),
          active: false,
        }))
      );

      const rowCount = data.eda_stats?.row_count ?? "?";
      const colCount = data.eda_stats?.column_count ?? "?";
      const insightsCount = Array.isArray(data.insights) ? data.insights.length : 0;
      const recsCount = Array.isArray(data.recommendations) ? data.recommendations.length : 0;

      setActiveDatasetOnServer(selectedFile.name);
      setLatestResult(data);
      setBackendOnline(true);
      setStatus("done");
      setResultSummary(
        `Processed "${selectedFile.name}" (${rowCount} cleaned rows × ${colCount} columns) — ` +
        `${completed.size} pipeline steps completed, ${insightsCount} insights & ${recsCount} recommendations generated.`
      );
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "Cannot reach backend server. Start FastAPI on port 8000 and retry.";
      setStatus("error");
      setSteps((prev) => prev.map((s) => ({ ...s, active: false })));
      setErrorMsg(msg);
    } finally {
      ws?.close();
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-stack-lg">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-headline-lg text-on-surface">Data Upload &amp; Pipeline Runner</h2>
          <p className="font-body text-body-lg text-on-surface-variant mt-2">
            Upload your real dataset (CSV, JSON, Excel, or Parquet) to run the 12-agent analytics pipeline.
          </p>
        </div>
        <span
          className={`px-3 py-1.5 rounded-full text-xs font-mono border flex items-center gap-1.5 self-start ${
            backendOnline
              ? "text-emerald-400 border-emerald-500/30 bg-emerald-500/10"
              : backendOnline === false
              ? "text-error border-error/30 bg-error/10"
              : "text-outline border-white/10"
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              backendOnline ? "bg-emerald-400 animate-pulse" : backendOnline === false ? "bg-error" : "bg-outline"
            }`}
          ></span>
          {backendOnline === null ? "Checking backend..." : backendOnline ? "Backend Online" : "Backend Offline"}
        </span>
      </div>

      <div className="grid grid-cols-12 gap-6">
        {/* Left Column */}
        <div className="col-span-12 lg:col-span-8 space-y-6">
          {/* Drag & Drop Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={onDrop}
            onClick={() => fileRef.current?.click()}
            className={`glass-card rounded-xl p-8 border-dashed border-2 transition-colors duration-300 group cursor-pointer relative overflow-hidden flex flex-col items-center justify-center min-h-[260px] ${
              isDragging
                ? "border-primary bg-primary/5"
                : fileName
                ? "border-emerald-500/50 bg-emerald-500/5"
                : "border-primary/30 hover:border-primary/60"
            }`}
          >
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.json,.parquet,.xlsx,.xls"
              className="hidden"
              onChange={onFileChange}
            />
            <div className="flex gap-6 mb-6 relative z-10">
              {DATA_SOURCES.map((src) => (
                <div
                  key={src.ext}
                  className="w-14 h-14 rounded-2xl bg-surface-container flex items-center justify-center border border-white/10 shadow-lg group-hover:-translate-y-1 transition-transform duration-300"
                >
                  <span
                    className="material-symbols-outlined text-2xl text-secondary"
                    style={{ fontVariationSettings: "'FILL' 1" }}
                  >
                    {src.icon}
                  </span>
                </div>
              ))}
            </div>

            {fileName ? (
              <>
                <div className="flex items-center gap-2 mb-2">
                  <span className="material-symbols-outlined text-emerald-400">check_circle</span>
                  <span className="font-display text-headline-md text-on-surface">{fileName}</span>
                </div>
                <p className="text-on-surface-variant font-body text-body-md">
                  {fileSize} — Click to choose a different file or run the pipeline below
                </p>
              </>
            ) : (
              <>
                <h3 className="font-display text-headline-md text-on-surface mb-2 relative z-10">
                  Drag &amp; Drop Dataset Here
                </h3>
                <p className="font-body text-body-md text-on-surface-variant mb-6 relative z-10">
                  Supports CSV, JSON, Parquet, and Excel formats.
                </p>
                <button
                  type="button"
                  suppressHydrationWarning
                  className="relative z-10 px-6 py-2.5 rounded-lg bg-surface-container border border-primary/50 text-primary font-label text-label-md hover:bg-primary/10 transition-colors"
                >
                  Browse Files
                </button>
              </>
            )}
          </div>

          {/* Pipeline Runner */}
          {fileName && (
            <div className="glass-card rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <h3 className="font-display text-headline-md text-on-surface flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary">hub</span>
                  Multi-Agent Execution
                </h3>
                <button
                  suppressHydrationWarning
                  onClick={runPipeline}
                  disabled={status === "running"}
                  className="px-5 py-2.5 rounded-lg bg-primary text-on-primary font-label text-label-md hover:bg-primary/80 disabled:opacity-40 disabled:cursor-not-allowed transition-all flex items-center gap-2 shadow-[0_0_20px_rgba(124,58,237,0.3)]"
                >
                  {status === "running" ? (
                    <>
                      <span className="material-symbols-outlined text-sm animate-spin">progress_activity</span>
                      Running on {fileName}...
                    </>
                  ) : status === "done" ? (
                    <>
                      <span className="material-symbols-outlined text-sm">refresh</span>
                      Re-run Pipeline
                    </>
                  ) : (
                    <>
                      <span className="material-symbols-outlined text-sm">play_arrow</span>
                      Run Full Pipeline
                    </>
                  )}
                </button>
              </div>

              {(status === "running" || status === "done" || status === "error") && (
                <div className="space-y-2">
                  {steps.map((step) => (
                    <div
                      key={step.name}
                      className={`flex items-center gap-3 p-3 rounded-lg transition-all ${
                        step.active
                          ? "bg-primary/10 border border-primary/30"
                          : step.done
                          ? "bg-emerald-500/5 border border-emerald-500/20"
                          : "bg-surface/20 border border-white/5"
                      }`}
                    >
                      {step.done ? (
                        <span className="material-symbols-outlined text-emerald-400 text-sm">check_circle</span>
                      ) : step.active ? (
                        <span className="material-symbols-outlined text-primary text-sm animate-spin">
                          progress_activity
                        </span>
                      ) : (
                        <span className="material-symbols-outlined text-outline text-sm">radio_button_unchecked</span>
                      )}
                      <span
                        className={`font-label text-label-sm ${
                          step.done ? "text-emerald-400" : step.active ? "text-primary" : "text-on-surface-variant"
                        }`}
                      >
                        {step.label}
                      </span>
                      {step.active && (
                        <span className="ml-auto text-[10px] font-mono text-primary animate-pulse">Processing...</span>
                      )}
                      {step.done && <span className="ml-auto text-[10px] font-mono text-emerald-400">Complete</span>}
                    </div>
                  ))}
                </div>
              )}

              {resultSummary && (
                <div className="p-4 rounded-lg border bg-emerald-500/10 border-emerald-500/30 text-emerald-300 text-sm font-body space-y-4">
                  <div className="font-medium">{resultSummary}</div>

                  {latestResult?.eda_stats?.descriptive_stats && Object.keys(latestResult.eda_stats.descriptive_stats).length > 0 && (
                    <div className="bg-background/60 rounded-lg p-3 border border-white/10">
                      <div className="text-[11px] font-mono uppercase text-secondary mb-2">
                        Quick EDA Snapshot — {latestResult.dataset_name}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 font-mono text-xs">
                        {Object.entries(latestResult.eda_stats.descriptive_stats)
                          .slice(0, 6)
                          .map(([col, st]) => (
                            <div key={col} className="p-2 rounded bg-surface/60 border border-white/5">
                              <div className="text-on-surface font-semibold truncate">{col}</div>
                              <div className="text-[11px] text-on-surface-variant mt-0.5">
                                mean: {st.mean ?? "—"} · min: {st.min ?? "—"} · max: {st.max ?? "—"}
                              </div>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    <Link
                      href="/dashboard/eda"
                      className="px-3 py-1.5 rounded bg-primary text-on-primary text-xs font-label font-semibold transition-colors"
                    >
                      View Full EDA →
                    </Link>
                    <Link
                      href="/dashboard/reports"
                      className="px-3 py-1.5 rounded bg-secondary/20 hover:bg-secondary/30 text-secondary border border-secondary/30 text-xs font-label font-semibold transition-colors"
                    >
                      View Compiled Report →
                    </Link>
                    <a
                      href={`${getApiBaseUrl()}/api/data/report?v=${encodeURIComponent(latestResult?.processed_at || Date.now().toString())}`}
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-xs font-label font-semibold transition-colors"
                    >
                      Open HTML Report ↗
                    </a>
                    {[
                      { label: "Dashboard", href: "/dashboard" },
                      { label: "Charts", href: "/dashboard/charts" },
                      { label: "SQL Studio", href: "/dashboard/sql" },
                      { label: "Predictions", href: "/dashboard/predictions" },
                      { label: "Insights", href: "/dashboard/insights" },
                    ].map((link) => (
                      <Link
                        key={link.href}
                        href={link.href}
                        className="px-3 py-1.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-xs font-label font-semibold transition-colors"
                      >
                        {link.label} →
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="p-4 rounded-lg border bg-error/10 border-error/30 text-error text-sm font-mono">
                  {errorMsg}
                </div>
              )}
            </div>
          )}

          {!fileName && (
            <div className="glass-card rounded-xl p-6">
              <div className="flex items-center justify-between mb-6 pb-4 border-b border-white/10">
                <h3 className="font-display text-headline-md text-on-surface flex items-center gap-2">
                  <span className="material-symbols-outlined text-primary">sync</span> Active Dataset Status
                </h3>
              </div>
              <div className="flex flex-col items-center justify-center py-8 text-center gap-3">
                <span className="material-symbols-outlined text-4xl text-outline">cloud_upload</span>
                <p className="text-on-surface-variant font-body text-body-md">
                  {activeDatasetOnServer
                    ? `Currently loaded on server: ${activeDatasetOnServer}. Upload a new file above to replace it.`
                    : "No dataset uploaded yet. Select a file above to run live analysis."}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Right Column */}
        <div className="col-span-12 lg:col-span-4 space-y-6">
          <div className="glass-card rounded-xl p-6">
            <h3 className="font-display text-headline-md text-on-surface mb-4">Pipeline Config</h3>
            <div className="space-y-3 font-mono text-xs">
              {[
                { label: "Agents", value: "12 LangGraph Nodes" },
                { label: "Orchestrator", value: "Hub-Spoke" },
                { label: "SQL Engine", value: "SQLite / Supabase" },
                { label: "ML Engine", value: "scikit-learn OLS + Logistic" },
                { label: "Active Dataset", value: activeDatasetOnServer || "None uploaded" },
              ].map((row) => (
                <div key={row.label} className="flex justify-between py-1 border-b border-white/5 last:border-0 gap-2">
                  <span className="text-outline-variant">{row.label}</span>
                  <span className="text-primary text-right truncate max-w-[170px]">{row.value}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="glass-card rounded-xl p-6">
            <h3 className="font-display text-headline-md text-on-surface mb-3">What Happens on Upload</h3>
            <ul className="space-y-2 text-xs text-on-surface-variant font-body leading-relaxed">
              <li>1. Previous outputs are cleared so zero stale data remains.</li>
              <li>2. Your file is saved to <code className="text-primary">data/raw/</code> and ingested into Pandas.</li>
              <li>3. Cleaning removes duplicates, imputes nulls, and caps IQR outliers.</li>
              <li>4. EDA, Visualization specs, ML forecasts/churn, Insights, Recommendations, and HTML Report are generated from your real rows.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
