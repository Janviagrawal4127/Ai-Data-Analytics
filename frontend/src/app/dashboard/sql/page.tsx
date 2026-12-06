"use client";

import React, { useEffect, useState } from "react";
import { fetchDatasetSchema, getApiBaseUrl, SchemaResponse } from "@/lib/api";
import EmptyDatasetState from "@/components/ui/EmptyDatasetState";

export default function SQLPlaygroundPage() {
  const [schema, setSchema] = useState<SchemaResponse | null>(null);
  const [loadingSchema, setLoadingSchema] = useState(true);
  const [schemaError, setSchemaError] = useState<string | null>(null);

  const [nlQuery, setNlQuery] = useState("");
  const [sqlCode, setSqlCode] = useState("SELECT * FROM data_table LIMIT 25;");
  const [isTranslating, setIsTranslating] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [showReActLog, setShowReActLog] = useState(true);

  const [columns, setColumns] = useState<string[]>([]);
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [rowCount, setRowCount] = useState<number>(0);
  const [execTimeMs, setExecTimeMs] = useState<number | null>(null);
  const [provider, setProvider] = useState<string>("sqlite");
  const [healed, setHealed] = useState<boolean>(false);
  const [translationMethod, setTranslationMethod] = useState<string | null>(null);
  const [translateError, setTranslateError] = useState<string | null>(null);
  const [queryError, setQueryError] = useState<string | null>(null);
  const [copiedSql, setCopiedSql] = useState<boolean>(false);

  const executeSql = async (queryToRun: string) => {
    if (!queryToRun.trim()) return;
    setIsRunning(true);
    setQueryError(null);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/query/sql`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: queryToRun }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || "SQL execution failed");
      }
      setSqlCode(data.sql_query || queryToRun);
      setColumns(data.columns || []);
      setRows(data.rows || []);
      setRowCount(data.row_count ?? (data.rows || []).length);
      setExecTimeMs(data.execution_time_ms ?? null);
      setProvider(data.provider || "sqlite");
      setHealed(Boolean(data.healed));
    } catch (err: unknown) {
      setQueryError(err instanceof Error ? err.message : "Query execution failed");
    } finally {
      setIsRunning(false);
    }
  };

  useEffect(() => {
    fetchDatasetSchema()
      .then((data) => {
        setSchema(data);
        if (data.has_data) {
          const initialSql = data.quick_queries?.[0]?.sql || "SELECT * FROM data_table LIMIT 25;";
          setSqlCode(initialSql);
          executeSql(initialSql);
        }
      })
      .catch((err) => setSchemaError(err instanceof Error ? err.message : "Backend offline"))
      .finally(() => setLoadingSchema(false));
  }, []);

  const handleTranslate = async () => {
    if (!nlQuery.trim()) return;
    setIsTranslating(true);
    setTranslateError(null);
    setQueryError(null);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/query/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: nlQuery }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Translation failed");
      if (!data.sql || !String(data.sql).trim()) {
        throw new Error("Translator returned an empty SQL statement.");
      }
      setSqlCode(data.sql);
      setTranslationMethod(data.method || "rule_based");
      await executeSql(data.sql);
    } catch (err: unknown) {
      setTranslateError(err instanceof Error ? err.message : "Translation failed");
    } finally {
      setIsTranslating(false);
    }
  };

  const handleExportCsv = () => {
    if (columns.length === 0 || rows.length === 0) return;
    const header = columns.map((c) => `"${c.replace(/"/g, '""')}"`).join(",");
    const body = rows
      .map((r) =>
        columns
          .map((c) => `"${String(r[c] ?? "").replace(/"/g, '""')}"`)
          .join(",")
      )
      .join("\n");
    const blob = new Blob([`${header}\n${body}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "sql_query_result.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loadingSchema) {
    return (
      <div className="flex items-center justify-center py-24 text-on-surface-variant font-mono text-sm gap-3">
        <span className="material-symbols-outlined animate-spin text-primary">progress_activity</span>
        Inspecting uploaded dataset schema...
      </div>
    );
  }

  if (!schema?.has_data) {
    return (
      <EmptyDatasetState
        title="No Dataset Schema Loaded"
        description="Upload a dataset first to inspect its SQL schema and run natural language or SQL queries against it."
        error={schemaError}
      />
    );
  }

  return (
    <div className="flex w-full h-[calc(100vh-6rem)] -m-6 overflow-hidden">
      {/* Left Column: Real Schema Inspector & Dynamic Quick Queries */}
      <aside className="w-80 border-r border-white/5 bg-surface-container-low/50 backdrop-blur-xl flex flex-col h-full custom-scrollbar overflow-y-auto">
        <div className="p-4 border-b border-white/5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-primary text-xl">database</span>
            <h2 className="font-display text-sm font-semibold text-on-surface">Schema Explorer</h2>
          </div>
          <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            {provider.toUpperCase()}
          </span>
        </div>

        <div className="p-4 border-b border-white/5">
          <div className="flex items-center justify-between mb-2">
            <span className="font-mono text-xs text-primary font-bold">table: {schema.table_name}</span>
            <span className="text-[10px] text-on-surface-variant font-mono">
              {schema.column_count} cols · {schema.row_count} rows
            </span>
          </div>
          <div className="text-[10px] font-mono text-outline-variant mb-3 truncate">{schema.dataset_name}</div>
          <div className="space-y-1.5 max-h-56 overflow-y-auto custom-scrollbar pr-1">
            {schema.columns.map((col) => (
              <div
                key={col.name}
                className="flex items-center justify-between py-1 px-2 rounded bg-surface/40 hover:bg-surface-variant/30 text-[11px] font-mono border border-white/5"
                title={col.sample ? `Examples: ${col.sample}` : col.name}
              >
                <span className="text-on-surface truncate pr-2">{col.name}</span>
                <span className="text-outline-variant text-[10px] shrink-0">{col.type}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="p-4 flex-1">
          <h3 className="font-label text-xs uppercase tracking-wider text-on-surface-variant mb-3">
            Quick Queries
          </h3>
          <div className="space-y-2">
            {schema.quick_queries.map((sq, idx) => (
              <button
                key={idx}
                onClick={() => {
                  setSqlCode(sq.sql);
                  executeSql(sq.sql);
                }}
                className="w-full text-left p-3 rounded-lg border border-white/5 bg-surface-container/30 hover:bg-surface-container hover:border-primary/30 transition-all text-xs group"
              >
                <div className="font-semibold text-on-surface group-hover:text-primary transition-colors mb-1">
                  {sq.title}
                </div>
                <div className="text-[11px] text-on-surface-variant line-clamp-2">{sq.description}</div>
              </button>
            ))}
          </div>
        </div>
      </aside>

      {/* Main Workspace */}
      <section className="flex-1 flex flex-col h-full overflow-y-auto custom-scrollbar bg-background">
        {/* NL→SQL Prompt */}
        <div className="p-4 border-b border-white/5 bg-surface-container-lowest/70 backdrop-blur-md shrink-0">
          <label className="font-label text-xs text-on-surface-variant mb-1.5 flex items-center gap-1.5">
            <span className="material-symbols-outlined text-secondary text-sm">auto_fix_high</span>
            Natural Language to SQL (Dynamic Schema Vectorless RAG)
            {translationMethod && (
              <span className="ml-2 text-[10px] font-mono text-primary">[{translationMethod}]</span>
            )}
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={nlQuery}
              onChange={(e) => setNlQuery(e.target.value)}
              placeholder={`Ask about ${schema.dataset_name} (e.g. 'Show top 10 rows' or 'Average by category')...`}
              className="flex-1 rounded-lg bg-surface-container/60 border border-white/10 px-4 py-2 text-sm text-on-surface placeholder:text-outline-variant focus:outline-none focus:border-primary font-body"
              onKeyDown={(e) => e.key === "Enter" && handleTranslate()}
            />
            <button
              onClick={handleTranslate}
              disabled={isTranslating || !nlQuery.trim()}
              className="px-4 py-2 rounded-lg bg-primary/20 hover:bg-primary/30 text-primary border border-primary/40 font-label text-xs font-semibold flex items-center gap-2 transition-all disabled:opacity-50"
            >
              <span className="material-symbols-outlined text-sm">{isTranslating ? "sync" : "bolt"}</span>
              {isTranslating ? "Translating..." : "Translate & Run"}
            </button>
          </div>
          {translateError && (
            <div className="mt-2 text-xs font-mono text-error bg-error/10 border border-error/30 rounded px-3 py-1.5">
              {translateError}
            </div>
          )}
        </div>

        {/* SQL Editor */}
        <div className="flex-1 flex flex-col min-h-[180px] border-b border-white/5">
          <div className="px-4 py-2 bg-surface-container-high/40 border-b border-white/5 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="font-mono text-xs text-outline font-semibold">SQL Query Editor</span>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white/5 text-on-surface-variant border border-white/5">
                Target: data_table ({schema.dataset_name})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  navigator.clipboard.writeText(sqlCode);
                  setCopiedSql(true);
                  setTimeout(() => setCopiedSql(false), 1500);
                }}
                className="px-2.5 py-1 rounded text-xs text-on-surface-variant hover:text-on-surface hover:bg-white/5 flex items-center gap-1"
              >
                <span className="material-symbols-outlined text-sm">content_copy</span>
                {copiedSql ? "Copied" : "Copy"}
              </button>
              <button
                onClick={() => setSqlCode("SELECT * FROM data_table LIMIT 25;")}
                className="px-2.5 py-1 rounded text-xs text-on-surface-variant hover:text-on-surface hover:bg-white/5 flex items-center gap-1"
              >
                <span className="material-symbols-outlined text-sm">restart_alt</span>
                Reset
              </button>
              <button
                onClick={() => executeSql(sqlCode)}
                disabled={isRunning}
                className="px-4 py-1.5 rounded-lg bg-primary text-on-primary font-label text-xs font-semibold flex items-center gap-1.5 shadow-[0_0_15px_rgba(124,58,237,0.3)] hover:brightness-110 transition-all disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-sm">
                  {isRunning ? "progress_activity" : "play_arrow"}
                </span>
                {isRunning ? "Executing..." : "Execute Query"}
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-[130px] relative bg-[#030712] p-4 font-mono text-xs overflow-hidden">
            <textarea
              value={sqlCode}
              onChange={(e) => setSqlCode(e.target.value)}
              className="w-full h-full min-h-[110px] bg-transparent text-emerald-300 resize-none outline-none font-mono leading-relaxed custom-scrollbar"
              spellCheck={false}
            />
          </div>
        </div>

        {/* Results & ReAct Telemetry */}
        <div className="h-72 flex flex-col bg-surface-container-lowest/90">
          <div className="px-4 py-2 border-b border-white/5 flex items-center justify-between bg-surface-container-high/30">
            <div className="flex items-center gap-3">
              <span className="font-label text-xs font-semibold text-on-surface">Execution Results</span>
              {queryError ? (
                <span className="text-[11px] font-mono text-error">Query Error</span>
              ) : (
                <span className="text-[11px] font-mono text-emerald-400 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                  200 OK {execTimeMs !== null ? `· ${execTimeMs}ms` : ""}
                </span>
              )}
              <span className="text-[11px] text-on-surface-variant font-mono">{rowCount} rows returned</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowReActLog(!showReActLog)}
                className={`px-2.5 py-1 rounded text-xs border transition-colors flex items-center gap-1.5 ${
                  showReActLog
                    ? "bg-secondary/10 text-secondary border-secondary/30"
                    : "text-on-surface-variant border-white/5 hover:bg-white/5"
                }`}
              >
                <span className="material-symbols-outlined text-sm">build_circle</span>
                ReAct Guard
              </button>
              <button
                onClick={handleExportCsv}
                disabled={rows.length === 0}
                className="px-2.5 py-1 rounded text-xs text-on-surface-variant hover:text-on-surface hover:bg-white/5 border border-white/5 flex items-center gap-1 disabled:opacity-40"
              >
                <span className="material-symbols-outlined text-sm">download</span>
                Export CSV
              </button>
            </div>
          </div>

          <div className="flex-1 flex overflow-hidden">
            <div className="flex-1 overflow-auto custom-scrollbar p-3">
              {queryError ? (
                <div className="p-3 rounded bg-error/10 border border-error/30 text-error font-mono text-xs">
                  {queryError}
                </div>
              ) : columns.length === 0 ? (
                <div className="text-xs text-on-surface-variant p-4">No rows returned.</div>
              ) : (
                <table className="w-full text-left font-mono text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-white/10 text-on-surface-variant text-[11px]">
                      {columns.map((col) => (
                        <th key={col} className="pb-2 pr-4 font-semibold whitespace-nowrap">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5">
                    {rows.map((row, i) => (
                      <tr key={i} className="hover:bg-white/5 transition-colors">
                        {columns.map((col) => (
                          <td key={col} className="py-2 pr-4 text-on-surface whitespace-nowrap max-w-[240px] truncate">
                            {row[col] === null || row[col] === undefined ? "—" : String(row[col])}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            {showReActLog && (
              <div className="w-72 border-l border-white/5 bg-[#020617] p-3 font-mono text-[11px] flex flex-col justify-between">
                <div>
                  <div className="flex items-center gap-1.5 text-secondary font-semibold mb-2">
                    <span className="material-symbols-outlined text-sm">security</span>
                    ReAct Self-Healing Watcher
                  </div>
                  <div className="p-2 rounded bg-surface/40 border border-white/5 text-[10px] space-y-1">
                    <div className="text-emerald-400">✓ Read-Only SELECT Guard Active</div>
                    <div className="text-on-surface-variant">Provider: {provider}</div>
                    <div className={healed ? "text-amber-400" : "text-on-surface-variant"}>
                      Self-Healed: {healed ? "Yes (Auto-repaired)" : "Not needed"}
                    </div>
                  </div>
                </div>
                <div className="text-[10px] text-outline pt-2 border-t border-white/5">
                  Table: data_table ({schema.row_count} rows)
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
