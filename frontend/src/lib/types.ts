export type DatasetRecord = {
  id: string
  created_at?: string
  updated_at?: string
  filename: string
  storage_bucket: string
  storage_path: string
  row_count: number | null
  column_count: number | null
  columns: Array<{ name: string }> | null
  target_column: string | null
  dataset_hash: string | null
  status: string
}

export type UploadDatasetResponse =
  | {
      ok: true
      requestId?: string
      dataset: DatasetRecord
      profiling?: {
        status: 'pending' | 'running' | 'completed' | 'failed'
        error?: string | null
      }
      preview: {
        columns: string[]
        rows: Array<Record<string, unknown>>
      }
    }
  | {
      ok: false
      code?: string
      error: string
      requestId?: string
    }

export type AutoMLModelEntry = {
  model_id?: string
  model: string
  metrics: Record<string, number>
  cv_score?: number | null
  tuned?: boolean
  hyperparameters?: Record<string, unknown>
}

export type TopModelEntry = {
  rank: number
  model_id: string
  model: string
  score_key: string
  primary_score: number
  metrics: Record<string, number>
  cv_score?: number | null
  tuned: boolean
  hyperparameters?: Record<string, unknown>
  reason: string
}

export type ColumnType = 'numerical' | 'categorical' | 'text' | 'boolean' | 'datetime' | 'identifier'

export type ColumnDetectionInfo = {
  column_types: Record<string, ColumnType>
  transformations: Record<string, string>
  counts: Record<ColumnType, number>
  details?: Record<string, Record<string, unknown>>
  warnings?: string[]
}

export type AutoMLResult = {
  run_id?: string
  problem_type: 'classification' | 'regression'
  problem_type_source?: 'auto_detected' | 'user_override'
  target_column: string
  primary_metric?: string
  averaging_method?: string | null
  feature_names?: string[]
  numeric_features?: string[]
  categorical_features?: string[]
  feature_examples?: Record<string, unknown>
  feature_importance?: Array<{ feature: string; importance: number; percent: number }>
  feature_importance_source?: string
  column_detection?: ColumnDetectionInfo
  text_processing?: {
    has_text_columns: boolean
    selected_mode?: string | null
    embedding_model?: string | null
    embedding_batch_size?: number | null
    comparison?: {
      embeddings_cv_score?: number | null
      tfidf_cv_score?: number | null
      selected_mode?: string
    } | null
  }
  metrics: AutoMLModelEntry[]
  top_models?: TopModelEntry[]
  best_model: {
    model_id?: string
    name: string
    metrics: Record<string, number>
    score_key: string
    tuned?: boolean
  }
  optuna?: {
    tuned_model?: string
    n_trials?: number
    n_trials_requested?: number
    n_trials_completed?: number
    n_trials_failed?: number
    failed_trials?: Array<{ trial: number; error: string }>
    cv_folds?: number
    cv_scoring?: string
    best_params?: Record<string, unknown> | null
    best_value?: number | null
    status?: string
    error?: string
  }
  dataset_validation?: {
    original_rows: number
    usable_rows: number
    train_rows: number
    test_rows: number
    feature_count: number
    dropped_missing_target_rows: number
    duplicate_rows_removed: number
    dropped_all_null_columns: string[]
    actions: string[]
  }
  failed_models?: Array<{ model: string; error: string }>
  warnings?: string[]
}

export type DeployedModelInfo = {
  model_id: string
  run_id?: string
  model_name: string
  problem_type: 'classification' | 'regression'
  target_column: string
  feature_names: string[]
  numeric_features: string[]
  categorical_features: string[]
  feature_examples?: Record<string, unknown>
  metrics: Record<string, number>
  tuned?: boolean
  status: string
  mode: string
  deployed_at: string
}

export type PredictionResponse = {
  ok: boolean
  model_id: string
  model_name: string
  problem_type: string
  target_column: string
  count: number
  predictions: Array<string | number>
  probabilities?: Array<Record<string, number>> | null
}

export type CorrMethod = 'pearson' | 'spearman' | 'cramers_v' | 'mixed'

export type DataQualityIssue = {
  issue_name: string
  column: string
  affected_rows: number
  affected_pct: number
  severity: 'low' | 'medium' | 'high'
  category: 'anomaly' | 'quality_issue'
  suggested_solution: string
}

export type NumericBoxStats = {
  count: number
  mean: number
  median: number
  std: number
  min: number
  q25: number
  q75: number
  max: number
  iqr: number
  outliers_count: number
  outlier_pct: number
}

