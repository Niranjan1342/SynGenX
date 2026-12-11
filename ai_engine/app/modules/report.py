from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from io import BytesIO
from typing import Any
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import (
    HRFlowable,
    Image,
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)


@dataclass(frozen=True)
class ReportPayload:
    title: str
    dataset_summary: dict[str, Any]
    dataset_quality: dict[str, Any]
    synthetic_validation: dict[str, Any] | None
    model_results: dict[str, Any] | None
    insights: dict[str, Any] | None
    filename: str | None = None
    target_column: str | None = None
    column_names: list[str] | None = None
    cleaning_summary: Any | None = None
    analytics: dict[str, Any] | None = None
    original_summary: dict[str, Any] | None = None
    post_cleaning_summary: dict[str, Any] | None = None
    synthetic_comparison: dict[str, Any] | None = None
    generated_at: str | None = None


# --- Styling constants ---
PAGE_W, PAGE_H = letter
MARGIN = 0.65 * inch
CONTENT_W = PAGE_W - 2 * MARGIN

COLOR_PRIMARY = colors.HexColor("#1e293b")
COLOR_ACCENT = colors.HexColor("#4f46e5")
COLOR_MUTED = colors.HexColor("#64748b")
COLOR_BORDER = colors.HexColor("#cbd5e1")
COLOR_HEADER_BG = colors.HexColor("#eef2ff")
COLOR_BEST_BG = colors.HexColor("#ecfdf5")
COLOR_WARN_BG = colors.HexColor("#fef3c7")
COLOR_WARN_TEXT = colors.HexColor("#92400e")


def _p(text: str, style: ParagraphStyle) -> Paragraph:
    return Paragraph(escape(str(text)), style)


def _cell(text: str, style: ParagraphStyle) -> Paragraph:
    return Paragraph(escape(str(text)), style)


def _section_header(num: int, title: str, styles) -> list:
    return [
        Spacer(1, 0.18 * inch),
        HRFlowable(width="100%", thickness=0.75, color=COLOR_BORDER, spaceBefore=4, spaceAfter=8),
        _p(f"{num}. {title}", styles["SectionTitle"]),
        Spacer(1, 0.08 * inch),
    ]


def _table(
    rows: list[list[Any]],
    col_widths: list[float],
    styles,
    *,
    header_bg=COLOR_HEADER_BG,
) -> Table:
    wrapped: list[list[Any]] = []
    for r_idx, row in enumerate(rows):
        cell_style = styles["TableHeader"] if r_idx == 0 else styles["TableCell"]
        wrapped.append([c if isinstance(c, Paragraph) else _cell(str(c), cell_style) for c in row])

    t = Table(wrapped, colWidths=col_widths, hAlign="LEFT", repeatRows=1)
    t.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), header_bg),
                ("TEXTCOLOR", (0, 0), (-1, 0), COLOR_PRIMARY),
                ("ALIGN", (0, 0), (-1, -1), "LEFT"),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("GRID", (0, 0), (-1, -1), 0.5, COLOR_BORDER),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
                ("RIGHTPADDING", (0, 0), (-1, -1), 7),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    return t


def _format_metric(score: Any, score_key: str) -> str:
    if score is None:
        return "—"
    try:
        val = float(score)
    except (TypeError, ValueError):
        return "—"
    sk = score_key.lower()
    if sk in {"accuracy", "f1", "precision", "recall"} and 0 <= val <= 1:
        return f"{val * 100:.1f}%"
    return f"{val:.4f}"


def _metric_label(score_key: str) -> str:
    return {
        "accuracy": "Accuracy",
        "f1": "F1 (weighted)",
        "precision": "Precision (weighted)",
        "recall": "Recall (weighted)",
        "r2": "R²",
        "mae": "MAE",
        "rmse": "RMSE",
        "mse": "MSE",
    }.get(score_key, score_key.upper())


