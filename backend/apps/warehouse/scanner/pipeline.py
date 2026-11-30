from __future__ import annotations

import time

import numpy as np

from .barcodes import decode_barcodes
from .extract import extract_batch, extract_expiry, extract_name_text
from .matching import match_gtin, match_item_name
from .ocr import extract_text


def _field(value, confidence, source, **extra) -> dict:
    payload = {
        "value": value,
        "confidence": round(float(confidence), 3) if value else 0.0,
        "source": source,
    }
    payload.update(extra)
    return payload


def analyze_image(bgr: np.ndarray, hint: str | None = None) -> dict:
    started = time.perf_counter()
    warnings: list[str] = []

    barcodes = decode_barcodes(bgr)
    lines, ocr_warnings = extract_text(bgr)
    warnings.extend(ocr_warnings)

    best_gtin = None
    best_gtin_confidence = 0.0
    gs1_batch = None
    gs1_expiry = None
    for hit in barcodes:
        if hit.gtin and hit.confidence >= best_gtin_confidence:
            best_gtin = hit.gtin
            best_gtin_confidence = hit.confidence
        if hit.batch and (gs1_batch is None or hit.confidence > gs1_batch["confidence"]):
            gs1_batch = {
                "value": hit.batch,
                "confidence": hit.confidence,
                "source": "gs1_ai_10",
                "raw": hit.text,
            }
        if hit.expiry and (
            gs1_expiry is None or hit.confidence > gs1_expiry["confidence"]
        ):
            gs1_expiry = {
                "value": hit.expiry,
                "confidence": hit.confidence,
                "source": "gs1_ai_17",
                "raw": hit.text,
            }

    catalog = match_gtin(best_gtin)

    name_record = extract_name_text(lines)
    candidates = match_item_name(name_record["value"]) if name_record else []
    if catalog and catalog.get("item_name"):
        medicine = _field(
            catalog["item_name"],
            max(0.95, best_gtin_confidence),
            "catalog_gtin",
            matched=True,
        )
    elif name_record:
        top = candidates[0] if candidates else None
        if top and top["score"] >= 0.82:
            medicine = _field(
                top["item_name"],
                min(0.93, name_record["confidence"] + top["score"] * 0.25),
                "ocr_match",
                matched=True,
                raw=name_record["value"],
            )
        else:
            medicine = _field(
                name_record["value"],
                name_record["confidence"],
                "ocr_name",
                matched=False,
            )
    else:
        medicine = _field(None, 0.0, "not_found")

    batch = gs1_batch or extract_batch(lines, best_gtin)
    if batch is None:
        batch = _field(None, 0.0, "not_found")
    else:
        batch = _field(
            batch["value"],
            batch["confidence"],
            batch["source"],
            raw=batch.get("raw"),
        )

    expiry = gs1_expiry or extract_expiry(lines)
    if expiry is None:
        expiry = _field(None, 0.0, "not_found")
    else:
        expiry = _field(
            expiry["value"],
            expiry["confidence"],
            expiry["source"],
            raw=expiry.get("raw"),
        )

    if hint in {"batch", "expiry", "name"} and not {
        "batch": batch,
        "expiry": expiry,
        "name": medicine,
    }[hint]["value"]:
        warnings.append(
            "لم يتم التعرف على الحقل المطلوب، قرّب الكاميرا من الجزء المحدد."
        )

    if best_gtin and catalog is None:
        warnings.append(
            "الباركود غير مسجل سابقاً؛ تم اقتراح الاسم من النص وسيتم التحقق عند المراجعة."
        )

    top_lines = sorted(
        lines, key=lambda line: line["confidence"], reverse=True
    )[:10]

    return {
        "hint": hint,
        "medicine_name": medicine,
        "batch_code": batch,
        "expiry_date": expiry,
        "gtin": _field(best_gtin, best_gtin_confidence, "barcode")
        if best_gtin
        else _field(None, 0.0, "not_found"),
        "catalog": catalog,
        "candidates": candidates,
        "barcodes": [hit.as_dict() for hit in barcodes],
        "ocr": {
            "line_count": len(lines),
            "top_lines": [
                {"text": line["text"], "confidence": round(line["confidence"], 3)}
                for line in top_lines
            ],
        },
        "warnings": warnings,
        "elapsed_ms": round((time.perf_counter() - started) * 1000, 1),
    }
