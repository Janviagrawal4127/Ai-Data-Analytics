import os
import re
import pandas as pd
from typing import Dict, Any, Optional, List
from backend.state import GraphState


def build_dynamic_schema_info(dataset_path: Optional[str] = None) -> str:
    """
    Inspects the active CSV file to construct an accurate SQLite schema prompt
    for Vectorless RAG, rather than hardcoding sample column names.
    """
    if dataset_path and os.path.exists(dataset_path):
        try:
            df = pd.read_csv(dataset_path, nrows=5)
            lines = ["Table name: data_table", "Columns:"]
            for col in df.columns:
                dtype = str(df[col].dtype)
                sql_type = "REAL/INTEGER" if pd.api.types.is_numeric_dtype(df[col]) else "TEXT"
                samples = [str(v) for v in df[col].dropna().head(2).tolist()]
                sample_str = f" (examples: {', '.join(samples)})" if samples else ""
                lines.append(f'- "{col}": {sql_type} [{dtype}]{sample_str}')
            return "\n".join(lines)
        except Exception:
            pass
    return "Table name: data_table\nColumns: inspect dynamically using SELECT * FROM data_table LIMIT 5"


def _pick_col(cols: List[str], keywords: List[str]) -> Optional[str]:
    for kw in keywords:
        for c in cols:
            if kw in c.lower():
                return c
    return None


def run_rule_based_fallback(user_query: str, dataset_path: Optional[str] = None) -> str:
    q = user_query.lower()

    # If a real dataset exists, adapt SQL to its actual columns
    if dataset_path and os.path.exists(dataset_path):
        try:
            df = pd.read_csv(dataset_path, nrows=20)
            cols = [str(c) for c in df.columns]
            num_cols = [str(c) for c in df.select_dtypes(include=["number"]).columns]
            cat_cols = [str(c) for c in df.select_dtypes(exclude=["number"]).columns]

            # Find any column explicitly mentioned in the query
            mentioned_num = next((c for c in num_cols if c.lower() in q), None)
            mentioned_cat = next((c for c in cat_cols if c.lower() in q), None)

            amount_col = mentioned_num or _pick_col(num_cols, ["amount", "sales", "revenue", "price", "total", "value", "profit", "score"]) or (num_cols[0] if num_cols else None)
            group_col = mentioned_cat or _pick_col(cat_cols, ["region", "category", "segment", "type", "department", "country", "status"]) or (cat_cols[0] if cat_cols else None)
            churn_col = _pick_col(cols, ["churn", "attrition", "target", "label"])
            id_col = _pick_col(cols, ["customerid", "customer_id", "id"]) or cols[0]

            if ("count" in q or "how many" in q) and group_col and ("by " in q or "per " in q):
                return f'SELECT "{group_col}", COUNT(*) AS RecordCount FROM data_table GROUP BY "{group_col}" ORDER BY RecordCount DESC'
            if "count" in q or "how many" in q:
                return f'SELECT COUNT(*) AS TotalRecords FROM data_table'
            if ("churn" in q or "attrition" in q) and churn_col:
                if "rate" in q or "percentage" in q:
                    return f'SELECT AVG("{churn_col}") * 100 AS ChurnRatePercentage FROM data_table'
                if group_col and ("by " in q or "per " in q):
                    return f'SELECT "{group_col}", AVG("{churn_col}") * 100 AS ChurnRatePercentage FROM data_table GROUP BY "{group_col}"'
                return f'SELECT * FROM data_table WHERE "{churn_col}" = 1 LIMIT 20'
            if ("average" in q or "avg" in q or "mean" in q) and amount_col:
                if group_col and ("by " in q or "per " in q):
                    return f'SELECT "{group_col}", AVG("{amount_col}") AS AverageValue FROM data_table GROUP BY "{group_col}" ORDER BY AverageValue DESC'
                return f'SELECT AVG("{amount_col}") AS AverageValue FROM data_table'
            if ("sum" in q or "total" in q or "revenue" in q or "sales" in q) and amount_col:
                if group_col and ("by " in q or "per " in q):
                    return f'SELECT "{group_col}", SUM("{amount_col}") AS TotalValue, COUNT(*) AS Records FROM data_table GROUP BY "{group_col}" ORDER BY TotalValue DESC'
                return f'SELECT SUM("{amount_col}") AS TotalValue FROM data_table'
            if ("top" in q or "highest" in q or "best" in q) and amount_col:
                return f'SELECT * FROM data_table ORDER BY "{amount_col}" DESC LIMIT 10'
            if group_col and amount_col:
                return f'SELECT "{group_col}", SUM("{amount_col}") AS TotalValue, AVG("{amount_col}") AS AvgValue, COUNT(*) AS Records FROM data_table GROUP BY "{group_col}" ORDER BY TotalValue DESC LIMIT 20'
            return "SELECT * FROM data_table LIMIT 20"
        except Exception:
            pass

    # Generic fallback when no dataset path is provided (e.g. unit tests)
    sql = "SELECT * FROM data_table LIMIT 10"
    if "total sales" in q or "revenue" in q or "sum of sales" in q:
        if "by region" in q:
            sql = "SELECT Region, SUM(Amount) AS TotalSales FROM data_table GROUP BY Region ORDER BY TotalSales DESC"
        elif "by category" in q or "by product category" in q:
            sql = "SELECT ProductCategory, SUM(Amount) AS TotalSales FROM data_table GROUP BY ProductCategory ORDER BY TotalSales DESC"
        else:
            sql = "SELECT SUM(Amount) AS TotalSales FROM data_table"
    elif "average order value" in q or "aov" in q or "average sales" in q:
        if "by region" in q:
            sql = "SELECT Region, AVG(Amount) AS AverageSales FROM data_table GROUP BY Region ORDER BY AverageSales DESC"
        elif "by category" in q or "by product category" in q:
            sql = "SELECT ProductCategory, AVG(Amount) AS AverageSales FROM data_table GROUP BY ProductCategory ORDER BY AverageSales DESC"
        else:
            sql = "SELECT AVG(Amount) AS AverageSales FROM data_table"
    elif "churn" in q or "attrition" in q:
        if "rate" in q or "percentage" in q:
            sql = "SELECT AVG(Churn) * 100 AS ChurnRatePercentage FROM data_table"
        elif "by region" in q:
            sql = "SELECT Region, AVG(Churn) * 100 AS ChurnRatePercentage FROM data_table GROUP BY Region"
        else:
            sql = "SELECT CustomerID, Churn, LTV FROM data_table WHERE Churn = 1"
    elif "ltv" in q or "lifetime value" in q:
        if "average" in q:
            sql = "SELECT AVG(LTV) AS AverageLTV FROM data_table"
        else:
            sql = "SELECT CustomerID, LTV, CAC FROM data_table ORDER BY LTV DESC LIMIT 10"
    elif "top customers" in q or "best customers" in q:
        sql = "SELECT CustomerID, LTV, Amount FROM data_table ORDER BY LTV DESC LIMIT 5"
    elif "highest margin" in q or "profit margin" in q:
        sql = "SELECT ProductCategory, AVG(Margin) AS AverageMargin FROM data_table GROUP BY ProductCategory ORDER BY AverageMargin DESC"
    elif "count" in q or "how many customers" in q:
        sql = "SELECT COUNT(DISTINCT CustomerID) AS TotalCustomers FROM data_table"
    return sql