def _outlier_summary(analytics: dict[str, Any] | None) -> str:
    if not analytics:
        return "Outlier analysis not available."
    cols = (analytics.get("outliers") or {}).get("columns") or {}
    if not cols:
        return "No significant outliers detected in numeric features."
    rates = [float(v.get("outlier_rate", 0)) for v in cols.values()]
    avg = sum(rates) / len(rates) if rates else 0.0
    high = [k for k, v in cols.items() if float(v.get("outlier_rate", 0)) > 0.05]
    if high:
        return f"Average outlier rate {avg:.1%}. Elevated outliers in: {', '.join(high[:5])}."
    return f"Average outlier rate {avg:.1%}. Outliers within expected range."


def _class_imbalance_summary(quality: dict[str, Any]) -> str:
    breakdown = quality.get("breakdown") or {}
    imb = breakdown.get("class_imbalance")
    if imb is None:
        return "Not applicable or not computed for this target."
    try:
        val = float(imb)
    except (TypeError, ValueError):
        return str(imb)
    if val <= 0.1:
        return "Classes are relatively balanced."
    if val <= 1.0:
        return "Moderate class imbalance detected."
    return "Significant class imbalance detected; consider resampling or class weights."


def _top_models(model_results: dict[str, Any] | None, limit: int = 3) -> list[dict[str, Any]]:
    if not model_results:
        return []
    score_key = model_results.get("best_model", {}).get("score_key") or (
        "r2" if model_results.get("problem_type") == "regression" else "accuracy"
    )
    rows = []
    for m in model_results.get("metrics") or []:
        metrics_dict = m.get("metrics") or {}
        raw_score = metrics_dict.get(score_key)
        if raw_score is None:
            continue
        rows.append(
            {
                "model": m.get("model", "—"),
                "score": float(raw_score),
                "score_key": score_key,
                "metrics": metrics_dict,
                "tuned": bool(m.get("tuned")),
            }
        )
    rows.sort(key=lambda r: r["score"], reverse=True)
    return rows[:limit]


def _model_strength(name: str) -> str:
    n = name.lower()
    if "random forest" in n:
        return "captures non-linear feature interactions and is robust on tabular data"
    if "xgboost" in n or "gradient boosting" in n:
        return "excels at structured datasets with complex patterns via boosted trees"
    if "logistic" in n or "linear" in n:
        return "provides an interpretable baseline for roughly linear relationships"
    if "svm" in n or "svr" in n:
        return "models non-linear boundaries using kernel functions"
    if "knn" in n:
        return "relies on local neighborhoods and feature similarity"
    if "decision tree" in n:
        return "provides simple rule-based splits"
    return "achieved the strongest validation score on this dataset"


def _synthetic_comparison_chart(comparison: dict[str, Any] | None) -> BytesIO | None:
    if not comparison:
        return None
    cols = comparison.get("columns") or []
    if not cols:
        return None
    try:
        import matplotlib

        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        import numpy as np

        cols = cols[:8]
        labels = [str(c["column"])[:18] for c in cols]
        real_means = [float(c.get("real_mean", 0.0)) for c in cols]
        synth_means = [float(c.get("synthetic_mean", 0.0)) for c in cols]

        x = np.arange(len(labels))
        width = 0.36
        fig, ax = plt.subplots(figsize=(6.8, 2.8), dpi=130)
        ax.bar(x - width / 2, real_means, width, label="Real (mean)", color="#4f46e5")
        ax.bar(x + width / 2, synth_means, width, label="Synthetic (mean)", color="#0ea5e9")
        ax.set_xticks(x)
        ax.set_xticklabels(labels, rotation=25, ha="right", fontsize=8)
        ax.set_ylabel("Mean Value", fontsize=9)
        ax.set_title("Real vs Synthetic Column Means", fontsize=10, fontweight="bold")
        ax.legend(fontsize=8, frameon=False)
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        fig.tight_layout()

        buf = BytesIO()
        fig.savefig(buf, format="png", bbox_inches="tight", facecolor="white")
        plt.close(fig)
        buf.seek(0)
        return buf
    except Exception:
        return None


