"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { getApiBaseUrl, getWsTelemetryUrl } from "@/lib/api";

type AgentStatus = "Running" | "Idle" | "Failed" | "Ready";

interface AgentCardProps {
  name: string;
  description: string;
  status: AgentStatus;
  sparkline: number[];
}

function AgentCard({ name, description, status, sparkline }: AgentCardProps) {
  const statusColors: Record<AgentStatus, string> = {
    Running: "text-secondary",
    Idle: "text-outline",
    Ready: "text-emerald-400",
    Failed: "text-error",
  };
  const dotColors: Record<AgentStatus, string> = {
    Running: "bg-secondary animate-pulse shadow-[0_0_10px_rgba(76,215,246,0.4)]",
    Idle: "bg-outline",
    Ready: "bg-emerald-400",
    Failed: "bg-error shadow-[0_0_10px_rgba(255,180,171,0.4)]",
  };
  const barColors: Record<AgentStatus, string> = {
    Running: "bg-secondary",
    Idle: "bg-outline opacity-30",
    Ready: "bg-emerald-400",
    Failed: "bg-error",
  };

  return (
    <div
      className={`glass-card rounded-lg p-4 relative transition-colors ${
        status === "Failed" ? "border border-error/30 bg-error/5" : ""
      }`}
    >
      <div className="flex justify-between items-start mb-3">
        <div className="flex items-center gap-2">
          <div className={`w-2 h-2 rounded-full ${dotColors[status]}`}></div>
          <span className={`font-label text-label-sm tracking-wide uppercase ${statusColors[status]}`}>
            {status}
          </span>
        </div>
      </div>
      <h4 className="font-display text-lg font-semibold text-on-surface">{name}</h4>
      <p className="font-body text-sm mt-1 mb-4 h-10 overflow-hidden text-on-surface-variant">{description}</p>
      <div className="h-8 w-full border-b border-white/5 flex items-end gap-[2px] opacity-60">
        {sparkline.map((h, i) => (
          <div key={i} className={`flex-1 ${barColors[status]}`} style={{ height: `${h}%` }}></div>
        ))}
      </div>
    </div>
  );
}

const AGENT_META: Record<string, { display: string; description: string; sparkline: number[] }> = {
  orchestrator: { display: "Orchestrator", description: "Routes tasks across the 12-agent fleet based on intent", sparkline: [60, 70, 80, 65, 90, 85] },
  ingestion: { display: "Data Ingestor", description: "Reads uploaded CSV, JSON, Excel, and Parquet datasets", sparkline: [30, 50, 40, 80, 100, 90] },
  cleaning: { display: "Data Cleaner", description: "Removes duplicates, imputes nulls, caps IQR outliers", sparkline: [45, 60, 70, 55, 80, 75] },
  preprocessing: { display: "Preprocessor", description: "Scales numerical features and one-hot encodes categoricals", sparkline: [20, 40, 55, 45, 65, 60] },
  nl_query: { display: "NL Query Agent", description: "Translates natural language to SQL using dynamic schema", sparkline: [50, 65, 80, 70, 85, 90] },
  sql_agent: { display: "SQL ReAct Agent", description: "Executes SQL with self-healing ReAct loop on SQLite/Supabase", sparkline: [30, 45, 60, 50, 70, 65] },
  eda: { display: "EDA Analyst", description: "Computes descriptive stats, correlations, and column profiles", sparkline: [15, 30, 25, 45, 40, 55] },
  visualization: { display: "Visualizer", description: "Generates chart specifications from uploaded columns", sparkline: [20, 35, 50, 40, 60, 55] },
  predictive: { display: "Predictive ML", description: "Trains OLS forecasting and Logistic risk models", sparkline: [70, 80, 90, 85, 95, 88] },
  insight: { display: "Insight Agent", description: "Derives opportunity and risk insights from real metrics", sparkline: [40, 55, 65, 60, 75, 70] },
  recommendation: { display: "Recommender", description: "Formulates ranked strategic actions linked to insights", sparkline: [35, 50, 60, 55, 70, 65] },
  report: { display: "Report Generator", description: "Compiles executive HTML report from actual outputs", sparkline: [25, 40, 55, 45, 65, 60] },
};

