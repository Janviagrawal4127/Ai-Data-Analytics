import os
import sys
import json
import asyncio
import base64
import math
import re
from datetime import datetime
from typing import Dict, Any, List, Optional
from dotenv import load_dotenv
from fastapi import FastAPI, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse
from pydantic import BaseModel
import pandas as pd

# Add project root to sys.path
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

load_dotenv(dotenv_path=os.path.join(ROOT, ".env"))

from langchain_core.messages import HumanMessage
from backend.pipeline import compile_pipeline
from backend.nl_query import translate_nl_to_sql
from backend.sql_agent import execute_query_safely

LATEST_RESULTS_PATH = os.path.join(ROOT, "data/outputs/latest_results.json")
PREDICTIONS_PATH = os.path.join(ROOT, "data/outputs/predictions.json")
REPORT_PATH = os.path.join(ROOT, "data/outputs/report.html")
CLEANED_DATA_PATH = os.path.join(ROOT, "data/cleaned_data.csv")

app = FastAPI(
    title="AnalytixAI API Gateway",
    description="REST & WebSocket API bridging Next.js frontend with the 12-agent LangGraph analytics fleet.",
    version="1.0.0",
)

# Configure CORS — allow Vercel frontend + localhost for dev
_raw_origins = os.getenv("ALLOWED_ORIGINS", "")
_frontend_url = os.getenv("FRONTEND_URL", "")

configured_origins = {"http://localhost:3000", "http://127.0.0.1:3000"}
if _raw_origins:
    for o in _raw_origins.split(","):
        clean_o = o.strip().rstrip("/")
        if clean_o:
            configured_origins.add(clean_o)
if _frontend_url:
    configured_origins.add(_frontend_url.strip().rstrip("/"))

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(configured_origins),
    allow_origin_regex=r"^https://.*\.vercel\.app$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ConnectionManager:
    def __init__(self):
        self.active_connections: List[WebSocket] = []

    async def connect(self, websocket: WebSocket):
        await websocket.accept()
        self.active_connections.append(websocket)

    def disconnect(self, websocket: WebSocket):
        if websocket in self.active_connections:
            self.active_connections.remove(websocket)

    async def broadcast(self, message: Dict[str, Any]):
        for connection in list(self.active_connections):
            try:
                await connection.send_json(message)
            except Exception:
                self.disconnect(connection)


manager = ConnectionManager()

pipeline_runtime_state: Dict[str, Any] = {
    "status": "idle",
    "current_agent": None,
    "active_dataset": None,
}


# Request Models
class PipelineUploadRequest(BaseModel):
    filename: str
    content_base64: str
    prompt: Optional[str] = (
        "Ingest uploaded dataset, clean nulls and outliers, preprocess features, "
        "run EDA, generate charts, run predictive models, derive insights, "
        "formulate recommendations, and compile executive report."
    )


class PipelineRunRequest(BaseModel):
    prompt: Optional[str] = (
        "Ingest data, clean outliers and nulls, preprocess, run EDA, "
        "visualize charts, forecast revenue, derive insights, recommend actions, and compile report."
    )
    dataset_path: str


class QueryRequest(BaseModel):
    query: str
    dataset_path: Optional[str] = None


class ChatMessage(BaseModel):
    role: str
    content: str


class ChatRequest(BaseModel):
    messages: List[ChatMessage]
    include_data_context: Optional[bool] = True


def _resolve_active_dataset_path(requested_path: Optional[str] = None) -> Optional[str]:
    if requested_path:
        candidate = requested_path if os.path.isabs(requested_path) else os.path.join(ROOT, requested_path)
        if os.path.exists(candidate):
            return candidate
        return None
    if os.path.exists(LATEST_RESULTS_PATH):
        try:
            with open(LATEST_RESULTS_PATH, "r", encoding="utf-8") as f:
                latest = json.load(f)
            p = latest.get("cleaned_dataset_path") or latest.get("dataset_path")
            if p:
                full_p = p if os.path.isabs(p) else os.path.join(ROOT, p)
                if os.path.exists(full_p):
                    return full_p
        except Exception:
            pass
    if os.path.exists(CLEANED_DATA_PATH):
        return CLEANED_DATA_PATH
    return None


