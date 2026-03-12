from __future__ import annotations

from dataclasses import dataclass
from io import BytesIO
from typing import Any

from reportlab.lib.pagesizes import letter
from reportlab.lib.units import inch
from reportlab.pdfgen import canvas


@dataclass(frozen=True)
class ReportPayload:
    title: str
    dataset_summary: dict[str, Any]
    dataset_quality: dict[str, Any]
    synthetic_validation: dict[str, Any] | None
    model_results: dict[str, Any] | None
    insights: dict[str, Any] | None


def generate_pdf(payload: ReportPayload) -> bytes:
    """
    Generates a simple, production-safe PDF (no external dependencies besides reportlab).
    In Step 5 we'll enrich this with embedded charts/images.
    """
    buf = BytesIO()
    c = canvas.Canvas(buf, pagesize=letter)
    w, h = letter

    x = 0.75 * inch
    y = h - 0.9 * inch

    c.setFont("Helvetica-Bold", 18)
    c.drawString(x, y, payload.title)
    y -= 0.35 * inch

    c.setFont("Helvetica", 10)
    c.setFillColorRGB(0.2, 0.2, 0.2)
    c.drawString(x, y, "SynGenX Analytics Report")
    c.setFillColorRGB(0, 0, 0)
    y -= 0.3 * inch

    def section(title: str):
        nonlocal y
        if y < 1.2 * inch:
            c.showPage()
            y = h - 0.9 * inch
        c.setFont("Helvetica-Bold", 12)
        c.drawString(x, y, title)
        y -= 0.25 * inch

    def kv_lines(obj: dict[str, Any], keys: list[str]):
        nonlocal y
        c.setFont("Helvetica", 10)
        for k in keys:
            if k not in obj:
                continue
            v = obj.get(k)
            line = f"{k}: {v}"
            c.drawString(x, y, line[:120])
            y -= 0.18 * inch

    section("Dataset Summary")
    kv_lines(
        payload.dataset_summary,
        ["rows", "columns", "missing_total", "missing_rate"],
    )

    section("Dataset Quality Score")
    score = payload.dataset_quality.get("score", "—")
    c.setFont("Helvetica-Bold", 24)
    c.drawString(x, y, f"{score} / 100")
    y -= 0.35 * inch
    c.setFont("Helvetica", 10)
    breakdown = payload.dataset_quality.get("breakdown", {})
    kv_lines(
        breakdown,
        ["missing_rate", "duplicate_rate", "outlier_rate", "high_corr_ratio", "class_imbalance"],
    )

    if payload.synthetic_validation:
        section("Synthetic Data Validation")
        kv_lines(payload.synthetic_validation, ["similarity_score"])

    if payload.model_results:
        section("Model Training Summary")
        best = payload.model_results.get("best_model", {})
        c.setFont("Helvetica", 10)
        c.drawString(x, y, f"Best model: {best.get('name', '—')}")
        y -= 0.18 * inch
        c.drawString(x, y, f"Score key: {best.get('score_key', '—')}")
        y -= 0.25 * inch

    if payload.insights:
        section("AI Insights")
        c.setFont("Helvetica", 10)
        for s in payload.insights.get("insights", [])[:10]:
            c.drawString(x, y, f"- {str(s)[:118]}")
            y -= 0.18 * inch

    c.showPage()
    c.save()
    return buf.getvalue()

