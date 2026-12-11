from __future__ import annotations

import hashlib
import json
import os
import re
import threading
import urllib.request
from collections import OrderedDict
from typing import Any

import numpy as np
import pandas as pd

from app.modules.advanced_analytics import (
    _compute_correlation,
    _compute_data_quality,
    _compute_overview,
    _compute_real_vs_synthetic,
    _compute_synthetic_quality_eval,
)
from app.modules.anomaly_detector import detect_anomalies
from app.modules.column_detector import ColumnDetectionResult, detect_column_types
from app.modules.io_utils import read_csv_bytes
from app.modules.quality import dataset_quality_score

_INTEL_CACHE_LOCK = threading.Lock()
_INTEL_CACHE: OrderedDict[tuple[str, str, str], dict[str, Any]] = OrderedDict()
_MAX_INTEL_CACHE = 20


def _stable_id(prefix: str, *parts: str) -> str:
    raw = "|".join(parts)
    return f"{prefix}_{hashlib.sha1(raw.encode('utf-8')).hexdigest()[:12]}"


def _sha256(data: bytes | None) -> str:
    return hashlib.sha256(data).hexdigest() if data else ""


def _cache_get(key: tuple[str, str, str]) -> dict[str, Any] | None:
    with _INTEL_CACHE_LOCK:
        v = _INTEL_CACHE.get(key)
        if v is not None:
            _INTEL_CACHE.move_to_end(key)
        return v


def _cache_set(key: tuple[str, str, str], val: dict[str, Any]) -> None:
    with _INTEL_CACHE_LOCK:
        _INTEL_CACHE[key] = val
        _INTEL_CACHE.move_to_end(key)
        while len(_INTEL_CACHE) > _MAX_INTEL_CACHE:
            _INTEL_CACHE.popitem(last=False)


def _compute_statistical_properties(df: pd.DataFrame, detection: ColumnDetectionResult) -> dict[str, Any]:
    num_stats: list[dict[str, Any]] = []
    cat_stats: list[dict[str, Any]] = []
    text_stats: list[dict[str, Any]] = []

    for col in df.columns:
        c = str(col)
        ctype = detection.column_types.get(c, "categorical")
        if ctype == "numerical":
            s = pd.to_numeric(df[c], errors="coerce").replace([np.inf, -np.inf], np.nan).dropna()
            if len(s) == 0:
                continue
            skew = float(s.skew()) if len(s) >= 8 else 0.0
            if not np.isfinite(skew):
                skew = 0.0
            pattern = (
                "positively skewed"
                if skew >= 0.75
                else ("negatively skewed" if skew <= -0.75 else "approximately symmetric")
            )
            num_stats.append(
                {
                    "column": c,
                    "mean": round(float(s.mean()), 4),
                    "median": round(float(s.median()), 4),
                    "std": round(float(s.std(ddof=1)) if len(s) > 1 else 0.0, 4),
                    "q25": round(float(s.quantile(0.25)), 4),
                    "q75": round(float(s.quantile(0.75)), 4),
                    "skewness": round(skew, 3),
                    "pattern": pattern,
                }
            )
        elif ctype in ("categorical", "boolean"):
            s = df[c].dropna().astype(str).str.strip()
            vc = s.value_counts()
            top_val = str(vc.index[0]) if len(vc) else None
            top_pct = round((int(vc.iloc[0]) / max(1, len(s))) * 100.0, 2) if len(vc) else 0.0
            cat_stats.append(
                {
                    "column": c,
                    "n_unique": int(len(vc)),
                    "top_value": top_val,
                    "top_pct": top_pct,
                }
            )
        elif ctype == "text":
            s = df[c].fillna("").astype(str)
            lengths = s.str.len()
            empty_pct = round(float((s.str.strip() == "").mean() * 100.0), 2) if len(s) else 0.0
            avg_len = round(float(lengths.mean()), 1) if len(s) else 0.0
            dup_rate = round(float((1.0 - (s.nunique() / max(1, len(s)))) * 100.0), 2) if len(s) else 0.0
            text_stats.append(
                {
                    "column": c,
                    "avg_length": avg_len,
                    "empty_pct": empty_pct,
                    "repeated_pct": dup_rate,
                }
            )

    return {
        "numerical": num_stats[:30],
        "categorical": cat_stats[:30],
        "text": text_stats[:15],
    }