def _clear_previous_outputs(clear_raw: bool = False):
    for path in [
        LATEST_RESULTS_PATH,
        PREDICTIONS_PATH,
        REPORT_PATH,
        CLEANED_DATA_PATH,
        os.path.join(ROOT, "data/preprocessed_data.csv"),
        os.path.join(ROOT, "data/raw_data.csv"),
        os.path.join(ROOT, "data/outputs/sql_result.csv"),
    ]:
        if os.path.exists(path):
            try:
                os.remove(path)
            except Exception:
                pass
    if clear_raw:
        raw_dir = os.path.join(ROOT, "data/raw")
        if os.path.isdir(raw_dir):
            for fname in os.listdir(raw_dir):
                fpath = os.path.join(raw_dir, fname)
                if os.path.isfile(fpath):
                    try:
                        os.remove(fpath)
                    except Exception:
                        pass


def _sanitize_value(val: Any) -> Any:
    if isinstance(val, float) and (math.isnan(val) or math.isinf(val)):
        return None
    if pd.isna(val):
        return None
    return val


def _read_dataset_preview(csv_path: str, max_rows: int = 300) -> List[Dict[str, Any]]:
    if not csv_path or not os.path.exists(csv_path):
        return []
    try:
        df = pd.read_csv(csv_path, nrows=max_rows)
        rows = []
        for rec in df.to_dict(orient="records"):
            rows.append({str(k): _sanitize_value(v) for k, v in rec.items()})
        return rows
    except Exception:
        return []


