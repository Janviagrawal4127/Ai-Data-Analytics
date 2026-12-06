import os
import re
import time
import math
import sqlite3
import pandas as pd
from typing import Dict, Any, Optional, List
from backend.state import GraphState
from backend.nl_query import build_dynamic_schema_info


def _sanitize_rows(df: pd.DataFrame) -> List[Dict[str, Any]]:
    records = df.to_dict(orient="records")
    clean_records: List[Dict[str, Any]] = []
    for row in records:
        clean_row: Dict[str, Any] = {}
        for k, v in row.items():
            if isinstance(v, float) and (math.isnan(v) or math.isinf(v)):
                clean_row[str(k)] = None
            elif pd.isna(v):
                clean_row[str(k)] = None
            else:
                clean_row[str(k)] = v
        clean_records.append(clean_row)
    return clean_records


def _is_safe_readonly_sql(query: str) -> bool:
    stripped = query.strip().lstrip(";").strip()
    upper = stripped.upper()
    if not (upper.startswith("SELECT") or upper.startswith("WITH") or upper.startswith("PRAGMA")):
        return False
    forbidden = ["DROP ", "DELETE ", "UPDATE ", "INSERT ", "ALTER ", "TRUNCATE ", "ATTACH ", "DETACH "]
    return not any(tok in upper for tok in forbidden)


from backend.groq_client import create_groq_chat_completion, get_groq_api_key


def self_heal_sql_query(failed_query: str, error_message: str, dataset_path: Optional[str] = None) -> str:
    """
    Calls Groq LLM to debug and correct a failed SQL query
    using the real uploaded dataset schema.
    """
    api_key = get_groq_api_key()
    if not api_key:
        print("No Groq API key available for SQL self-healing.")
        return failed_query

    schema_info = build_dynamic_schema_info(dataset_path)

    system_prompt = (
        "You are an expert SQL debugging assistant. A SQL query executed on SQLite/PostgreSQL failed.\n"
        "Analyze the SQL query, the database table schema, and the error message below, "
        "and produce a corrected, valid read-only SELECT SQL statement.\n\n"
        f"Table Schema:\n{schema_info}\n\n"
        "Constraints:\n"
        "1. Only return raw SQL code. DO NOT wrap in markdown blocks (```sql or ```). No explanations.\n"
        "2. Ensure you query the table 'data_table'.\n"
        "3. Keep the user's original query intent while fixing syntax or column names."
    )

    user_message = (
        f"Failed SQL Query: {failed_query}\n"
        f"Database Error: {error_message}"
    )

    try:
        print("Executing ReAct debugging step: sending failed query & error trace to Groq...")
        completion = create_groq_chat_completion(
            messages=[
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_message},
            ],
            temperature=0.0,
            max_tokens=1024,
        )

        corrected_sql = completion["content"].strip()
        corrected_sql = corrected_sql.replace("```sql", "").replace("```", "").strip()
        corrected_sql = re.sub(r"\s+", " ", corrected_sql)
        print(f"ReAct Observation: Query corrected to: {corrected_sql}")
        return corrected_sql
    except Exception as e:
        print(f"Failed to call Groq self-healing: {str(e)}")
        return failed_query