def _model_chart_image(top3: list[dict[str, Any]]) -> BytesIO | None:
    if not top3:
        return None
    try:
        import matplotlib

        matplotlib.use("Agg")
        import matplotlib.pyplot as plt
        import matplotlib.ticker

        names = [r["model"] for r in reversed(top3)]
        scores = [r["score"] for r in reversed(top3)]
        sk = top3[0]["score_key"]
        colors_bar = ["#16a34a" if i == len(names) - 1 else "#4f46e5" for i in range(len(names))]

        fig, ax = plt.subplots(figsize=(6.6, 2.4), dpi=130)
        ax.barh(names, scores, color=colors_bar)
        ax.set_xlabel(_metric_label(sk), fontsize=9)
        ax.set_title("Top Model Comparison", fontsize=10, fontweight="bold")
        if sk in {"accuracy", "f1", "precision", "recall"}:
            ax.set_xlim(0, 1.05)
            ax.xaxis.set_major_formatter(matplotlib.ticker.PercentFormatter(1.0))
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        fig.tight_layout()

        buf = BytesIO()
        fig.savefig(buf, format="png", bbox_inches="tight", facecolor="white")
        plt.close(fig)
        buf.seek(0)
        return buf
    except Exception:
        return None


def _feature_importance_chart(fi_rows: list[dict[str, Any]], model_name: str) -> BytesIO | None:
    if not fi_rows:
        return None
    try:
        import matplotlib

        matplotlib.use("Agg")
        import matplotlib.pyplot as plt

        top = fi_rows[:10]
        names = [str(r["feature"])[:22] for r in reversed(top)]
        pcts = [float(r["percent"]) for r in reversed(top)]
        colors_bar = ["#16a34a" if i == len(names) - 1 else "#6366f1" for i in range(len(names))]

        fig, ax = plt.subplots(figsize=(6.6, max(2.2, len(top) * 0.28 + 0.7)), dpi=130)
        ax.barh(names, pcts, color=colors_bar)
        ax.set_xlabel("Relative Importance (%)", fontsize=9)
        ax.set_title(f"Feature Importance ({model_name})", fontsize=10, fontweight="bold")
        ax.spines["top"].set_visible(False)
        ax.spines["right"].set_visible(False)
        fig.tight_layout()

        buf = BytesIO()
        fig.savefig(buf, format="png", bbox_inches="tight", facecolor="white")
        plt.close(fig)
        buf.seek(0)
        return buf
    except Exception:
        return None


def _draw_footer(canvas, doc):
    canvas.saveState()
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(COLOR_MUTED)
    canvas.drawString(MARGIN, 0.42 * inch, "SynGenX · Intelligent Synthetic Data & AutoML Platform")
    canvas.drawRightString(PAGE_W - MARGIN, 0.42 * inch, f"Page {doc.page}")
    canvas.restoreState()


