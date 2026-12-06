export function getApiBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, "");
}

export function getWsTelemetryUrl(): string {
  if (process.env.NEXT_PUBLIC_WS_URL) return process.env.NEXT_PUBLIC_WS_URL;
  const apiUrl = getApiBaseUrl();
  const wsBase = apiUrl.replace(/^http:\/\//, "ws://").replace(/^https:\/\//, "wss://");
  return `${wsBase}/ws/telemetry`;
}

export interface ColumnProfile {
  name: string;
  dtype: string;
  kind: "numeric" | "categorical" | "datetime" | "id";
  missing_count: number;
  missing_pct: number;
  unique_count: number;
  unique_pct: number;
  mean?: number | null;
  min?: number | null;
  max?: number | null;
  std?: number | null;
  distribution: Array<{ label: string; count: number; pct: number }>;
}

export interface CleaningAudit {
  removed_duplicates: number;
  imputed_missing: Record<string, number>;
  capped_outliers: Record<string, number>;
  rows_before: number;
  rows_after: number;
}

export interface RawProfile {
  source_filename: string;
  row_count: number;
  column_count: number;
  total_missing_cells: number;
  missing_pct: number;
  memory_bytes: number;
}

export interface EdaStats {
  row_count?: number;
  column_count?: number;
  numerical_columns?: string[];
  categorical_columns?: string[];
  memory_bytes?: number;
  raw_profile?: RawProfile;
  cleaning_audit?: CleaningAudit;
  descriptive_stats?: Record<string, Record<string, number | null>>;
  correlation_matrix?: Record<string, Record<string, number>>;
  categorical_summaries?: Record<string, Record<string, number>>;
  column_profiles?: ColumnProfile[];
}

export interface ChartSpec {
  type: "line" | "bar" | "pie" | "scatter" | "area";
  title: string;
  xKey: string;
  yKey: string;
  data: Array<Record<string, string | number | null>>;
}

export interface InsightItem {
  type: "opportunity" | "risk";
  title: string;
  category?: string;
  description: string;
  metric_impact: string;
  metric_value?: string;
  confidence: string;
}

export interface RecommendationItem {
  action_item: string;
  description: string;
  roi: string;
  timeframe: string;
  effort: string;
  linked_insight?: string;
}

export interface ForecastSummary {
  target_column: string;
  date_column: string;
  total_90d: number;
  avg_daily_forecast: number;
  recent_avg_daily: number;
  growth_pct: number;
  weekly_trajectory: Array<{ label: string; value: number }>;
  model_metrics: {
    algorithm: string;
    r2: number;
    mae: number;
    rmse: number;
    slope_per_day: number;
    train_rows: number;
    test_rows: number;
    total_periods: number;
  };
}

export interface ChurnRiskCustomer {
  customer_id: string;
  churn_probability: number;
  segment: string;
  ltv?: number | null;
  cac?: number | null;
  margin?: number | null;
  key_metrics?: Record<string, number>;
}

export interface ChurnRiskAnalysis {
  target_column: string;
  entity_column: string;
  feature_columns: string[];
  positive_rate_pct: number;
  positive_count: number;
  total_records: number;
  critical_risk_count: number;
  model_metrics: {
    algorithm: string;
    accuracy: number | null;
    f1_score: number | null;
    roc_auc: number | null;
    train_rows: number;
    test_rows: number;
  };
  feature_importances: Record<string, number>;
  high_risk_customers: ChurnRiskCustomer[];
}

export interface PredictionData {
  has_data?: boolean;
  dataset_rows?: number;
  forecast_available?: boolean;
  forecast_reason?: string;
  revenue_forecast_90d?: Array<{ date: string; predicted_sales: number }>;
  forecast_summary?: ForecastSummary;
  classification_available?: boolean;
  classification_reason?: string;
  churn_risk_customers?: ChurnRiskCustomer[];
  churn_risk_analysis?: ChurnRiskAnalysis;
}

export interface PipelineResults {
  has_data: boolean;
  message?: string;
  dataset_name?: string;
  dataset_path?: string;
  cleaned_dataset_path?: string;
  preprocessed_dataset_path?: string;
  processed_at?: string;
  completed_steps?: string[];
  numerical_columns?: string[];
  categorical_columns?: string[];
  eda_stats?: EdaStats;
  chart_specs?: ChartSpec[];
  insights?: InsightItem[];
  recommendations?: RecommendationItem[];
  predictions?: PredictionData;
  report_path?: string;
  dataset_rows?: Array<Record<string, string | number | boolean | null>>;
}

export interface SchemaResponse {
  has_data: boolean;
  table_name?: string;
  dataset_name?: string;
  row_count?: number;
  column_count?: number;
  columns: Array<{ name: string; type: string; kind: string; sample: string }>;
  quick_queries: Array<{ title: string; sql: string; description: string }>;
}

export async function fetchLatestResults(): Promise<PipelineResults> {
  const res = await fetch(`${getApiBaseUrl()}/api/data/results`, {
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch results (${res.status})`);
  }
  return res.json();
}

export async function fetchPredictionsData(): Promise<PredictionData> {
  const res = await fetch(`${getApiBaseUrl()}/api/data/predictions`, {
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch predictions (${res.status})`);
  }
  return res.json();
}

export async function fetchDatasetSchema(): Promise<SchemaResponse> {
  const res = await fetch(`${getApiBaseUrl()}/api/data/schema`, {
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch schema (${res.status})`);
  }
  return res.json();
}