def _save_latest_results(dataset_name: str, dataset_path: str, final_state: Dict[str, Any]) -> Dict[str, Any]:
    os.makedirs(os.path.join(ROOT, "data/outputs"), exist_ok=True)
    predictions: Dict[str, Any] = {}
    pred_path = final_state.get("predictions_path")
    if pred_path:
        full_pred = pred_path if os.path.isabs(pred_path) else os.path.join(ROOT, pred_path)
        if os.path.exists(full_pred):
            try:
                with open(full_pred, "r", encoding="utf-8") as f:
                    predictions = json.load(f)
            except Exception:
                predictions = {}

    cleaned_path = final_state.get("cleaned_dataset_path") or "data/cleaned_data.csv"
    full_cleaned = cleaned_path if os.path.isabs(cleaned_path) else os.path.join(ROOT, cleaned_path)

    payload = {
        "has_data": True,
        "dataset_name": dataset_name,
        "dataset_path": dataset_path,
        "cleaned_dataset_path": cleaned_path,
        "preprocessed_dataset_path": final_state.get("preprocessed_dataset_path"),
        "processed_at": datetime.now().isoformat(),
        "completed_steps": final_state.get("completed_steps", []),
        "numerical_columns": final_state.get("numerical_columns", []),
        "categorical_columns": final_state.get("categorical_columns", []),
        "eda_stats": final_state.get("eda_stats", {}),
        "chart_specs": final_state.get("chart_specs", []),
        "insights": final_state.get("insights", []),
        "recommendations": final_state.get("recommendations", []),
        "predictions": predictions,
        "report_path": final_state.get("report_path"),
        "dataset_rows": _read_dataset_preview(full_cleaned, max_rows=300),
    }
    with open(LATEST_RESULTS_PATH, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
    return payload


async def _execute_pipeline(prompt: str, dataset_path: str, dataset_name: str) -> Dict[str, Any]:
    graph = compile_pipeline()

    initial_state = {
        "messages": [HumanMessage(content=prompt)],
        "active_dataset_path": dataset_path,
        "plan_list": [],
        "completed_steps": [],
        "current_agent": "orchestrator",
        "numerical_columns": [],
        "categorical_columns": [],
        "sql_query": None,
        "sql_result_path": None,
        "eda_stats": {},
        "chart_specs": [],
        "insights": [],
        "predictions_path": None,
        "recommendations": [],
        "report_path": None,
        "error": None,
    }

    pipeline_runtime_state["status"] = "running"
    pipeline_runtime_state["current_agent"] = "orchestrator"
    pipeline_runtime_state["active_dataset"] = dataset_name

    await manager.broadcast({
        "type": "pipeline_started",
        "dataset_name": dataset_name,
        "prompt": prompt,
        "timestamp": datetime.now().isoformat(),
    })

    final_state = dict(initial_state)
    try:
        for event in graph.stream(initial_state):
            for node_name, node_output in event.items():
                if isinstance(node_output, dict):
                    final_state.update(node_output)
                pipeline_runtime_state["current_agent"] = node_name
                await manager.broadcast({
                    "type": "agent_event",
                    "agent": node_name,
                    "status": "error" if (isinstance(node_output, dict) and node_output.get("error")) else "completed",
                    "message": (
                        node_output.get("error")
                        if isinstance(node_output, dict) and node_output.get("error")
                        else f"Agent '{node_name}' completed step on {dataset_name}."
                    ),
                    "completed_steps": final_state.get("completed_steps", []),
                    "timestamp": datetime.now().isoformat(),
                })

        if final_state.get("error"):
            pipeline_runtime_state["status"] = "error"
            await manager.broadcast({
                "type": "pipeline_error",
                "error": final_state.get("error"),
            })
            raise HTTPException(status_code=400, detail=final_state.get("error"))

        results_payload = _save_latest_results(dataset_name, dataset_path, final_state)
        pipeline_runtime_state["status"] = "completed"
        pipeline_runtime_state["current_agent"] = None

        await manager.broadcast({
            "type": "pipeline_completed",
            "dataset_name": dataset_name,
            "completed_steps": final_state.get("completed_steps", []),
            "insights_count": len(final_state.get("insights", [])),
            "recommendations_count": len(final_state.get("recommendations", [])),
            "timestamp": datetime.now().isoformat(),
        })

        return {
            "status": "success",
            **results_payload,
        }
    except HTTPException:
        raise
    except Exception as e:
        pipeline_runtime_state["status"] = "error"
        pipeline_runtime_state["current_agent"] = None
        await manager.broadcast({
            "type": "pipeline_error",
            "error": str(e),
        })
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/health")
async def health_check():
    return {
        "status": "online",
        "service": "AnalytixAI Multi-Agent Backend",
        "orchestrator_status": "ready",
        "agents_available": 12,
        "has_data": os.path.exists(LATEST_RESULTS_PATH),
        "pipeline_status": pipeline_runtime_state,
        "fleet": [
            "orchestrator", "ingestion", "cleaning", "preprocessing",
            "nl_query", "sql_agent", "eda", "visualization",
            "predictive", "insight", "recommendation", "report",
        ],
    }


@app.post("/api/pipeline/upload")
async def upload_and_run_pipeline(req: PipelineUploadRequest):
    """
    Uploads a real dataset file (base64-encoded CSV/JSON/Excel/Parquet),
    clears prior stale outputs, and runs the full 12-agent pipeline on it.
    """
    raw_name = os.path.basename(req.filename.strip())
    safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", raw_name)
    if not safe_name:
        raise HTTPException(status_code=400, detail="Invalid filename.")

    ext = os.path.splitext(safe_name)[1].lower()
    if ext not in {".csv", ".json", ".xlsx", ".xls", ".parquet"}:
        raise HTTPException(status_code=400, detail=f"Unsupported file format '{ext}'. Upload CSV, JSON, Excel, or Parquet.")

    try:
        file_bytes = base64.b64decode(req.content_base64)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid base64 file content.")

    if not file_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty.")

    _clear_previous_outputs(clear_raw=True)

    raw_dir = os.path.join(ROOT, "data/raw")
    os.makedirs(raw_dir, exist_ok=True)
    saved_path = os.path.join(raw_dir, safe_name)
    with open(saved_path, "wb") as f:
        f.write(file_bytes)

    rel_path = os.path.relpath(saved_path, ROOT).replace("\\", "/")
    return await _execute_pipeline(req.prompt or "Run full analytics pipeline.", rel_path, raw_name)


@app.post("/api/pipeline/run")
async def run_pipeline_endpoint(req: PipelineRunRequest):
    """
    Triggers the multi-agent LangGraph workflow on a specified existing dataset path.
    """
    full_path = req.dataset_path if os.path.isabs(req.dataset_path) else os.path.join(ROOT, req.dataset_path)
    if not os.path.exists(full_path):
        raise HTTPException(status_code=404, detail=f"Dataset '{req.dataset_path}' not found. Upload a dataset first.")

    _clear_previous_outputs(clear_raw=False)
    return await _execute_pipeline(
        req.prompt or "Run full analytics pipeline.",
        req.dataset_path,
        os.path.basename(full_path),
    )


@app.get("/api/data/results")
async def get_latest_results():
    """
    Returns full actual analytics results from the latest uploaded dataset run.
    """
    no_cache = {"Cache-Control": "no-store, no-cache, must-revalidate", "Pragma": "no-cache"}
    if not os.path.exists(LATEST_RESULTS_PATH):
        return JSONResponse(
            content={"has_data": False, "message": "No dataset uploaded yet. Upload a dataset to generate live analytics."},
            headers=no_cache,
        )
    with open(LATEST_RESULTS_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)
    return JSONResponse(content=data, headers=no_cache)


@app.get("/api/data/schema")
async def get_dataset_schema():
    """
    Returns actual column schema, types, row count, and dynamic starter SQL queries
    for the currently uploaded dataset.
    """
    no_cache = {"Cache-Control": "no-store, no-cache, must-revalidate", "Pragma": "no-cache"}
    dataset_path = _resolve_active_dataset_path()
    if not dataset_path:
        return JSONResponse(content={"has_data": False, "columns": [], "quick_queries": []}, headers=no_cache)

    df = pd.read_csv(dataset_path)
    columns = []
    num_cols: List[str] = []
    cat_cols: List[str] = []

    for col in df.columns:
        c_str = str(col)
        is_num = bool(pd.api.types.is_numeric_dtype(df[col]))
        if is_num:
            num_cols.append(c_str)
            sql_type = "INTEGER" if pd.api.types.is_integer_dtype(df[col]) else "REAL"
        else:
            cat_cols.append(c_str)
            sql_type = "TEXT"
        samples = [str(v) for v in df[col].dropna().head(2).tolist()]
        columns.append({
            "name": c_str,
            "type": sql_type,
            "kind": "numeric" if is_num else "categorical",
            "sample": ", ".join(samples),
        })

    # Build dynamic starter queries using actual columns
    quick_queries = [
        {
            "title": "Dataset Preview (Top 25 Rows)",
            "sql": "SELECT * FROM data_table LIMIT 25;",
            "description": "Inspect the first 25 cleaned records in data_table.",
        }
    ]
    if cat_cols and num_cols:
        g_col = cat_cols[0]
        m_col = next((c for c in num_cols if any(w in c.lower() for w in ["amount", "sales", "revenue", "price", "value", "total"])), num_cols[0])
        safe_alias = re.sub(r"[^A-Za-z0-9_]", "_", m_col)
        quick_queries.append({
            "title": f"{m_col} Breakdown by {g_col}",
            "sql": f'SELECT "{g_col}", SUM("{m_col}") AS Total_{safe_alias}, AVG("{m_col}") AS Avg_{safe_alias}, COUNT(*) AS Records\nFROM data_table\nGROUP BY "{g_col}"\nORDER BY Total_{safe_alias} DESC;',
            "description": f"Aggregates total and average {m_col} grouped by {g_col}.",
        })
    if num_cols:
        m_col = num_cols[0]
        quick_queries.append({
            "title": f"Top 10 Records by {m_col}",
            "sql": f'SELECT * FROM data_table\nORDER BY "{m_col}" DESC\nLIMIT 10;',
            "description": f"Extracts the highest-value records sorted by {m_col}.",
        })
    if cat_cols:
        g_col = cat_cols[-1]
        quick_queries.append({
            "title": f"Record Distribution by {g_col}",
            "sql": f'SELECT "{g_col}", COUNT(*) AS RecordCount\nFROM data_table\nGROUP BY "{g_col}"\nORDER BY RecordCount DESC;',
            "description": f"Counts occurrences across distinct values of {g_col}.",
        })

    dataset_name = os.path.basename(dataset_path)
    if os.path.exists(LATEST_RESULTS_PATH):
        try:
            with open(LATEST_RESULTS_PATH, "r", encoding="utf-8") as f:
                dataset_name = json.load(f).get("dataset_name", dataset_name)
        except Exception:
            pass

    return JSONResponse(
        content={
            "has_data": True,
            "table_name": "data_table",
            "dataset_name": dataset_name,
            "row_count": int(len(df)),
            "column_count": int(len(df.columns)),
            "columns": columns,
            "quick_queries": quick_queries,
        },
        headers=no_cache,
    )


@app.post("/api/query/translate")
async def translate_sql_endpoint(req: QueryRequest):
    """
    Translates natural language into SQL using the uploaded dataset's real schema.
    """
    dataset_path = _resolve_active_dataset_path(req.dataset_path)
    if not dataset_path:
        raise HTTPException(status_code=404, detail="No dataset uploaded yet. Upload a dataset first.")

    res = translate_nl_to_sql(req.query.strip(), dataset_path=dataset_path)
    return res


@app.post("/api/query/sql")
async def execute_nl_sql(req: QueryRequest):
    """
    Translates natural language (if not already SQL) and executes against the uploaded dataset with ReAct self-healing.
    """
    dataset_path = _resolve_active_dataset_path(req.dataset_path)
    if not dataset_path:
        raise HTTPException(status_code=404, detail="No dataset uploaded yet. Upload a dataset first.")

    raw_query = req.query.strip()
    upper = raw_query.upper()
    if upper.startswith("SELECT") or upper.startswith("WITH") or upper.startswith("PRAGMA"):
        sql = raw_query
    else:
        sql = translate_nl_to_sql(raw_query, dataset_path=dataset_path)["sql"]

    res = execute_query_safely(sql, dataset_path)
    if res.get("error"):
        raise HTTPException(status_code=400, detail=res["error"])
    return res


@app.get("/api/data/predictions")
async def get_predictions():
    """
    Returns the latest 90-day predictions and classification risk analysis from the uploaded dataset.
    """
    no_cache = {"Cache-Control": "no-store, no-cache, must-revalidate", "Pragma": "no-cache"}
    if os.path.exists(PREDICTIONS_PATH):
        with open(PREDICTIONS_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        data["has_data"] = True
        return JSONResponse(content=data, headers=no_cache)
    return JSONResponse(
        content={"has_data": False, "message": "No predictions generated yet. Upload a dataset first."},
        headers=no_cache,
    )


@app.get("/api/data/report", response_class=HTMLResponse)
async def get_report():
    """
    Serves the latest compiled HTML executive report for the uploaded dataset.
    """
    no_cache = {"Cache-Control": "no-store, no-cache, must-revalidate", "Pragma": "no-cache"}
    if os.path.exists(REPORT_PATH):
        with open(REPORT_PATH, "r", encoding="utf-8") as f:
            return HTMLResponse(content=f.read(), headers=no_cache)
    raise HTTPException(status_code=404, detail="No report generated yet. Upload a dataset first.")


@app.websocket("/ws/telemetry")
async def websocket_telemetry_endpoint(websocket: WebSocket):
    """
    WebSocket endpoint streaming real-time agent telemetry events to the client.
    """
    await manager.connect(websocket)
    try:
        await websocket.send_json({
            "type": "handshake",
            "message": "Connected to AnalytixAI Orchestrator Swarm Telemetry Stream",
            "fleet_size": 12,
            "status": "ready",
        })
        while True:
            data = await websocket.receive_text()
            if data.strip().lower() in {"ping", "heartbeat", ""}:
                await websocket.send_json({
                    "type": "heartbeat",
                    "received": data,
                })
                continue

            from backend.chatbot import chat_with_groq
            reply = await asyncio.to_thread(
                chat_with_groq,
                [{"role": "user", "content": data}],
                True,
            )
            await websocket.send_json({
                "type": "agent_event",
                "agent": "Strategy Advisor",
                "message": reply.get("content", ""),
                "model": reply.get("model"),
            })
    except WebSocketDisconnect:
        manager.disconnect(websocket)
    except Exception:
        manager.disconnect(websocket)


@app.post("/api/chat")
async def business_strategy_chat(req: ChatRequest):
    """Business Strategy AI Chatbot — Groq LLM with live uploaded dataset context."""
    from backend.chatbot import chat_with_groq
    msgs = [{"role": m.role, "content": m.content} for m in req.messages]
    result = await asyncio.to_thread(chat_with_groq, msgs, bool(req.include_data_context))
    return result


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("backend.server:app", host="0.0.0.0", port=8000, reload=True)