def generate_pdf(payload: ReportPayload) -> bytes:
    """Build a structured 7-section SynGenX analytics PDF report."""
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=letter,
        leftMargin=MARGIN,
        rightMargin=MARGIN,
        topMargin=MARGIN,
        bottomMargin=0.72 * inch,
        title=payload.title,
        author="SynGenX",
    )

    styles = getSampleStyleSheet()
    styles.add(
        ParagraphStyle(
            name="ReportTitle",
            parent=styles["Title"],
            fontSize=20,
            leading=24,
            textColor=COLOR_PRIMARY,
            spaceAfter=4,
            alignment=TA_LEFT,
        )
    )
    styles.add(
        ParagraphStyle(
            name="ReportSubtitle",
            parent=styles["Normal"],
            fontSize=9.5,
            leading=13,
            textColor=COLOR_MUTED,
            spaceAfter=10,
        )
    )
    styles.add(
        ParagraphStyle(
            name="SectionTitle",
            parent=styles["Heading2"],
            fontSize=13,
            leading=16,
            textColor=COLOR_ACCENT,
            spaceBefore=0,
            spaceAfter=0,
        )
    )
    styles.add(
        ParagraphStyle(
            name="Body",
            parent=styles["Normal"],
            fontSize=9.5,
            leading=13.5,
            textColor=COLOR_PRIMARY,
            spaceAfter=4,
        )
    )
    styles.add(
        ParagraphStyle(
            name="WarnBox",
            parent=styles["Normal"],
            fontSize=9,
            leading=13,
            textColor=COLOR_WARN_TEXT,
            backColor=COLOR_WARN_BG,
            borderPadding=6,
            spaceBefore=4,
            spaceAfter=6,
        )
    )
    styles.add(
        ParagraphStyle(
            name="ScoreHighlight",
            parent=styles["Heading1"],
            fontSize=20,
            leading=24,
            textColor=COLOR_ACCENT,
            alignment=TA_LEFT,
            spaceBefore=2,
            spaceAfter=6,
        )
    )
    styles.add(
        ParagraphStyle(
            name="Center",
            parent=styles["Normal"],
            alignment=TA_CENTER,
            fontSize=8.5,
            textColor=COLOR_MUTED,
        )
    )
    styles.add(
        ParagraphStyle(
            name="TableHeader",
            parent=styles["Normal"],
            fontName="Helvetica-Bold",
            fontSize=8.5,
            leading=11,
            textColor=COLOR_PRIMARY,
        )
    )
    styles.add(
        ParagraphStyle(
            name="TableCell",
            parent=styles["Normal"],
            fontName="Helvetica",
            fontSize=8.5,
            leading=11.5,
            textColor=COLOR_PRIMARY,
        )
    )

    generated_ts = payload.generated_at or datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    run_id = (payload.model_results or {}).get("run_id")

    story: list = []
    story.append(_p(payload.title, styles["ReportTitle"]))
    meta_line = f"Generated: {generated_ts}"
    if run_id:
        meta_line += f"  ·  AutoML Run ID: {run_id[:12]}"
    story.append(_p(meta_line, styles["ReportSubtitle"]))

    # ==========================================================
    # 1. Dataset Information
    # ==========================================================
    orig = payload.original_summary or {}
    post = payload.post_cleaning_summary or {}
    ds = payload.dataset_summary or {}

    orig_rows = orig.get("rows", ds.get("rows", "—"))
    orig_cols = orig.get("columns", ds.get("columns", "—"))
    post_rows = post.get("rows", ds.get("rows", "—"))

    problem_type = "Not detected (no target selected)"
    if payload.model_results and payload.model_results.get("problem_type"):
        src = payload.model_results.get("problem_type_source", "auto_detected")
        problem_type = f"{str(payload.model_results['problem_type']).title()} ({src.replace('_', ' ')})"

    num_count = orig.get("numeric_columns_count")
    cat_count = orig.get("categorical_columns_count")
    if num_count is None:
        num_count = len(ds.get("numeric_columns") or [])
    if cat_count is None:
        cat_count = len(ds.get("categorical_columns") or [])

    cols = payload.column_names or []
    col_display = ", ".join(cols[:18]) + (f" … (+{len(cols) - 18} more)" if len(cols) > 18 else "")

    info_table = _table(
        [
            ["Field", "Value"],
            ["Dataset name", payload.filename or "—"],
            ["Rows (original / post-cleaning)", f"{orig_rows} / {post_rows}"],
            ["Columns", str(orig_cols)],
            ["Target column", payload.target_column or "Not specified"],
            ["Problem type", problem_type],
            ["Feature types", f"{num_count} numeric · {cat_count} categorical/text"],
            ["Column names", col_display or "—"],
        ],
        col_widths=[2.0 * inch, CONTENT_W - 2.0 * inch],
        styles=styles,
    )
    story.append(KeepTogether([*_section_header(1, "Dataset Information", styles), info_table]))

    # ==========================================================
    # 2. Dataset Quality Analysis
    # ==========================================================
    q = payload.dataset_quality or {}
    q_score = q.get("score", "—")
    breakdown = q.get("breakdown") or {}

    cleaning = payload.cleaning_summary
    missing_filled = getattr(cleaning, "missing_values_filled", None)
    if missing_filled is None and isinstance(cleaning, dict):
        missing_filled = cleaning.get("missing_values_filled")
    dup_removed = getattr(cleaning, "duplicate_rows_removed", None)
    if dup_removed is None and isinstance(cleaning, dict):
        dup_removed = cleaning.get("duplicate_rows_removed")

    orig_missing = orig.get("missing_total", ds.get("missing_total", "—"))
    post_missing = post.get("missing_total", 0 if missing_filled is not None else "—")
    orig_dups = orig.get("duplicate_rows", dup_removed if dup_removed is not None else "—")

    quality_table = _table(
        [
            ["Quality Aspect", "Original Dataset", "Post-Cleaning / Action"],
            ["Missing values", str(orig_missing), f"{post_missing} remaining ({missing_filled or 0} filled)"],
            ["Duplicate rows", str(orig_dups), f"{dup_removed or 0} duplicate row(s) removed"],
            [
                "Missing rate",
                f"{float(breakdown.get('missing_rate', 0)):.2%}" if breakdown else "—",
                "Numeric: median imputed; Categorical: mode imputed",
            ],
            [
                "Duplicate rate",
                f"{float(breakdown.get('duplicate_rate', 0)):.2%}" if breakdown else "—",
                "Exact duplicate rows dropped",
            ],
            ["Outliers", _outlier_summary(payload.analytics), "Preserved for inspection"],
            ["Class balance", _class_imbalance_summary(q), "Evaluated on target column"],
        ],
        col_widths=[1.4 * inch, 1.8 * inch, CONTENT_W - 3.2 * inch],
        styles=styles,
    )
    story.append(
        KeepTogether(
            [
                *_section_header(2, "Dataset Quality Analysis", styles),
                _p(f"Dataset Quality Score: {q_score} / 100", styles["ScoreHighlight"]),
                quality_table,
            ]
        )
    )

    # ==========================================================
    # 3. Synthetic Data Generation and Validation
    # ==========================================================
    story.extend(_section_header(3, "Synthetic Data Generation and Validation", styles))
    syn = payload.synthetic_validation
    syn_comp = payload.synthetic_comparison or {}
    if syn and syn.get("warning"):
        story.append(_p(str(syn["warning"]), styles["Body"]))
    elif syn:
        sim = syn.get("similarity_score", "—")
        components = syn.get("components") or {}
        synth_meta = syn_comp.get("meta") or {}
        timings = synth_meta.get("stage_timings_ms") or {}
        versions = synth_meta.get("versions") or {}
        dups = syn.get("duplicate_analysis") or {}
        schema = syn.get("schema_consistency") or {}

        synth_rows_gen = syn_comp.get("synthetic_rows_generated", synth_meta.get("rows_generated", "—"))
        gen_label = f"CTGAN (sdv {versions.get('sdv', '—')}, ctgan {versions.get('ctgan', '—')})"
        cfg_label = (
            f"quality={synth_meta.get('quality', '—')}, "
            f"epochs={synth_meta.get('epochs', '—')}, "
            f"batch_size={synth_meta.get('batch_size', '—')}"
        )
        fit_sec = f"{float(timings['fit']) / 1000:.2f}s" if timings.get("fit") is not None else "—"
        sample_sec = f"{float(timings['sample']) / 1000:.2f}s" if timings.get("sample") is not None else "—"
        dup_text = (
            f"Real: {dups.get('real_duplicates', 0)} · Synthetic: {dups.get('synthetic_duplicates', 0)} · "
            f"Exact overlap: {dups.get('exact_row_overlap', 0)}"
            if dups
            else "—"
        )
        schema_text = (
            "All original columns & order preserved"
            if schema.get("columns_match", True)
            else f"Mismatch (missing: {schema.get('missing_columns')})"
        )

        story.append(_p(f"Synthetic Similarity Score: {sim}%", styles["ScoreHighlight"]))
        story.append(
            _table(
                [
                    ["Validation Metric", "Result"],
                    ["Generator & version", gen_label],
                    ["Training configuration", cfg_label],
                    ["Training / sampling duration", f"Train: {fit_sec} · Sample: {sample_sec}"],
                    ["Original / generated rows", f"{orig_rows} / {synth_rows_gen}"],
                    ["Schema consistency", schema_text],
                    ["Overall similarity score", f"{sim}%"],
                    [
                        "Numeric distribution similarity (KS)",
                        f"{float(components.get('numeric_distribution', 0)):.1%}",
                    ],
                    [
                        "Categorical distribution similarity (L1)",
                        f"{float(components.get('categorical_distribution', 0)):.1%}",
                    ],
                    [
                        "Correlation matrix similarity",
                        f"{float(components.get('correlation_similarity', 0)):.3f}",
                    ],
                    ["Duplicate & overlap analysis", dup_text],
                ],
                col_widths=[2.4 * inch, CONTENT_W - 2.4 * inch],
                styles=styles,
            )
        )
        syn_chart = _synthetic_comparison_chart(syn_comp)
        if syn_chart:
            img = Image(syn_chart, width=6.1 * inch, height=2.5 * inch)
            img.hAlign = "CENTER"
            story.append(
                KeepTogether(
                    [
                        Spacer(1, 0.12 * inch),
                        img,
                        _p("Figure: Real vs synthetic numeric column means.", styles["Center"]),
                    ]
                )
            )
        story.append(Spacer(1, 0.08 * inch))
        story.append(
            _p(
                "Privacy note: Statistical similarity measures how closely synthetic distributions match the original data, "
                "and is NOT a guarantee of privacy or protection against re-identification.",
                styles["WarnBox"],
            )
        )
    else:
        story.append(
            _p(
                "Synthetic data generation and validation were not run for this report.",
                styles["Body"],
            )
        )

    # ==========================================================
    # 4. AutoML Model Comparison
    # ==========================================================
    story.extend(_section_header(4, "AutoML Model Comparison", styles))
    top3 = _top_models(payload.model_results, limit=3)
    if top3:
        prob = (payload.model_results or {}).get("problem_type", "classification")
        sk = top3[0]["score_key"]
        if prob == "classification":
            headers = ["Rank", "Model", "Accuracy", "Precision", "Recall", "F1", "Tuning"]
            col_w = [0.45 * inch, 1.85 * inch, 0.85 * inch, 0.85 * inch, 0.85 * inch, 0.85 * inch, CONTENT_W - 5.7 * inch]
            rows_tbl = [headers]
            for idx, r in enumerate(top3, start=1):
                m = r["metrics"]
                rows_tbl.append(
                    [
                        f"#{idx}",
                        r["model"],
                        _format_metric(m.get("accuracy"), "accuracy"),
                        _format_metric(m.get("precision"), "precision"),
                        _format_metric(m.get("recall"), "recall"),
                        _format_metric(m.get("f1"), "f1"),
                        "Optuna CV" if r["tuned"] else "Default",
                    ]
                )
            story.append(_table(rows_tbl, col_w, styles))
            story.append(_p("Classification Precision, Recall, and F1 use weighted averaging.", styles["Center"]))
        else:
            headers = ["Rank", "Model", "R²", "MAE", "RMSE", "Tuning"]
            col_w = [0.5 * inch, 2.2 * inch, 0.9 * inch, 0.9 * inch, 0.9 * inch, CONTENT_W - 5.4 * inch]
            rows_tbl = [headers]
            for idx, r in enumerate(top3, start=1):
                m = r["metrics"]
                rows_tbl.append(
                    [
                        f"#{idx}",
                        r["model"],
                        _format_metric(m.get("r2"), "r2"),
                        _format_metric(m.get("mae"), "mae"),
                        _format_metric(m.get("rmse"), "rmse"),
                        "Optuna CV" if r["tuned"] else "Default",
                    ]
                )
            story.append(_table(rows_tbl, col_w, styles))

        failed = (payload.model_results or {}).get("failed_models") or []
        if failed:
            story.append(
                _p(
                    "Skipped/failed models: " + ", ".join(str(f.get("model")) for f in failed) + ".",
                    styles["Body"],
                )
            )

        chart_buf = _model_chart_image(top3)
        if chart_buf:
            img = Image(chart_buf, width=5.8 * inch, height=2.1 * inch)
            img.hAlign = "CENTER"
            story.append(
                KeepTogether(
                    [
                        Spacer(1, 0.1 * inch),
                        img,
                        _p(f"Figure: Top model comparison by {_metric_label(sk)} (higher is better).", styles["Center"]),
                    ]
                )
            )
    else:
        story.append(
            _p(
                "No AutoML model training results are available. Select a valid target column and run training to compare models.",
                styles["Body"],
            )
        )

    # ==========================================================
    # 5. Best Model Recommendation
    # ==========================================================
    story.extend(_section_header(5, "Best Model Recommendation", styles))
    if top3 and payload.model_results:
        best = payload.model_results.get("best_model") or {}
        best_name = best.get("name") or top3[0]["model"]
        sk = best.get("score_key") or top3[0]["score_key"]
        best_score = float((best.get("metrics") or {}).get(sk, top3[0]["score"]))
        prob = payload.model_results.get("problem_type", "classification")

        story.append(
            _p(
                f"Recommended Model: {best_name}  ({_metric_label(sk)}: {_format_metric(best_score, sk)})",
                styles["Body"],
            )
        )
        story.append(
            _p(
                f"{best_name} achieved the highest {_metric_label(sk)} (higher is better) among the evaluated "
                f"{prob} models and {_model_strength(best_name)}.",
                styles["Body"],
            )
        )
        if (prob == "regression" and best_score < 0.3) or (prob == "classification" and best_score < 0.5):
            story.append(
                _p(
                    f"Performance warning: The best model's {_metric_label(sk)} ({_format_metric(best_score, sk)}) "
                    "is weak. Predictions should be treated as exploratory until stronger features or more data are provided.",
                    styles["WarnBox"],
                )
            )
        for w in payload.model_results.get("warnings") or []:
            story.append(_p(str(w), styles["WarnBox"]))
    else:
        story.append(_p("Not available — no trained models to recommend.", styles["Body"]))

    # ==========================================================
    # 6. Feature Importance
    # ==========================================================
    story.extend(_section_header(6, "Feature Importance", styles))
    fi_rows = (payload.model_results or {}).get("feature_importance") or []
    fi_source = (payload.model_results or {}).get("feature_importance_source", "unavailable")
    if fi_rows:
        best_name = ((payload.model_results or {}).get("best_model") or {}).get("name", "Best Model")
        top_feats = ", ".join(f"{r['feature']} ({r['percent']:.1f}%)" for r in fi_rows[:3])
        story.append(
            _p(
                f"Most influential features from {best_name} ({fi_source.replace('_', ' ')}): {top_feats}.",
                styles["Body"],
            )
        )
        fi_chart = _feature_importance_chart(fi_rows, best_name)
        if fi_chart:
            img = Image(fi_chart, width=5.8 * inch, height=min(3.2, max(2.0, len(fi_rows[:10]) * 0.26 + 0.6)) * inch)
            img.hAlign = "CENTER"
            story.append(
                KeepTogether(
                    [
                        Spacer(1, 0.08 * inch),
                        img,
                        _p("Figure: Normalized feature importance (%).", styles["Center"]),
                    ]
                )
            )
    else:
        story.append(
            _p(
                "Feature importance is not available for this model or training run.",
                styles["Body"],
            )
        )

    # ==========================================================
    # 7. Summary and Recommendations
    # ==========================================================
    story.extend(_section_header(7, "Summary and Recommendations", styles))
    summary_bullets: list[str] = [
        f"Dataset '{payload.filename or 'dataset'}' scored {q_score}/100 on data quality ({orig_rows} original rows).",
    ]
    if syn and not syn.get("warning"):
        summary_bullets.append(
            f"Synthetic data achieved {syn.get('similarity_score', '—')}% statistical similarity; validate privacy separately before external sharing."
        )
    if top3 and payload.model_results:
        best = payload.model_results.get("best_model") or {}
        sk = best.get("score_key") or top3[0]["score_key"]
        b_score = (best.get("metrics") or {}).get(sk, top3[0]["score"])
        summary_bullets.append(
            f"Top AutoML model is {best.get('name', top3[0]['model'])} ({_metric_label(sk)}: {_format_metric(b_score, sk)})."
        )
    if payload.insights and payload.insights.get("insights"):
        for line in payload.insights["insights"][:3]:
            summary_bullets.append(str(line))

    for b in summary_bullets:
        story.append(_p(f"• {b}", styles["Body"]))

    doc.build(story, onFirstPage=_draw_footer, onLaterPages=_draw_footer)
    return buf.getvalue()