from backend.groq_client import create_groq_chat_completion, get_groq_api_key


def translate_nl_to_sql(user_query: str, dataset_path: Optional[str] = None) -> Dict[str, Any]:
    """
    Translates natural language business queries into SQLite SQL using Groq LLM
    with dynamic schema injection, falling back to schema-aware rules if unavailable.
    """
    api_key = get_groq_api_key()

    sql = None
    method = "rule_based"
    if api_key:
        try:
            schema_info = build_dynamic_schema_info(dataset_path)

            system_prompt = (
                "You are an expert SQL translator. Translate natural language business queries "
                "into a valid, read-only SQLite SELECT query on the table 'data_table'.\n\n"
                f"Table Schema:\n{schema_info}\n\n"
                "Constraints:\n"
                "1. Only return raw SQL code. DO NOT wrap in markdown blocks (```sql or ```). No explanations.\n"
                "2. Always query the table 'data_table'.\n"
                "3. Quote column names with double quotes if they contain spaces or special characters.\n"
                "4. Ensure valid SQLite syntax."
            )

            completion = create_groq_chat_completion(
                messages=[
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_query},
                ],
                temperature=0.0,
                max_tokens=1024,
            )

            sql = completion["content"].strip()
            sql = sql.replace("```sql", "").replace("```", "").strip()
            sql = re.sub(r"\s+", " ", sql)
            method = f"groq ({completion['model']})"
        except Exception as e:
            print(f"Groq API call failed: {str(e)}. Falling back to rule-based parsing.")

    if not sql:
        sql = run_rule_based_fallback(user_query, dataset_path=dataset_path)
        method = "rule_based"

    return {"sql": sql, "method": method}


def nl_query_node(state: GraphState) -> Dict[str, Any]:
    """
    NL Query Agent (💬): Translates conversational business queries into SQL.
    """
    print("\n--- [NL Query Agent] ---")
    messages = state.get("messages", [])
    dataset_path = state.get("cleaned_dataset_path") or state.get("active_dataset_path")

    if not messages:
        print("No input message found. Defaulting SQL query.")
        return {
            "sql_query": "SELECT * FROM data_table LIMIT 10",
            "completed_steps": list(state.get("completed_steps", [])) + ["nl_query"],
        }

    user_query = messages[-1].content
    print(f"Translating user query to SQL: '{user_query}'")
    res = translate_nl_to_sql(user_query, dataset_path=dataset_path)
    sql = res["sql"]
    print(f"Generated SQL ({res['method']}): {sql}")

    completed = list(state.get("completed_steps", []))
    if "nl_query" not in completed:
        completed.append("nl_query")

    return {
        "sql_query": sql,
        "completed_steps": completed,
    }
