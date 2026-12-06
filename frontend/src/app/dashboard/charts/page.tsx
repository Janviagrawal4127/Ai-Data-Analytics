"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { fetchLatestResults, PipelineResults } from "@/lib/api";
import EmptyDatasetState from "@/components/ui/EmptyDatasetState";

type ChartKind = "bar" | "line" | "area" | "scatter" | "pie";

export default function ChartsPage() {
  const [results, setResults] = useState<PipelineResults | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [chartType, setChartType] = useState<ChartKind>("bar");
  const [xAxis, setXAxis] = useState<string>("");
  const [yAxis, setYAxis] = useState<string>("");
  const [showGrid, setShowGrid] = useState(true);
  const [showLegend, setShowLegend] = useState(true);
  const [copied, setCopied] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    fetchLatestResults()
      .then((data) => {
        setResults(data);
        if (data.has_data) {
          const firstSpec = data.chart_specs?.[0];
          const allCols = [
            ...(data.categorical_columns || []),
            ...(data.numerical_columns || []),
          ];
          setChartType((firstSpec?.type as ChartKind) || "bar");
          setXAxis(firstSpec?.xKey || allCols[0] || "");
          setYAxis(
            firstSpec?.yKey || data.numerical_columns?.[0] || "__count__"
          );
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Backend offline"))
      .finally(() => setLoading(false));
  }, []);

  const allColumns = useMemo(() => {
    if (!results?.dataset_rows?.length) return [];
    return Object.keys(results.dataset_rows[0]);
  }, [results]);

  const numColumns = results?.numerical_columns || [];

  // Build live chart data from actual uploaded rows (or matching agent chart spec)
  const chartData = useMemo(() => {
    if (!results?.has_data) return [];

    // Check if an agent-generated spec exactly matches current axes & type
    const matchingSpec = (results.chart_specs || []).find(
      (s) => s.xKey === xAxis && s.yKey === yAxis && (s.type === chartType || (chartType === "area" && s.type === "line"))
    );
    if (matchingSpec) {
      return matchingSpec.data.map((d) => ({
        x: String(d[xAxis] ?? ""),
        y: Number(d[yAxis] ?? 0),
      }));
    }

    const rows = results.dataset_rows || [];
    if (!xAxis || rows.length === 0) return [];

    if (chartType === "scatter") {
      return rows
        .slice(0, 100)
        .map((r) => ({
          x: Number(r[xAxis] ?? 0),
          y: yAxis === "__count__" ? 1 : Number(r[yAxis] ?? 0),
        }))
        .filter((pt) => !Number.isNaN(pt.x) && !Number.isNaN(pt.y));
    }

    const grouped: Record<string, number> = {};
    for (const r of rows) {
      const key = String(r[xAxis] ?? "Unknown");
      const val = yAxis === "__count__" ? 1 : Number(r[yAxis] ?? 0);
      if (!Number.isNaN(val)) {
        grouped[key] = (grouped[key] || 0) + val;
      }
    }

    return Object.entries(grouped)
      .map(([x, y]) => ({ x, y: Math.round(y * 100) / 100 }))
      .sort((a, b) => (chartType === "line" || chartType === "area" ? a.x.localeCompare(b.x) : b.y - a.y))
      .slice(0, 12);
  }, [results, chartType, xAxis, yAxis]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-on-surface-variant font-mono text-sm gap-3">
        <span className="material-symbols-outlined animate-spin text-primary">progress_activity</span>
        Loading visualization workspace...
      </div>
    );
  }

  if (!results?.has_data) {
    return (
      <EmptyDatasetState
        title="No Dataset Loaded for Charts"
        description="Upload a dataset first to generate interactive charts from your real columns and rows."
        error={error}
      />
    );
  }

  const chartTitle = `${yAxis === "__count__" ? "Record Count" : yAxis} by ${xAxis}`;

  const handleCopyConfig = () => {
    const config = { type: chartType, title: chartTitle, xKey: xAxis, yKey: yAxis, data: chartData };
    navigator.clipboard.writeText(JSON.stringify(config, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleExportSvg = () => {
    if (!svgRef.current) return;
    const blob = new Blob([svgRef.current.outerHTML], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${results.dataset_name || "chart"}_${chartType}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const numericYs = chartData.map((d) => Number(d.y) || 0);
  const maxY = Math.max(...numericYs, 1);
  const minY = Math.min(...numericYs, 0);
  const spanY = Math.max(maxY - minY, 1);

  return (
    <div className="flex w-full h-[calc(100vh-6rem)] -m-6">
      {/* Left Sidebar (Config Panel) */}
      <aside className="w-80 border-r border-white/5 glass-card h-full overflow-y-auto z-10 flex flex-col custom-scrollbar">
        <div className="p-4 border-b border-white/5 flex items-center justify-between">
          <h2 className="font-display text-headline-md text-on-surface text-[18px]">Chart Builder</h2>
          <span className="text-[10px] font-mono text-primary">{results.dataset_name}</span>
        </div>

        <div className="p-4 flex flex-col gap-6">
          {/* Preset Specs from Visualization Agent */}
          {(results.chart_specs || []).length > 0 && (
            <div className="flex flex-col gap-2">
              <label className="font-label text-label-sm text-primary uppercase tracking-wider">
                Agent Generated Specs
              </label>
              <div className="space-y-1.5">
                {(results.chart_specs || []).map((spec) => (
                  <button
                    key={spec.title}
                    onClick={() => {
                      setChartType(spec.type as ChartKind);
                      setXAxis(spec.xKey);
                      setYAxis(spec.yKey);
                    }}
                    className="w-full text-left px-3 py-2 rounded-lg bg-surface-container/60 hover:bg-primary/15 border border-white/5 hover:border-primary/30 text-xs text-on-surface transition-colors"
                  >
                    <div className="font-semibold truncate">{spec.title}</div>
                    <div className="text-[10px] font-mono text-on-surface-variant">
                      {spec.type.toUpperCase()} · {spec.xKey} vs {spec.yKey}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Chart Type */}
          <div className="flex flex-col gap-2">
            <label className="font-label text-label-md text-on-surface-variant">Chart Type</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: "bar", label: "Bar", icon: "bar_chart" },
                { id: "line", label: "Line", icon: "show_chart" },
                { id: "area", label: "Area", icon: "area_chart" },
                { id: "scatter", label: "Scatter", icon: "scatter_plot" },
                { id: "pie", label: "Pie", icon: "pie_chart" },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setChartType(t.id as ChartKind)}
                  className={`flex flex-col items-center justify-center p-2 rounded-lg border transition-colors ${
                    chartType === t.id
                      ? "bg-primary-container/20 border-primary text-primary"
                      : "bg-surface-container border-white/5 text-on-surface-variant hover:bg-surface-variant/50"
                  }`}
                >
                  <span className="material-symbols-outlined mb-1">{t.icon}</span>
                  <span className="text-[10px] font-semibold">{t.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Data Mapping */}
          <div className="flex flex-col gap-4">
            <h3 className="font-label text-label-sm text-primary uppercase tracking-wider">Data Mapping</h3>
            <div className="flex flex-col gap-1">
              <label className="font-label text-label-sm text-on-surface-variant">X-Axis (Dimension)</label>
              <select
                value={xAxis}
                onChange={(e) => setXAxis(e.target.value)}
                className="w-full rounded-md text-sm py-2 px-2 bg-surface border border-white/10 text-on-surface"
              >
                {allColumns.map((col) => (
                  <option key={col} value={col} className="bg-surface text-on-surface">
                    {col}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="font-label text-label-sm text-on-surface-variant">Y-Axis (Measure)</label>
              <select
                value={yAxis}
                onChange={(e) => setYAxis(e.target.value)}
                className="w-full rounded-md text-sm py-2 px-2 bg-surface border border-white/10 text-on-surface"
              >
                {numColumns.map((col) => (
                  <option key={col} value={col} className="bg-surface text-on-surface">
                    {col}
                  </option>
                ))}
                <option value="__count__" className="bg-surface text-on-surface">
                  Record Count
                </option>
              </select>
            </div>
          </div>

          <div className="h-[1px] w-full bg-white/5"></div>

          {/* Appearance */}
          <div className="flex flex-col gap-3">
            <label className="flex items-center justify-between text-xs text-on-surface-variant cursor-pointer">
              <span>Show Gridlines</span>
              <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
            </label>
            <label className="flex items-center justify-between text-xs text-on-surface-variant cursor-pointer">
              <span>Show Legend</span>
              <input type="checkbox" checked={showLegend} onChange={(e) => setShowLegend(e.target.checked)} />
            </label>
          </div>
        </div>
      </aside>

      {/* Right Canvas */}
      <section className="flex-1 p-6 flex flex-col h-full overflow-hidden relative">
        <div className="flex justify-between items-center mb-6">
          <div>
            <h2 className="font-display text-headline-lg text-on-surface">{chartTitle}</h2>
            <p className="font-body text-body-md text-on-surface-variant">
              Rendered from {results.dataset_rows?.length ?? 0} live records in {results.dataset_name}
            </p>
          </div>
          <div className="flex gap-3">
            <button
              onClick={handleCopyConfig}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-white/10 bg-surface-container text-on-surface-variant hover:text-on-surface text-sm"
            >
              <span className="material-symbols-outlined text-[18px]">code</span>
              {copied ? "Copied!" : "Copy Config"}
            </button>
            <button
              onClick={handleExportSvg}
              className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-secondary text-secondary hover:bg-secondary/10 text-sm"
            >
              <span className="material-symbols-outlined text-[18px]">download</span>
              Export SVG
            </button>
          </div>
        </div>

        <div className="flex-1 glass-card rounded-xl p-6 flex flex-col relative overflow-hidden">
          {showLegend && (
            <div className="flex justify-end gap-4 mb-3 text-xs font-mono text-on-surface-variant">
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm bg-secondary"></span>
                {yAxis === "__count__" ? "Count" : yAxis}
              </span>
            </div>
          )}

          <div className="flex-1 w-full relative">
            <svg ref={svgRef} viewBox="0 0 800 400" className="w-full h-full" preserveAspectRatio="none">
              {showGrid &&
                [50, 125, 200, 275, 350].map((yPos, idx) => (
                  <g key={yPos}>
                    <line x1="60" y1={yPos} x2="770" y2={yPos} stroke="rgba(255,255,255,0.08)" strokeDasharray="4 4" />
                    <text x="52" y={yPos + 4} textAnchor="end" fill="#958da1" fontSize="11">
                      {Math.round(maxY - (idx / 4) * spanY).toLocaleString()}
                    </text>
                  </g>
                ))}

              {chartType === "bar" &&
                chartData.map((pt, i) => {
                  const slot = 700 / Math.max(chartData.length, 1);
                  const barW = Math.min(48, slot * 0.65);
                  const x = 65 + i * slot + (slot - barW) / 2;
                  const h = Math.max(4, ((Number(pt.y) - minY) / spanY) * 290);
                  const y = 350 - h;
                  return (
                    <g key={i}>
                      <rect x={x} y={y} width={barW} height={h} rx="4" fill="#4cd7f6" fillOpacity="0.8">
                        <title>{`${pt.x}: ${pt.y}`}</title>
                      </rect>
                      <text x={x + barW / 2} y="372" textAnchor="middle" fill="#ccc3d8" fontSize="10">
                        {String(pt.x).slice(0, 10)}
                      </text>
                    </g>
                  );
                })}

              {(chartType === "line" || chartType === "area") &&
                chartData.length > 0 &&
                (() => {
                  const pts = chartData.map((pt, i) => {
                    const x = 75 + (i / Math.max(chartData.length - 1, 1)) * 680;
                    const y = 350 - ((Number(pt.y) - minY) / spanY) * 290;
                    return { x, y, raw: pt };
                  });
                  const linePath = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
                  const areaPath = `${linePath} L ${pts[pts.length - 1].x} 350 L ${pts[0].x} 350 Z`;
                  return (
                    <g>
                      {chartType === "area" && <path d={areaPath} fill="#d2bbff" fillOpacity="0.22" />}
                      <path d={linePath} fill="none" stroke="#4cd7f6" strokeWidth="3" />
                      {pts.map((p, i) => (
                        <g key={i}>
                          <circle cx={p.x} cy={p.y} r="5" fill="#0b1326" stroke="#d2bbff" strokeWidth="2">
                            <title>{`${p.raw.x}: ${p.raw.y}`}</title>
                          </circle>
                          <text x={p.x} y="372" textAnchor="middle" fill="#ccc3d8" fontSize="10">
                            {String(p.raw.x).slice(0, 9)}
                          </text>
                        </g>
                      ))}
                    </g>
                  );
                })()}

              {chartType === "scatter" &&
                chartData.length > 0 &&
                (() => {
                  const xs = chartData.map((d) => Number(d.x) || 0);
                  const minX = Math.min(...xs);
                  const spanX = Math.max(Math.max(...xs) - minX, 1);
                  return chartData.map((pt, i) => {
                    const cx = 75 + ((Number(pt.x) - minX) / spanX) * 680;
                    const cy = 350 - ((Number(pt.y) - minY) / spanY) * 290;
                    return (
                      <circle key={i} cx={cx} cy={cy} r="5" fill="#4edea3" fillOpacity="0.8">
                        <title>{`(${pt.x}, ${pt.y})`}</title>
                      </circle>
                    );
                  });
                })()}

              {chartType === "pie" &&
                chartData.length > 0 &&
                (() => {
                  const total = Math.max(
                    chartData.reduce((s, d) => s + Math.max(Number(d.y) || 0, 0), 0),
                    1
                  );
                  const palette = ["#7c3aed", "#4cd7f6", "#4edea3", "#f59e0b", "#ec4899", "#60a5fa"];
                  let angle = -Math.PI / 2;
                  return chartData.slice(0, 6).map((pt, i) => {
                    const slice = (Math.max(Number(pt.y) || 0, 0) / total) * Math.PI * 2;
                    const x1 = 360 + 130 * Math.cos(angle);
                    const y1 = 200 + 130 * Math.sin(angle);
                    const end = angle + slice;
                    const x2 = 360 + 130 * Math.cos(end);
                    const y2 = 200 + 130 * Math.sin(end);
                    const large = slice > Math.PI ? 1 : 0;
                    const d = `M 360 200 L ${x1} ${y1} A 130 130 0 ${large} 1 ${x2} ${y2} Z`;
                    angle = end;
                    return (
                      <g key={i}>
                        <path d={d} fill={palette[i % palette.length]} stroke="#0b1326" strokeWidth="2">
                          <title>{`${pt.x}: ${pt.y}`}</title>
                        </path>
                        <rect x="540" y={90 + i * 28} width="12" height="12" rx="2" fill={palette[i % palette.length]} />
                        <text x="560" y={100 + i * 28} fill="#dae2fd" fontSize="12">
                          {`${String(pt.x).slice(0, 18)} (${pt.y})`}
                        </text>
                      </g>
                    );
                  });
                })()}
            </svg>
          </div>
        </div>
      </section>
    </div>
  );
}
