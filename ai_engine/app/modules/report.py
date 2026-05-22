from __future__ import annotations

from dataclasses import dataclass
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


# --- Styling constants ---
PAGE_W, PAGE_H = letter
MARGIN = 0.75 * inch
CONTENT_W = PAGE_W - 2 * MARGIN

COLOR_PRIMARY = colors.HexColor("#1e293b")
COLOR_ACCENT = colors.HexColor("#4f46e5")
COLOR_MUTED = colors.HexColor("#64748b")
COLOR_BORDER = colors.HexColor("#e2e8f0")
COLOR_HEADER_BG = colors.HexColor("#eef2ff")
COLOR_BEST_BG = colors.HexColor("#ecfdf5")


def _p(text: str, style: ParagraphStyle) -> Paragraph:
    return Paragraph(escape(str(text)), style)


def _section_title(text: str, styles) -> list:
    return [
        Spacer(1, 0.22 * inch),
        HRFlowable(width="100%", thickness=1, color=COLOR_BORDER, spaceBefore=6, spaceAfter=10),
        _p(text, styles["SectionTitle"]),
        Spacer(1, 0.12 * inch),
    ]


def _table(data: list[list[str]], col_widths: list[float] | None = None) -> Table:
    t = Table(data, colWidths=col_widths, hAlign="LEFT")
    t.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), COLOR_HEADER_BG),
                ("TEXTCOLOR", (0, 0), (-1, 0), COLOR_PRIMARY),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, 0), 10),
                ("FONTNAME", (0, 1), (-1, -1), "Helvetica"),
                ("FONTSIZE", (0, 1), (-1, -1), 9),
                ("TEXTCOLOR", (0, 1), (-1, -1), COLOR_PRIMARY),
                ("ALIGN", (0, 0), (-1, -1), "LEFT"),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("GRID", (0, 0), (-1, -1), 0.5, COLOR_BORDER),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f8fafc")]),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    return t


def _format_metric(score: float, score_key: str) -> str:
    if not isinstance(score, (int, float)):
        return "—"
    sk = score_key.lower()
    if sk in {"accuracy", "f1", "precision", "recall"} and 0 <= score <= 1:
        return f"{score * 100:.1f}%"
    return f"{score:.3f}"