def _discover_patterns(
    df: pd.DataFrame,
    detection: ColumnDetectionResult,
    correlation: dict[str, Any],
) -> dict[str, Any]:
    segment_comparisons: list[dict[str, Any]] = []
    datetime_trends: list[dict[str, Any]] = []
    redundant_pairs: list[dict[str, Any]] = []

    for pair in correlation.get("strong_associations", []):
        if abs(pair["score"]) >= 0.85:
            redundant_pairs.append(pair)

    num_cols = [c for c, t in detection.column_types.items() if t == "numerical" and c in df.columns]
    cat_cols = [
        c for c, t in detection.column_types.items()
        if t in ("categorical", "boolean") and c in df.columns and 2 <= df[c].nunique(dropna=True) <= 8
    ]

    for cat in cat_cols[:3]:
        for num in num_cols[:4]:
            sub = df[[cat, num]].copy()
            sub[num] = pd.to_numeric(sub[num], errors="coerce")
            sub = sub.dropna()
            if len(sub) < 20:
                continue
            grp = sub.groupby(sub[cat].astype(str))[num].agg(["count", "mean"]).reset_index()
            grp = grp[grp["count"] >= 5]
            if len(grp) < 2:
                continue
            grp = grp.sort_values("mean", ascending=False)
            hi = grp.iloc[0]
            lo = grp.iloc[-1]
            lo_mean = float(lo["mean"])
            hi_mean = float(hi["mean"])
            if abs(lo_mean) > 1e-6:
                rel_diff_pct = ((hi_mean - lo_mean) / abs(lo_mean)) * 100.0
            else:
                rel_diff_pct = 0.0
            if abs(hi_mean - lo_mean) > 1e-6 and abs(rel_diff_pct) >= 15.0:
                segment_comparisons.append(
                    {
                        "categorical_column": cat,
                        "numerical_column": num,
                        "high_group": str(hi[cat]),
                        "high_mean": round(hi_mean, 3),
                        "high_count": int(hi["count"]),
                        "low_group": str(lo[cat]),
                        "low_mean": round(lo_mean, 3),
                        "low_count": int(lo["count"]),
                        "relative_diff_pct": round(rel_diff_pct, 1),
                        "statement": (
                            f"Records in '{cat}={hi[cat]}' have a {abs(rel_diff_pct):.1f}% higher average '{num}' "
                            f"({hi_mean:.2f}, n={int(hi['count'])}) than '{cat}={lo[cat]}' ({lo_mean:.2f}, n={int(lo['count'])})."
                        ),
                    }
                )

    dt_cols = [c for c, t in detection.column_types.items() if t == "datetime" and c in df.columns]
    for dt_col in dt_cols[:2]:
        parsed = pd.to_datetime(df[dt_col], errors="coerce").dropna().sort_values()
        if len(parsed) < 12:
            continue
        mid = parsed.iloc[len(parsed) // 2]
        first_half = int((parsed <= mid).sum())
        second_half = int((parsed > mid).sum())
        datetime_trends.append(
            {
                "column": dt_col,
                "min_date": str(parsed.min()),
                "max_date": str(parsed.max()),
                "first_half_count": first_half,
                "second_half_count": second_half,
                "statement": f"'{dt_col}' spans {str(parsed.min())[:10]} to {str(parsed.max())[:10]} ({len(parsed)} valid timestamps).",
            }
        )

    return {
        "segment_comparisons": segment_comparisons[:6],
        "datetime_trends": datetime_trends,
        "redundant_pairs": redundant_pairs[:6],
        "strong_correlations": correlation.get("strong_associations", [])[:8],
    }


def _build_insights_and_recommendations(
    overview: dict[str, Any],
    quality_analysis: dict[str, Any],
    stats_props: dict[str, Any],
    anomalies: dict[str, Any],
    patterns: dict[str, Any],
    detection: ColumnDetectionResult,
    real_vs_synth: dict[str, Any],
    synth_eval: dict[str, Any],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    insights: list[dict[str, Any]] = []
    recs: list[dict[str, Any]] = []
    seen_insight_ids: set[str] = set()
    seen_rec_ids: set[str] = set()

    def add_insight(
        category: str,
        title: str,
        explanation: str,
        evidence: str,
        severity: str,
        affected_columns: list[str],
        suggested_action: str,
    ) -> None:
        iid = _stable_id("ins", category, title, ",".join(affected_columns))
        if iid in seen_insight_ids:
            return
        seen_insight_ids.add(iid)
        insights.append(
            {
                "id": iid,
                "category": category,
                "title": title,
                "explanation": explanation,
                "evidence": evidence,
                "severity": severity,
                "affected_columns": affected_columns,
                "suggested_action": suggested_action,
            }
        )

    def add_rec(
        problem: str,
        why: str,
        action: str,
        benefit: str,
        risk: str,
        priority: str,
        affected_columns: list[str],
    ) -> None:
        rid = _stable_id("rec", problem, ",".join(affected_columns))
        if rid in seen_rec_ids:
            return
        seen_rec_ids.add(rid)
        recs.append(
            {
                "id": rid,
                "problem_identified": problem,
                "why_it_matters": why,
                "suggested_action": action,
                "expected_benefit": benefit,
                "implementation_risk": risk,
                "priority": priority,
                "affected_columns": affected_columns,
            }
        )

    # 1. Missing values
    for m in quality_analysis.get("missing_by_column", []):
        if m["missing_pct"] >= 3.0:
            sev = "Critical" if m["missing_pct"] >= 40.0 else ("High" if m["missing_pct"] >= 15.0 else "Medium")
            col = m["column"]
            ctype = detection.column_types.get(col, "categorical")
            strat = "median imputation" if ctype == "numerical" else "mode imputation or explicit 'Missing' category"
            add_insight(
                "Data Quality",
                f"{col} contains {m['missing_pct']}% missing values",
                f"Column '{col}' is missing {m['missing_count']} of {overview['rows']} values.",
                f"Missing count = {m['missing_count']} ({m['missing_pct']}%)",
                sev,
                [col],
                f"Consider {strat} after reviewing whether missingness is informative.",
            )
            add_rec(
                f"{m['missing_pct']}% missing values in '{col}'",
                "Incomplete columns can bias summary metrics and cause model degradation if imputed carelessly.",
                f"Apply {strat} (or add a missingness indicator flag if >20% missing).",
                "Preserves training sample size without distorting distribution shape.",
                "Low — verify post-imputation distribution shift.",
                sev,
                [col],
            )

    # 2. Duplicates
    dup_rows = overview.get("duplicate_rows", 0)
    dup_pct = overview.get("duplicate_pct", 0.0)
    if dup_rows > 0:
        sev = "High" if dup_pct >= 10.0 else ("Medium" if dup_pct >= 2.0 else "Low")
        add_insight(
            "Data Quality",
            f"Dataset contains {dup_rows} duplicate record(s) ({dup_pct}%)",
            "Exact duplicate rows can over-weight repeated observations and leak between train/test splits.",
            f"Exact duplicate rows = {dup_rows} ({dup_pct}% of {overview['rows']})",
            sev,
            ["All Columns"],
            "Deduplicate rows unless repeats represent valid repeated transactions.",
        )
        if dup_pct >= 2.0:
            add_rec(
                f"{dup_rows} duplicate rows ({dup_pct}%)",
                "Duplicates inflate validation accuracy if copies appear in both training and test splits.",
                "Deduplicate exact rows before running AutoML or CTGAN training.",
                "Prevents data leakage and improves synthetic diversity.",
                "Low — confirm repeats are not legitimate identical events.",
                sev,
                ["All Columns"],
            )

    # 3. Identifier columns
    id_cols = [c for c, t in detection.column_types.items() if t == "identifier"]
    if id_cols:
        add_insight(
            "Feature Quality",
            f"Detected {len(id_cols)} identifier-like column(s)",
            f"Column(s) {', '.join(id_cols)} behave like unique IDs rather than predictive features.",
            f"Identifier detection matched {', '.join(id_cols)}",
            "Medium",
            id_cols,
            "Keep identifier columns excluded from predictive ML features.",
        )
        add_rec(
            f"Identifier-like column(s): {', '.join(id_cols)}",
            "Unique IDs cause severe overfitting in ML models and add noise to synthetic generation.",
            "Exclude identifier columns from predictive features (DataFabriX AutoML excludes them by default).",
            "Reduces overfitting and simplifies model pipelines.",
            "Minimal — override only if the column encodes meaningful group structure.",
            "Medium",
            id_cols,
        )

    # 4. Constant columns
    const_cols = quality_analysis.get("constant_columns", [])
    if const_cols:
        add_insight(
            "Data Quality",
            f"{len(const_cols)} constant column(s) detected",
            f"Column(s) {', '.join(const_cols)} carry only a single unique value and provide zero variance.",
            f"Unique non-null count <= 1 in {', '.join(const_cols)}",
            "Medium",
            const_cols,
            "Remove constant columns before modeling.",
        )

    # 5. Skewness & Statistical Patterns
    for ns in stats_props.get("numerical", []):
        if abs(ns["skewness"]) >= 1.0:
            direction = "positively" if ns["skewness"] > 0 else "negatively"
            add_insight(
                "Statistical Patterns",
                f"'{ns['column']}' has a {direction} skewed distribution",
                f"Mean ({ns['mean']}) differs from median ({ns['median']}) with skewness = {ns['skewness']}.",
                f"Skewness = {ns['skewness']}, Mean = {ns['mean']}, Median = {ns['median']}",
                "Low",
                [ns["column"]],
                "Use median-based summaries or tree-based models; consider log transform for linear models.",
            )

    # 6. Text quality
    for ts in stats_props.get("text", []):
        if ts["empty_pct"] >= 10.0 or ts["repeated_pct"] >= 50.0 or ts["avg_length"] < 25:
            add_insight(
                "Feature Quality",
                f"Text column '{ts['column']}' has short or repetitive entries",
                f"Average length is {ts['avg_length']} chars with {ts['empty_pct']}% empty and {ts['repeated_pct']}% repeated entries.",
                f"Avg len={ts['avg_length']}, empty={ts['empty_pct']}%, repeated={ts['repeated_pct']}%",
                "Medium" if ts["empty_pct"] >= 20.0 else "Low",
                [ts["column"]],
                "Review text quality and compare TF-IDF vs vector embeddings during AutoML.",
            )

    # 7. Anomalies (IQR, rare categories, multivariate)
    for anom in anomalies.get("column_anomalies", [])[:5]:
        add_insight(
            "Anomalies",
            f"{anom['method']} flagged {anom['affected_rows']} row(s) in {anom['column']}",
            anom["why_flagged"],
            f"Affected = {anom['affected_rows']} ({anom['affected_pct']}%)",
            anom["severity"],
            [anom["column"]],
            "Inspect flagged records before deciding whether to keep, cap, or clean them.",
        )

    # 8. Relationships & Redundancy
    for pair in patterns.get("redundant_pairs", [])[:3]:
        add_insight(
            "Relationships",
            f"Highly correlated features: '{pair['feature_a']}' and '{pair['feature_b']}'",
            f"Association score is {pair['score']:.2f}, indicating potential feature redundancy.",
            f"Correlation/association = {pair['score']:.3f}",
            "Medium",
            [pair["feature_a"], pair["feature_b"]],
            "Review whether one feature is derived from the other before interpreting feature importance.",
        )
        add_rec(
            f"High redundancy between '{pair['feature_a']}' and '{pair['feature_b']}'",
            "Collinear features can destabilize linear model coefficients and split tree importance.",
            "Evaluate dropping one feature or using regularized models.",
            "Cleaner feature attribution and faster model training.",
            "Low — verify neither feature carries unique domain signal.",
            "Medium",
            [pair["feature_a"], pair["feature_b"]],
        )

    for seg in patterns.get("segment_comparisons", [])[:2]:
        add_insight(
            "Statistical Patterns",
            f"Segment difference in '{seg['numerical_column']}' across '{seg['categorical_column']}'",
            seg["statement"],
            f"{seg['high_group']} mean={seg['high_mean']} vs {seg['low_group']} mean={seg['low_mean']}",
            "Low",
            [seg["categorical_column"], seg["numerical_column"]],
            "Note this association for feature engineering; correlation/segment lift does not imply causation.",
        )

    # 9. Synthetic Data Intelligence
    if real_vs_synth.get("available"):
        sim = real_vs_synth["validation"].get("similarity_score")
        num_comps = real_vs_synth.get("numeric_comparisons", [])
        cat_comps = real_vs_synth.get("categorical_comparisons", [])
        well_preserved = [c["column"] for c in num_comps if c["ks_stat"] < 0.15] + [
            c["column"] for c in cat_comps if c["js_divergence"] < 0.15
        ]
        drifted = [c["column"] for c in num_comps if c["ks_stat"] >= 0.25] + [
            c["column"] for c in cat_comps if c["js_divergence"] >= 0.25
        ]

        if well_preserved:
            add_insight(
                "Synthetic Data Quality",
                f"Well-preserved synthetic distributions in {len(well_preserved)} column(s)",
                f"Columns {', '.join(well_preserved[:5])} closely match real data distributions (composite similarity = {sim}%).",
                f"KS < 0.15 / JSD < 0.15 for {', '.join(well_preserved[:5])}",
                "Low",
                well_preserved[:5],
                "No regeneration required for these columns.",
            )
        if drifted:
            add_insight(
                "Synthetic Data Quality",
                f"Distribution drift detected in {len(drifted)} synthetic column(s)",
                f"Synthetic values in {', '.join(drifted[:5])} diverge noticeably from real distributions.",
                f"KS >= 0.25 or JSD >= 0.25 in {', '.join(drifted[:5])}",
                "High",
                drifted[:5],
                "Regenerate synthetic data using the High Quality CTGAN preset (more epochs).",
            )
            add_rec(
                f"Synthetic distribution drift in {', '.join(drifted[:4])}",
                "Distributional mismatch reduces TSTR machine-learning utility.",
                "Re-run CTGAN with higher epochs (e.g. 500) and check rare category handling.",
                "Improves synthetic fidelity and TSTR score.",
                "Medium — increases CTGAN training time.",
                "High",
                drifted[:4],
            )

        priv = synth_eval.get("privacy_diagnostics", {})
        if priv.get("exact_row_overlap", 0) > 0:
            add_insight(
                "Synthetic Data Quality",
                f"Exact row overlap ({priv['exact_row_overlap']} rows) between real and synthetic data",
                "Exact row matches indicate potential memorization; statistical similarity never guarantees privacy.",
                f"Exact row overlap = {priv['exact_row_overlap']} ({priv['exact_overlap_rate'] * 100:.2f}%)",
                "Critical",
                ["All Columns"],
                "Filter exact overlapping rows or retrain CTGAN before external sharing.",
            )

    sev_rank = {"Critical": 0, "High": 1, "Medium": 2, "Low": 3}
    insights.sort(key=lambda x: sev_rank.get(x["severity"], 4))
    recs.sort(key=lambda x: sev_rank.get(x["priority"], 4))
    return insights, recs


def _generate_ai_explanation(
    overview: dict[str, Any],
    insights: list[dict[str, Any]],
    recs: list[dict[str, Any]],
    anomalies: dict[str, Any],
    synth_eval: dict[str, Any],
) -> dict[str, Any]:
    """
    Grounded AI Explanation Layer:
    Converts verified structured findings into clear natural language.
    Uses optional OPENAI_API_KEY if configured (sending ONLY aggregated summary findings, never raw rows),
    with a deterministic, grounded rule-based fallback.
    """
    crit_or_high = [i for i in insights if i["severity"] in ("Critical", "High")]
    top_takeaways = [i["title"] for i in insights[:4]]
    ml_ready = (
        "Ready with minor preprocessing"
        if len(crit_or_high) == 0
        else f"Needs attention on {len(crit_or_high)} high/critical finding(s) before final modeling"
    )

    fallback_summary = (
        f"Dataset '{overview['dataset_name']}' has {overview['rows']:,} rows and {overview['columns']} columns "
        f"(Quality Score: {overview.get('quality_score', 'N/A')}/100, Missingness: {overview['missing_pct']}%, "
        f"Duplicates: {overview['duplicate_pct']}%). "
        f"Anomaly detection flagged {anomalies['summary']['total_anomalous_rows']} unique row(s) for review across "
        f"{len(anomalies['column_anomalies'])} check(s). "
        f"{len(insights)} grounded insight(s) and {len(recs)} actionable recommendation(s) were generated."
    )
    if synth_eval.get("available"):
        sim = synth_eval.get("statistical_fidelity", {}).get("similarity_score")
        fallback_summary += f" Synthetic counterpart achieves {sim}% statistical similarity (note: similarity does not guarantee formal privacy)."

    api_key = os.getenv("OPENAI_API_KEY", "").strip()
    if not api_key:
        return {
            "provider": "rule_based_grounded",
            "executive_summary": fallback_summary,
            "key_takeaways": top_takeaways,
            "ml_readiness_assessment": ml_ready,
        }

    # Optional external LLM grounded strictly in verified JSON summary (never raw rows)
    try:
        model_name = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
        prompt_payload = {
            "dataset": {
                "name": overview["dataset_name"],
                "rows": overview["rows"],
                "columns": overview["columns"],
                "quality_score": overview.get("quality_score"),
                "missing_pct": overview["missing_pct"],
                "duplicate_pct": overview["duplicate_pct"],
            },
            "top_insights": [
                {"title": i["title"], "severity": i["severity"], "evidence": i["evidence"]}
                for i in insights[:6]
            ],
            "top_recommendations": [
                {"problem": r["problem_identified"], "action": r["suggested_action"]}
                for r in recs[:4]
            ],
        }
        req_body = json.dumps(
            {
                "model": model_name,
                "temperature": 0.2,
                "response_format": {"type": "json_object"},
                "messages": [
                    {
                        "role": "system",
                        "content": (
                            "You are a data intelligence assistant. Summarize ONLY the verified metrics provided in JSON. "
                            "Do NOT invent any numbers, percentages, or columns. Return JSON with keys: "
                            "executive_summary (string), key_takeaways (array of up to 4 strings), ml_readiness_assessment (string)."
                        ),
                    },
                    {"role": "user", "content": json.dumps(prompt_payload)},
                ],
            }
        ).encode("utf-8")
        req = urllib.request.Request(
            "https://api.openai.com/v1/chat/completions",
            data=req_body,
            headers={"Content-Type": "application/json", "Authorization": f"Bearer {api_key}"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        parsed = json.loads(body["choices"][0]["message"]["content"])
        if isinstance(parsed.get("executive_summary"), str) and isinstance(parsed.get("key_takeaways"), list):
            return {
                "provider": "llm_grounded",
                "executive_summary": parsed["executive_summary"],
                "key_takeaways": [str(x) for x in parsed["key_takeaways"][:5]],
                "ml_readiness_assessment": str(parsed.get("ml_readiness_assessment") or ml_ready),
            }
    except Exception:
        pass

    return {
        "provider": "rule_based_grounded",
        "executive_summary": fallback_summary,
        "key_takeaways": top_takeaways,
        "ml_readiness_assessment": ml_ready,
    }


def analyze_dataset_intelligence(
    real_bytes: bytes,
    *,
    dataset_name: str = "dataset.csv",
    synth_bytes: bytes | None = None,
    target_column: str | None = None,
) -> dict[str, Any]:
    cache_key = (_sha256(real_bytes), _sha256(synth_bytes), target_column or "")
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    real_df = read_csv_bytes(real_bytes)
    synth_df = read_csv_bytes(synth_bytes) if synth_bytes else None

    if real_df.empty or real_df.shape[1] == 0:
        raise ValueError("Dataset is empty or contains no readable columns.")

    detection = detect_column_types(real_df, target_column=None)
    quality = dataset_quality_score(real_df, target_column)
    overview = _compute_overview(real_df, detection, quality, dataset_name)
    quality_analysis = _compute_data_quality(real_df, detection, quality)
    stats_props = _compute_statistical_properties(real_df, detection)
    correlation = _compute_correlation(real_df, detection, "pearson")
    anomalies = detect_anomalies(real_df, detection)
    patterns = _discover_patterns(real_df, detection, correlation)

    if synth_df is not None and len(synth_df) > 0:
        real_vs_synth = _compute_real_vs_synthetic(real_df, synth_df, detection)
        synth_eval = _compute_synthetic_quality_eval(real_df, synth_df, detection, target_column, real_vs_synth)
    else:
        real_vs_synth = {"available": False}
        synth_eval = {"available": False}

    insights, recommendations = _build_insights_and_recommendations(
        overview, quality_analysis, stats_props, anomalies, patterns, detection, real_vs_synth, synth_eval
    )
    ai_explanation = _generate_ai_explanation(overview, insights, recommendations, anomalies, synth_eval)

    result = {
        "ok": True,
        "dataset_hash": _sha256(real_bytes),
        "has_synthetic": synth_df is not None and len(synth_df) > 0,
        "overview": overview,
        "column_types": dict(detection.column_types),
        "statistical_properties": stats_props,
        "anomalies": anomalies,
        "patterns": patterns,
        "insights": insights,
        "recommendations": recommendations,
        "synthetic_intelligence": {
            "available": real_vs_synth.get("available", False),
            "validation": real_vs_synth.get("validation"),
            "evaluation": synth_eval if synth_eval.get("available") else None,
            "limitations": (
                "Synthetic evaluation measures distributional alignment and heuristic overlap only; "
                "statistical similarity does not prove formal privacy protection."
            ),
        },
        "ai_explanation": ai_explanation,
    }
    _cache_set(cache_key, result)
    return result


def answer_dataset_question(
    real_bytes: bytes,
    question: str,
    *,
    dataset_name: str = "dataset.csv",
    synth_bytes: bytes | None = None,
    target_column: str | None = None,
) -> dict[str, Any]:
    q = (question or "").strip()
    if len(q) < 3:
        return {
            "ok": True,
            "answer": "Please enter a specific question about your dataset (e.g., missing values, correlations, anomalies, or synthetic quality).",
            "facts": [],
            "suggestions": ["Try asking: 'What are the main problems in this dataset?'"],
            "clarification_needed": True,
        }

    intel = analyze_dataset_intelligence(
        real_bytes,
        dataset_name=dataset_name,
        synth_bytes=synth_bytes,
        target_column=target_column,
    )
    q_low = q.lower()
    cols = list(intel["column_types"].keys())
    mentioned_cols = [c for c in cols if re.search(rf"(?<!\w){re.escape(c.lower())}(?!\w)", q_low)]

    facts: list[str] = []
    suggestions: list[str] = []

    # Check if user asked about a specific column not in dataset (quoted or capitalized token)
    if not mentioned_cols:
        quoted = re.findall(r"['\"]([A-Za-z0-9_ -]+)['\"]", q)
        missing_refs = [tok for tok in quoted if tok not in cols]
        if missing_refs:
            return {
                "ok": True,
                "answer": f"Column(s) {', '.join(missing_refs)} were not found in '{dataset_name}'. Available columns: {', '.join(cols[:15])}.",
                "facts": [f"Dataset has {len(cols)} columns."],
                "suggestions": ["Ask using one of the exact column names listed above."],
                "clarification_needed": True,
            }

    if "missing" in q_low or "null" in q_low or "empty" in q_low or "na" in q_low:
        miss_ins = [i for i in intel["insights"] if "missing" in i["title"].lower()]
        ov = intel["overview"]
        facts.append(f"Total missing cells: {ov['missing_values_total']:,} ({ov['missing_pct']}% of all cells).")
        for i in miss_ins[:5]:
            facts.append(f"{i['title']} ({i['evidence']}).")
        if not miss_ins:
            facts.append("No columns have >= 3% missing values.")
        suggestions.append("Review recommended imputation strategies in the Recommended Actions panel.")

    elif "correlat" in q_low or "relationship" in q_low or "redundant" in q_low:
        strong = intel["patterns"].get("strong_correlations", [])
        if strong:
            for p in strong[:5]:
                facts.append(f"{p['feature_a']} & {p['feature_b']}: Pearson r = {p['score']:.3f}.")
        else:
            facts.append("No strong numerical correlations (|r| >= 0.35) were detected.")
        for seg in intel["patterns"].get("segment_comparisons", [])[:2]:
            facts.append(seg["statement"])
        suggestions.append("Correlation does not imply causation; check redundant pairs (|r| >= 0.85) before training.")

    elif "anomal" in q_low or "outlier" in q_low or "unusual" in q_low or "rare" in q_low:
        asum = intel["anomalies"]["summary"]
        facts.append(f"Total flagged rows: {asum['total_anomalous_rows']} across {len(intel['anomalies']['column_anomalies'])} check(s).")
        for a in intel["anomalies"]["column_anomalies"][:5]:
            facts.append(f"{a['method']} on '{a['column']}': {a['affected_rows']} rows ({a['affected_pct']}%).")
        suggestions.append("Inspect flagged rows in the Anomaly Detection section; do not remove valid extreme values blindly.")

    elif "synthetic" in q_low or "compare" in q_low or "ctgan" in q_low:
        if not intel["has_synthetic"]:
            facts.append("No synthetic dataset has been generated for this dataset yet.")
            suggestions.append("Go to Upload & Generate to create a synthetic dataset with CTGAN first.")
        else:
            val = intel["synthetic_intelligence"]["validation"] or {}
            facts.append(f"Overall synthetic similarity score: {val.get('similarity_score')}%.")
            for si in [i for i in intel["insights"] if i["category"] == "Synthetic Data Quality"][:4]:
                facts.append(f"{si['title']} ({si['evidence']}).")
            suggestions.append("Note: statistical similarity does not prove formal privacy protection.")

    elif "clean" in q_low:
        for r in intel["recommendations"][:5]:
            facts.append(f"Detected: {r['problem_identified']}.")
            suggestions.append(r["suggested_action"])
        if not facts:
            facts.append("No major cleaning blockers detected.")

    elif "classif" in q_low or "regress" in q_low or "ml" in q_low or "machine learning" in q_low or "target" in q_low or "useful" in q_low:
        ov = intel["overview"]
        facts.append(f"Rows: {ov['rows']:,}, Columns: {ov['columns']}, Quality Score: {ov.get('quality_score', 'N/A')}/100.")
        id_cols = [c for c, t in intel["column_types"].items() if t == "identifier"]
        if id_cols:
            facts.append(f"Identifier columns excluded from predictive modeling: {', '.join(id_cols)}.")
        if target_column and target_column in intel["column_types"]:
            ttype = intel["column_types"][target_column]
            u_cnt = next((m["unique_count"] for m in ov["columns_meta"] if m["name"] == target_column), 0)
            task = "Regression" if (ttype == "numerical" and u_cnt > 15) else "Classification"
            facts.append(f"Current target '{target_column}' ({ttype}, {u_cnt} unique values) fits {task}.")
        else:
            facts.append("Select a target column on the Training page to run AutoML.")
        suggestions.append("Mixed numerical, categorical, boolean, datetime, and text columns are supported automatically by AutoML.")

    elif "problem" in q_low or "issue" in q_low or "summary" in q_low or "overview" in q_low or "wrong" in q_low:
        facts.append(intel["ai_explanation"]["executive_summary"])
        for i in intel["insights"][:4]:
            facts.append(f"[{i['severity']}] {i['title']} — {i['evidence']}.")
        for r in intel["recommendations"][:3]:
            suggestions.append(r["suggested_action"])

    elif mentioned_cols:
        for col in mentioned_cols[:3]:
            meta = next((m for m in intel["overview"]["columns_meta"] if m["name"] == col), None)
            if meta:
                facts.append(
                    f"Column '{col}' is {meta['type']} (missing: {meta['missing_count']} / {meta['missing_pct']}%, unique: {meta['unique_count']})."
                )
            num_st = next((n for n in intel["statistical_properties"]["numerical"] if n["column"] == col), None)
            if num_st:
                facts.append(
                    f"'{col}' stats: mean={num_st['mean']}, median={num_st['median']}, std={num_st['std']}, skew={num_st['skewness']} ({num_st['pattern']})."
                )
        suggestions.append("Use the Distribution Explorer on Analytics for interactive charts of this column.")

    else:
        return {
            "ok": True,
            "answer": (
                f"I analyzed '{dataset_name}' ({intel['overview']['rows']:,} rows × {intel['overview']['columns']} columns). "
                "Could you clarify what you want to know—for example: main problems, missing values, correlations, anomalies, ML readiness, or synthetic comparison?"
            ),
            "facts": [intel["ai_explanation"]["executive_summary"]],
            "suggestions": [
                "What are the main problems in this dataset?",
                "Which columns contain the most missing values?",
                "Which numerical features are strongly correlated?",
            ],
            "clarification_needed": True,
        }

    answer_text = " ".join(facts[:4]) if facts else intel["ai_explanation"]["executive_summary"]
    return {
        "ok": True,
        "answer": answer_text,
        "facts": facts,
        "suggestions": suggestions,
        "clarification_needed": False,
    }