export type NumericComparisonItem = {
  column: string
  real: NumericBoxStats
  synthetic: NumericBoxStats
  ks_stat: number
  ks_pvalue: number
  wasserstein_distance: number
  distribution_similarity_pct: number
  histogram: Array<{ label: string; real_pct: number; synthetic_pct: number }>
  kde: Array<{ x: number; real_density: number; synthetic_density: number }>
}

export type CategoricalComparisonItem = {
  column: string
  real_unique: number
  synthetic_unique: number
  js_divergence: number
  missing_in_synthetic: string[]
  new_in_synthetic: string[]
  bars: Array<{
    category: string
    real_count: number
    synthetic_count: number
    real_pct: number
    synthetic_pct: number
  }>
}

export type StructuredInsight = {
  observation: string
  evidence: string
  why_it_matters: string
  recommended_action: string
  severity: 'info' | 'warning' | 'critical'
  category: string
}

export type ComprehensiveAnalyticsResponse = {
  ok: boolean
  datasetId?: string | null
  dataset?: { id: string; filename: string; target_column?: string | null }
  data_source: 'real' | 'synthetic'
  has_synthetic: boolean
  sampled?: boolean
  sample_rows?: number
  models?: {
    best_model?: { name?: string }
    target_column?: string
    feature_importance?: Array<{ feature: string; importance: number; percent: number }>
    feature_importance_source?: string
  } | null
  overview?: {
    dataset_name: string
    rows: number
    columns: number
    type_counts: Record<string, number>
    missing_values_total: number
    missing_rate: number
    missing_pct: number
    duplicate_rows: number
    duplicate_rate: number
    duplicate_pct: number
    memory_bytes: number
    memory_mb: number
    quality_score?: number | null
    columns_meta: Array<{
      name: string
      type: ColumnType
      dtype: string
      missing_count: number
      missing_pct: number
      unique_count: number
    }>
  }
  quality_analysis?: {
    quality_score?: number | null
    missing_by_column: Array<{ column: string; missing_count: number; missing_pct: number }>
    completeness_by_column: Array<{ column: string; completeness_pct: number; type: string }>
    duplicate_summary: {
      unique_rows: number
      duplicate_rows: number
      unique_pct: number
      duplicate_pct: number
    }
    outlier_distribution: Array<{
      column: string
      outlier_count: number
      outlier_pct: number
      q1: number
      q3: number
      iqr: number
      lower_fence: number
      upper_fence: number
    }>
    data_type_distribution: Array<{ type: string; count: number }>
    constant_columns: string[]
    high_cardinality_columns: Array<{ column: string; n_unique: number }>
    issues: DataQualityIssue[]
  }
  real_vs_synthetic?: {
    available: boolean
    validation?: {
      similarity_score?: number
      components?: {
        numeric_distribution?: number
        categorical_distribution?: number
        correlation_similarity?: number
      }
      privacy_note?: string
    }
    numeric_comparisons?: NumericComparisonItem[]
    categorical_comparisons?: CategoricalComparisonItem[]
    metric_explanations?: Record<string, string>
  }
  distribution_explorer?: {
    available: boolean
    data_source: 'real' | 'synthetic'
    selected_column?: string
    feature_type_filter?: string
    columns: Array<{ name: string; type: ColumnType }>
    detail?: {
      column: string
      feature_type: ColumnType
      total_rows: number
      missing_count: number
      missing_pct: number
      empty?: boolean
      numeric?: {
        stats: NumericBoxStats
        histogram: Array<{ label: string; mid: number; count: number }>
        kde: Array<{ x: number; density: number }>
      }
      categorical?: {
        n_unique: number
        top_categories: Array<{ value: string; count: number; pct: number }>
        rare_categories: Array<{ value: string; count: number; pct: number }>
      }
      text?: {
        avg_length: number
        min_length: number
        max_length: number
        empty_count: number
        empty_pct: number
        length_histogram: Array<{ label: string; count: number }>
        top_terms: Array<{ term: string; count: number }>
      }
      datetime?: {
        min_date: string
        max_date: string
        valid_count: number
        timeline: Array<{ period: string; count: number }>
        by_weekday: Array<{ day: string; count: number }>
      }
    }
  }
  correlation?: {
    method: CorrMethod
    labels: string[]
    matrix: number[][]
    top_positive: Array<{ feature_a: string; feature_b: string; score: number }>
    top_negative: Array<{ feature_a: string; feature_b: string; score: number }>
    strong_associations: Array<{ feature_a: string; feature_b: string; score: number }>
    warnings: string[]
    signed: boolean
  }
  synthetic_quality?: {
    available: boolean
    statistical_fidelity?: {
      similarity_score?: number | null
      correlation_similarity?: number | null
      mean_ks_statistic?: number | null
      mean_js_divergence?: number | null
      mean_absolute_mean_shift?: number | null
    }
    structural_validity?: {
      columns_match?: boolean
      missing_columns?: string[]
      extra_columns?: string[]
      real_missing_rate?: number | null
      synthetic_missing_rate?: number | null
      out_of_range_violations?: number
      out_of_range_columns?: Record<string, number>
      columns_with_unseen_categories?: number
    }
    ml_utility_tstr?: {
      available: boolean
      reason?: string
      target_column?: string
      task_type?: string
      metric_name?: string
      real_baseline_score?: number
      tstr_score?: number
      utility_ratio?: number | null
      explanation?: string
    }
    privacy_diagnostics?: {
      exact_row_overlap: number
      exact_overlap_rate: number
      real_duplicate_rate: number
      synthetic_duplicate_rate: number
      dcr?: {
        available: boolean
        p5_dcr?: number
        median_dcr?: number
        mean_dcr?: number
        near_duplicate_count?: number
        near_duplicate_pct?: number
        evaluated_rows?: number
      }
      disclaimer: string
    }
  }
  structured_insights?: StructuredInsight[]
  date_filter?: {
    applied: boolean
    column?: string
    rows_before?: number
    rows_after?: number
    reason?: string
  }
}