def _metric_label(score_key: str) -> str:
    return {
        "accuracy": "Accuracy",
        "f1": "F1 Score",
        "precision": "Precision",
        "recall": "Recall",
        "r2": "R² Score",
        "mae": "MAE",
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
        score = float((m.get("metrics") or {}).get(score_key, -1e9))
        rows.append({"model": m.get("model", "—"), "score": score, "score_key": score_key})
    rows.sort(key=lambda r: r["score"], reverse=True)
    return rows[:limit]


def _model_strength(name: str) -> str:
    n = name.lower()
    if "random forest" in n:
        return "handles non-linear feature interactions and is robust on tabular data"
    if "xgboost" in n or "gradient boosting" in n:
        return "excels at structured datasets with complex patterns via boosted trees"
    if "logistic" in n or "linear" in n:
        return "provides an interpretable baseline but may underfit non-linear structure"
    if "svm" in n or "svr" in n:
        return "can model non-linear boundaries with kernels but is sensitive to scaling"
    if "knn" in n:
        return "relies on local neighborhoods and feature similarity"
    if "decision tree" in n:
        return "is interpretable but prone to overfitting without ensembling"
    return "achieved the strongest validation score on this dataset"


def _recommendation_paragraph(model_results: dict[str, Any] | None, top3: list[dict[str, Any]]) -> str:
    if not model_results or not top3:
        return (
            "Model training results were not available for this report. "
            "Run AutoML training with a target column selected to generate a recommendation."
        )
    best = model_results.get("best_model") or {}
    name = best.get("name") or top3[0]["model"]
    score_key = best.get("score_key") or top3[0]["score_key"]
    score = float((best.get("metrics") or {}).get(score_key, top3[0]["score"]))
    label = _metric_label(score_key)
    formatted = _format_metric(score, score_key)

    parts = [
        f"{name} was selected because it achieved the highest {label.lower()} ({formatted}) "
        f"compared to the other trained models on this dataset.",
        _model_strength(name).capitalize() + ".",
    ]
    if len(top3) >= 2:
        second = top3[1]
        gap = score - float(second["score"])
        parts.append(
            f"It outperformed the runner-up ({second['model']}, "
            f"{_format_metric(float(second['score']), score_key)}) by "
            f"{_format_metric(gap, score_key)}."
        )
    problem = model_results.get("problem_type")
    if problem:
        parts.append(f"The task was detected as {problem}, and this model was ranked using {label}.")
    return " ".join(parts)


def _model_chart_image(top3: list[dict[str, Any]]) -> BytesIO | None:
    if not top3:
        return None
    try:
        import matplotlib

        matplotlib.use("Agg")
        import matplotlib.pyplot as plt

        names = [r["model"] for r in reversed(top3)]
        scores = [r["score"] for r in reversed(top3)]
        sk = top3[0]["score_key"]
        colors_bar = ["#22c55e" if i == len(names) - 1 else "#6366f1" for i in range(len(names))]

        fig, ax = plt.subplots(figsize=(6.5, 2.8), dpi=120)
        ax.barh(names, scores, color=colors_bar)
        ax.set_xlabel(_metric_label(sk))
        ax.set_title("Top Model Scores", fontsize=11, fontweight="bold")
        if sk in {"accuracy", "f1", "precision", "recall"}:
            ax.set_xlim(0, 1)
            ax.xaxis.set_major_formatter(matplotlib.ticker.PercentFormatter(1.0))
        fig.tight_layout()
        buf = BytesIO()
        fig.savefig(buf, format="png", bbox_inches="tight", facecolor="white")
        plt.close(fig)
        buf.seek(0)
        return buf
    except Exception:
        return None


def generate_pdf(payload: ReportPayload) -> bytes:
    """Build a professionally formatted SynGenX analytics PDF."""
    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=letter,
        leftMargin=MARGIN,
        rightMargin=MARGIN,
        topMargin=MARGIN,
        bottomMargin=MARGIN,
        title=payload.title,
        author="SynGenX",
    )

    styles = getSampleStyleSheet()
    styles.add(
        ParagraphStyle(
            name="ReportTitle",
            parent=styles["Title"],
            fontSize=22,
            textColor=COLOR_PRIMARY,
            spaceAfter=6,
            alignment=TA_LEFT,
        )
    )
    styles.add(
        ParagraphStyle(
            name="ReportSubtitle",
            parent=styles["Normal"],
            fontSize=10,
            textColor=COLOR_MUTED,
            spaceAfter=14,
        )
    )
    styles.add(
        ParagraphStyle(
            name="SectionTitle",
            parent=styles["Heading2"],
            fontSize=14,
            textColor=COLOR_ACCENT,
            spaceBefore=0,
            spaceAfter=0,
        )
    )
    styles.add(
        ParagraphStyle(
            name="Body",
            parent=styles["Normal"],
            fontSize=10,
            leading=14,
            textColor=COLOR_PRIMARY,
        )
    )
    styles.add(
        ParagraphStyle(
            name="ScoreHighlight",
            parent=styles["Heading1"],
            fontSize=26,
            textColor=COLOR_ACCENT,
            alignment=TA_LEFT,
            spaceBefore=4,
            spaceAfter=8,
        )
    )
    styles.add(
        ParagraphStyle(
            name="Center",
            parent=styles["Normal"],
            alignment=TA_CENTER,
            fontSize=9,
            textColor=COLOR_MUTED,
        )
    )

    story: list = []

    # Cover header
    story.append(_p(payload.title, styles["ReportTitle"]))
    story.append(_p("SynGenX — Intelligent Synthetic Database Analytics Report", styles["ReportSubtitle"]))

    # --- 1. Dataset Information ---
    story.extend(_section_title("Dataset Information", styles))

    problem_type = "—"
    if payload.model_results and payload.model_results.get("problem_type"):
        problem_type = str(payload.model_results["problem_type"]).title()

    cols = payload.column_names or []
    col_display = ", ".join(cols[:12])
    if len(cols) > 12:
        col_display += f" … (+{len(cols) - 12} more)"

    ds = payload.dataset_summary
    info_rows = [
        ["Field", "Value"],
        ["Filename", payload.filename or "—"],
        ["Rows", str(ds.get("rows", "—"))],
        ["Columns", str(ds.get("columns", "—"))],
        ["Target column", payload.target_column or "—"],
        ["Dataset type", problem_type],
        ["Column names", col_display or "—"],
    ]
    story.append(_table(info_rows, col_widths=[1.6 * inch, CONTENT_W - 1.6 * inch]))

    # --- 2. Dataset Quality Analysis ---
    story.extend(_section_title("Dataset Quality Analysis", styles))

    q = payload.dataset_quality
    score = q.get("score", "—")
    story.append(_p(f"Dataset Quality Score: {score} / 100", styles["ScoreHighlight"]))

    breakdown = q.get("breakdown") or {}
    cleaning = payload.cleaning_summary
    missing_filled = getattr(cleaning, "missing_values_filled", None)
    if missing_filled is None and isinstance(cleaning, dict):
        missing_filled = cleaning.get("missing_values_filled")
    dup_removed = getattr(cleaning, "duplicate_rows_removed", None)
    if dup_removed is None and isinstance(cleaning, dict):
        dup_removed = cleaning.get("duplicate_rows_removed")

    missing_total = ds.get("missing_total", "—")
    dup_display = dup_removed if dup_removed is not None else "—"

    quality_rows = [
        ["Metric", "Summary"],
        ["Missing values (original)", str(missing_total)],
        ["Missing values filled (preprocessing)", str(missing_filled if missing_filled is not None else "—")],
        ["Duplicate rows removed", str(dup_display)],
        ["Outlier summary", _outlier_summary(payload.analytics)],
        ["Class imbalance", _class_imbalance_summary(q)],
        ["Missing rate", f"{float(breakdown.get('missing_rate', 0)):.2%}" if breakdown else "—"],
        ["Duplicate rate", f"{float(breakdown.get('duplicate_rate', 0)):.2%}" if breakdown else "—"],
    ]
    story.append(_table(quality_rows, col_widths=[2.0 * inch, CONTENT_W - 2.0 * inch]))

    # --- 3. Synthetic Data Validation ---
    story.extend(_section_title("Synthetic Data Validation", styles))

    syn = payload.synthetic_validation
    if syn and syn.get("warning"):
        story.append(_p(str(syn["warning"]), styles["Body"]))
    elif syn:
        sim = syn.get("similarity_score", "—")
        story.append(_p(f"Synthetic Data Similarity Score: {sim}%", styles["ScoreHighlight"]))
        components = syn.get("components") or {}
        syn_rows = [
            ["Validation aspect", "Result"],
            ["Overall similarity", f"{sim}%"],
            [
                "Distribution similarity",
                f"{float(components.get('numeric_distribution', 0)):.1%} (numeric) · "
                f"{float(components.get('categorical_distribution', 0)):.1%} (categorical)",
            ],
            ["Correlation similarity", f"{float(components.get('correlation_similarity', 0)):.3f}"],
            [
                "Statistical validation",
                "KS tests on numeric columns; L1 distance on categorical distributions.",
            ],
        ]
        story.append(_table(syn_rows, col_widths=[2.2 * inch, CONTENT_W - 2.2 * inch]))
    else:
        story.append(
            _p(
                "Synthetic validation was not run for this report. "
                "Enable synthetic generation when creating the report to include similarity metrics.",
                styles["Body"],
            )
        )

    # --- 4. Top Recommended Models ---
    story.extend(_section_title("Top Recommended Models", styles))

    top3 = _top_models(payload.model_results, limit=3)
    if top3:
        sk = top3[0]["score_key"]
        rank_rows = [["Rank", "Model", _metric_label(sk)]]
        for i, r in enumerate(top3, start=1):
            rank_rows.append([str(i), r["model"], _format_metric(r["score"], sk)])
        story.append(_table(rank_rows, col_widths=[0.6 * inch, 2.8 * inch, CONTENT_W - 3.4 * inch]))

        chart_buf = _model_chart_image(top3)
        if chart_buf:
            story.append(Spacer(1, 0.15 * inch))
            img = Image(chart_buf, width=5.5 * inch, height=2.4 * inch)
            img.hAlign = "CENTER"
            story.append(img)
            story.append(Spacer(1, 0.1 * inch))
            story.append(_p("Figure: Top model scores (higher is better).", styles["Center"]))
    else:
        story.append(
            _p(
                "No model training results available. Select a target column and run AutoML training first.",
                styles["Body"],
            )
        )

    # --- 5. Why This Model Was Recommended ---
    story.extend(_section_title("Why This Model Was Recommended", styles))
    story.append(_p(_recommendation_paragraph(payload.model_results, top3), styles["Body"]))

    if payload.insights and payload.insights.get("insights"):
        story.append(Spacer(1, 0.14 * inch))
        story.append(_p("Additional insights:", styles["Body"]))
        for line in payload.insights.get("insights", [])[:6]:
            story.append(_p(f"• {line}", styles["Body"]))

    story.append(Spacer(1, 0.3 * inch))
    story.append(
        _p(
            "Generated by SynGenX AI Engine · Confidential analytics summary",
            styles["Center"],
        )
    )

    doc.build(story)
    return buf.getvalue()