const NODE_KEY_ALIAS: Record<string, string> = {
  ingest: "ingestion",
  clean: "cleaning",
};

interface ConsoleLog {
  time: string;
  agent: string;
  agentColor: string;
  msg: string;
  msgColor: string;
}

export default function AgentsPage() {
  const [agentStatuses, setAgentStatuses] = useState<Record<string, AgentStatus>>({});
  const [consoleLogs, setConsoleLogs] = useState<ConsoleLog[]>([]);
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [activeDataset, setActiveDataset] = useState<string | null>(null);
  const [agentCount, setAgentCount] = useState(12);
  const consoleRef = useRef<HTMLDivElement>(null);

  const addLog = useCallback(
    (agent: string, msg: string, agentColor = "text-secondary", msgColor = "text-on-surface") => {
      setConsoleLogs((prev) => [
        ...prev.slice(-80),
        {
          time: new Date().toLocaleTimeString(),
          agent: `[${agent}]`,
          agentColor,
          msg,
          msgColor,
        },
      ]);
      setTimeout(() => {
        consoleRef.current?.scrollTo(0, consoleRef.current.scrollHeight);
      }, 50);
    },
    []
  );

  const fetchHealth = useCallback(async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/health`, {
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) throw new Error("Not ok");
      const data = await res.json();
      setBackendOnline(true);
      setAgentCount(data.agents_available || 12);
      setActiveDataset(data.pipeline_status?.active_dataset || null);
      const currentNode = data.pipeline_status?.current_agent;
      const normalizedCurrent = currentNode ? NODE_KEY_ALIAS[currentNode] || currentNode : null;

      const nextStatuses: Record<string, AgentStatus> = {};
      for (const key of Object.keys(AGENT_META)) {
        nextStatuses[key] =
          normalizedCurrent === key && data.pipeline_status?.status === "running"
            ? "Running"
            : "Ready";
      }
      setAgentStatuses(nextStatuses);
      addLog(
        "System",
        `Backend online — ${data.agents_available} agents ready. Active dataset: ${data.pipeline_status?.active_dataset || "None"}`,
        "text-primary",
        "text-on-surface-variant"
      );
    } catch {
      setBackendOnline(false);
      const offlineMap: Record<string, AgentStatus> = {};
      for (const key of Object.keys(AGENT_META)) offlineMap[key] = "Idle";
      setAgentStatuses(offlineMap);
      addLog("System", "Backend offline — start FastAPI server to stream live telemetry.", "text-error", "text-error");
    }
  }, [addLog]);

  useEffect(() => {
    fetchHealth();
    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(getWsTelemetryUrl());
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "pipeline_started") {
            setActiveDataset(msg.dataset_name || null);
            addLog("Orchestrator", `Pipeline started for ${msg.dataset_name || "dataset"}`, "text-primary", "text-on-surface");
          } else if (msg.type === "agent_event") {
            const key = NODE_KEY_ALIAS[msg.agent] || msg.agent;
            setAgentStatuses((prev) => ({
              ...prev,
              [key]: msg.status === "error" ? "Failed" : "Ready",
            }));
            addLog(msg.agent, msg.message || "Step completed", "text-secondary", "text-on-surface");
          } else if (msg.type === "pipeline_completed") {
            addLog(
              "Orchestrator",
              `Pipeline completed (${(msg.completed_steps || []).length} steps, ${msg.insights_count ?? 0} insights)`,
              "text-emerald-400",
              "text-emerald-300"
            );
          } else if (msg.type === "pipeline_error") {
            addLog("System", `Pipeline error: ${msg.error}`, "text-error", "text-error");
          }
        } catch {
          // ignore
        }
      };
    } catch {
      // ignore ws failure
    }
    const interval = setInterval(fetchHealth, 15000);
    return () => {
      clearInterval(interval);
      ws?.close();
    };
  }, [fetchHealth, addLog]);

  const runningCount = Object.values(agentStatuses).filter((s) => s === "Running").length;
  const readyCount = Object.values(agentStatuses).filter((s) => s === "Ready").length;

  return (
    <div className="max-w-7xl mx-auto space-y-8 pb-10">
      {backendOnline === false && (
        <div className="glass-card rounded-lg p-4 border border-error/30 bg-error/5 flex items-start gap-3">
          <span className="material-symbols-outlined text-error mt-0.5">wifi_off</span>
          <div>
            <p className="font-label text-label-md text-error font-semibold">Backend Offline</p>
            <p className="text-sm text-on-surface-variant mt-1">
              Start FastAPI: <code className="font-mono text-primary text-xs">uv run python -m uvicorn backend.server:app --port 8000 --reload</code>
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-6">
        <div>
          <h2 className="font-display text-headline-lg font-bold text-on-surface tracking-tight">Agent Telemetry Monitor</h2>
          <p className="font-body text-body-md text-on-surface-variant mt-1">
            Live supervision of the 12-agent LangGraph fleet. Active dataset: {activeDataset || "None uploaded"}
          </p>
        </div>
        <div className="flex gap-3">
          <span
            className={`px-3 py-1.5 rounded-full text-xs font-mono border flex items-center gap-1.5 ${
              backendOnline ? "text-emerald-400 border-emerald-500/30 bg-emerald-500/10" : "text-outline border-outline/30"
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${backendOnline ? "bg-emerald-400 animate-pulse" : "bg-outline"}`}></span>
            {backendOnline === null ? "Checking..." : backendOnline ? "Backend Online" : "Backend Offline"}
          </span>
          <button
            onClick={fetchHealth}
            className="px-4 py-2 rounded-md bg-primary-container/20 border border-primary text-primary font-label text-label-md hover:bg-primary-container/40 transition-colors flex items-center gap-2"
          >
            <span className="material-symbols-outlined text-[18px]">refresh</span>
            Refresh
          </button>
        </div>
      </div>

      {/* Overview */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="glass-card rounded-lg p-5 flex items-center justify-between">
          <div>
            <p className="font-label text-label-sm text-on-surface-variant uppercase">Fleet Size</p>
            <div className="font-display text-headline-lg font-bold text-primary mt-1">{agentCount} Agents</div>
          </div>
          <span className="material-symbols-outlined text-primary text-2xl">device_hub</span>
        </div>
        <div className="glass-card rounded-lg p-5 flex items-center justify-between">
          <div>
            <p className="font-label text-label-sm text-on-surface-variant uppercase">Running Now</p>
            <div className="font-display text-headline-lg font-bold text-secondary mt-1">{runningCount}</div>
          </div>
          <span className="material-symbols-outlined text-secondary text-2xl">memory</span>
        </div>
        <div className="glass-card rounded-lg p-5 flex items-center justify-between">
          <div>
            <p className="font-label text-label-sm text-on-surface-variant uppercase">Ready / Standby</p>
            <div className="font-display text-headline-lg font-bold text-emerald-400 mt-1">{readyCount}</div>
          </div>
          <span className="material-symbols-outlined text-emerald-400 text-2xl">check_circle</span>
        </div>
      </div>

      {/* Agent Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {Object.entries(AGENT_META).map(([key, meta]) => (
          <AgentCard
            key={key}
            name={meta.display}
            description={meta.description}
            status={agentStatuses[key] || "Idle"}
            sparkline={meta.sparkline}
          />
        ))}
      </div>

      {/* Live Telemetry Console */}
      <div className="glass-card rounded-lg overflow-hidden flex flex-col border border-white/10">
        <div className="bg-surface-container-high px-4 py-3 flex items-center justify-between border-b border-white/5">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-on-surface-variant text-sm">terminal</span>
            <span className="font-label text-label-sm tracking-wider uppercase text-on-surface-variant">
              Live Pipeline Telemetry Stream
            </span>
          </div>
        </div>
        <div ref={consoleRef} className="bg-[#020617] h-72 p-4 font-mono text-sm overflow-y-auto custom-scrollbar leading-relaxed">
          {consoleLogs.length === 0 ? (
            <div className="text-outline-variant">Waiting for telemetry events...</div>
          ) : (
            consoleLogs.map((log, i) => (
              <div key={i} className={log.msgColor}>
                <span className="text-outline">{log.time}</span>{" "}
                <span className={log.agentColor}>{log.agent}</span> {log.msg}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