export type IntelligenceSeverity = 'Low' | 'Medium' | 'High' | 'Critical'

export type IntelligenceInsight = {
  id: string
  category:
    | 'Data Quality'
    | 'Statistical Patterns'
    | 'Relationships'
    | 'Anomalies'
    | 'Feature Quality'
    | 'Synthetic Data Quality'
  title: string
  explanation: string
  evidence: string
  severity: IntelligenceSeverity
  affected_columns: string[]
  suggested_action: string
}

export type IntelligenceRecommendation = {
  id: string
  problem_identified: string
  why_it_matters: string
  suggested_action: string
  expected_benefit: string
  implementation_risk: string
  priority: IntelligenceSeverity
  affected_columns: string[]
}

export type DatasetIntelligenceResponse = {
  ok: boolean
  datasetId?: string | null
  dataset?: { id: string; filename: string; target_column?: string | null }
  dataset_hash?: string
  has_synthetic?: boolean
  reviewedIds?: string[]
  savedRecommendationIds?: string[]
  overview?: ComprehensiveAnalyticsResponse['overview']
  column_types?: Record<string, ColumnType>
  statistical_properties?: {
    numerical: Array<{
      column: string
      mean: number
      median: number
      std: number
      q25: number
      q75: number
      skewness: number
      pattern: string
    }>
    categorical: Array<{ column: string; n_unique: number; top_value: string | null; top_pct: number }>
    text: Array<{ column: string; avg_length: number; empty_pct: number; repeated_pct: number }>
  }
  anomalies?: {
    summary: {
      total_anomalous_rows: number
      multivariate_outliers_count: number
      iqr_outlier_columns: number
      zscore_outlier_columns: number
      rare_category_columns: number
      duplicate_rows: number
      invalid_value_columns: number
      sampled: boolean
      sample_rows: number
    }
    column_anomalies: Array<{
      method: string
      column: string
      affected_rows: number
      affected_pct: number
      severity: IntelligenceSeverity
      why_flagged: string
      sample_values: Array<string | number>
      sample_row_indices: number[]
    }>
    flagged_records: Array<{
      row_index: number
      reasons: string[]
      values: Record<string, unknown>
    }>
  }
  patterns?: {
    segment_comparisons: Array<{ statement: string; relative_diff_pct: number }>
    datetime_trends: Array<{ column: string; statement: string }>
    redundant_pairs: Array<{ feature_a: string; feature_b: string; score: number }>
    strong_correlations: Array<{ feature_a: string; feature_b: string; score: number }>
  }
  insights?: IntelligenceInsight[]
  recommendations?: IntelligenceRecommendation[]
  synthetic_intelligence?: {
    available: boolean
    validation?: { similarity_score?: number }
    evaluation?: ComprehensiveAnalyticsResponse['synthetic_quality'] | null
    limitations: string
  }
  ai_explanation?: {
    provider: string
    executive_summary: string
    key_takeaways: string[]
    ml_readiness_assessment: string
  }
}

export type DatasetAssistantReply = {
  ok: boolean
  answer: string
  facts: string[]
  suggestions: string[]
  clarification_needed: boolean
}