def sql_agent_node(state: GraphState) -> Dict[str, Any]:
    """
    SQL Agent (🗃️): Connects to Supabase to run SQL statements if configured,
    or loads the active dataset into an in-memory SQLite table ('data_table')
    and executes with a ReAct self-healing loop.
    """
    print("\n--- [SQL Agent] ---")
    dataset_path = state.get("cleaned_dataset_path") or state.get("active_dataset_path")
    sql_query = state.get("sql_query")

    if not sql_query:
        print("Error: No SQL query to execute.")
        return {"error": "SQL Agent failed: No query specified."}

    if not _is_safe_readonly_sql(sql_query):
        return {"error": "Security Guard: Only read-only SELECT / WITH queries are permitted."}

    print(f"Initial Target SQL Query: {sql_query}")

    supabase_url = os.getenv("SUPABASE_URL")
    supabase_key = os.getenv("SUPABASE_KEY") or os.getenv("SUPABASE_SERVICE_ROLE_KEY")

    max_retries = 3
    current_query = sql_query
    healed = False
    t0 = time.perf_counter()

    # 1. Attempt Supabase RPC if configured
    if supabase_url and supabase_key:
        print("Supabase credentials detected. Attempting database execution...")
        for attempt in range(max_retries):
            try:
                from supabase import create_client, Client
                supabase: Client = create_client(supabase_url.strip(), supabase_key.strip())
                response = supabase.rpc("execute_raw_sql", {"query_text": current_query}).execute()
                results = response.data
                if results is None:
                    raise ValueError("RPC execution returned empty/null data.")

                result_df = pd.DataFrame(results)
                os.makedirs("data/outputs", exist_ok=True)
                result_path = "data/outputs/sql_result.csv"
                result_df.to_csv(result_path, index=False)

                elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
                completed = list(state.get("completed_steps", []))
                if "sql_agent" not in completed:
                    completed.append("sql_agent")

                return {
                    "sql_query": current_query,
                    "sql_result_path": result_path,
                    "columns": [str(c) for c in result_df.columns],
                    "rows": _sanitize_rows(result_df.head(500)),
                    "row_count": int(len(result_df)),
                    "execution_time_ms": elapsed_ms,
                    "healed": healed,
                    "attempts": attempt + 1,
                    "provider": "supabase",
                    "completed_steps": completed,
                }
            except Exception as e:
                print(f"Supabase Execution Failed: {str(e)}")
                if attempt < max_retries - 1:
                    healed_query = self_heal_sql_query(current_query, str(e), dataset_path=dataset_path)
                    if healed_query != current_query:
                        healed = True
                    current_query = healed_query
                else:
                    print("Max retries reached on Supabase. Transitioning to local SQLite execution.")
                    break

    # 2. Local SQLite Execution
    if not dataset_path or not os.path.exists(dataset_path):
        print("Error: No local dataset path available for execution.")
        return {"error": "SQL Agent failed: No dataset uploaded yet."}

    print(f"Executing query on local SQLite database (dataset: {dataset_path})...")
    for attempt in range(max_retries):
        try:
            df = pd.read_csv(dataset_path)
            conn = sqlite3.connect(":memory:")
            df.to_sql("data_table", conn, index=False, if_exists="replace")
            result_df = pd.read_sql_query(current_query, conn)
            conn.close()

            os.makedirs("data/outputs", exist_ok=True)
            result_path = "data/outputs/sql_result.csv"
            result_df.to_csv(result_path, index=False)

            elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
            completed = list(state.get("completed_steps", []))
            if "sql_agent" not in completed:
                completed.append("sql_agent")

            return {
                "sql_query": current_query,
                "sql_result_path": result_path,
                "columns": [str(c) for c in result_df.columns],
                "rows": _sanitize_rows(result_df.head(500)),
                "row_count": int(len(result_df)),
                "execution_time_ms": elapsed_ms,
                "healed": healed,
                "attempts": attempt + 1,
                "provider": "sqlite",
                "completed_steps": completed,
            }
        except Exception as e:
            print(f"SQLite Execution Failed: {str(e)}")
            if attempt < max_retries - 1:
                healed_query = self_heal_sql_query(current_query, str(e), dataset_path=dataset_path)
                if healed_query != current_query:
                    healed = True
                current_query = healed_query
            else:
                return {"error": f"SQL Agent failed after {max_retries} attempts. Last error: {str(e)}"}


def execute_query_safely(query: str, dataset_path: str = "data/cleaned_data.csv") -> Dict[str, Any]:
    """
    Helper function to safely execute a SQL query via the self-healing SQL Agent.
    """
    state = {
        "sql_query": query,
        "active_dataset_path": dataset_path,
        "cleaned_dataset_path": dataset_path,
        "completed_steps": [],
    }
    return sql_agent_node(state)
