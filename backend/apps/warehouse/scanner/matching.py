from __future__ import annotations

import re
from difflib import SequenceMatcher
from common.normalization import ar_normalize

from ..models import Pallet, Piece
from .barcodes import gtin_variants


def existing_item_names() -> tuple[str, ...]:
    names = set(
        Pallet.objects.values_list("item_name", flat=True)[:5000]
    )
    names.update(Piece.objects.values_list("item_name", flat=True)[:5000])
    cleaned = sorted({name.strip() for name in names if name and name.strip()})
    return tuple(cleaned)


def _tokens(value: str) -> set[str]:
    return {
        token
        for token in re.split(r"[^a-z0-9\u0600-\u06FF]+", ar_normalize(value))
        if token
    }


def similarity(left: str, right: str) -> float:
    left_norm = ar_normalize(left)
    right_norm = ar_normalize(right)
    if not left_norm or not right_norm:
        return 0.0
    if left_norm == right_norm:
        return 1.0

    score = SequenceMatcher(None, left_norm, right_norm).ratio()
    left_tokens = _tokens(left)
    right_tokens = _tokens(right)
    if left_tokens and right_tokens:
        overlap = len(left_tokens & right_tokens) / len(left_tokens | right_tokens)
        score = max(score, overlap)
        if left_norm in right_norm or right_norm in left_norm:
            shorter = min(len(left_norm), len(right_norm))
            if shorter >= 5:
                score = max(score, 0.9)
    return score


def match_item_name(raw: str, limit: int = 5) -> list[dict]:
    if not raw:
        return []
    scored = []
    for name in existing_item_names():
        score = similarity(raw, name)
        if score >= 0.5:
            scored.append({"item_name": name, "score": round(score, 3)})
    scored.sort(key=lambda item: item["score"], reverse=True)
    return scored[:limit]


def match_gtin(gtin: str | None) -> dict | None:
    if not gtin:
        return None
    variants = gtin_variants(gtin)

    pallet = (
        Pallet.objects.filter(gtin__in=variants)
        .select_related("company")
        .order_by("-updated_at")
        .first()
    )
    if pallet is not None:
        return {
            "source": "pallet",
            "id": str(pallet.pk),
            "item_name": pallet.item_name,
            "batch_code": pallet.batch_code,
            "expiry_date": pallet.expiry_date.isoformat()
            if pallet.expiry_date
            else None,
            "company_name": pallet.company.name if pallet.company else None,
            "location_code": pallet.location_code,
        }

    piece = (
        Piece.objects.filter(gtin__in=variants)
        .select_related("company")
        .order_by("-updated_at")
        .first()
    )
    if piece is not None:
        return {
            "source": "piece",
            "id": str(piece.pk),
            "item_name": piece.item_name,
            "batch_code": piece.batch_code,
            "expiry_date": piece.expiry_date.isoformat()
            if piece.expiry_date
            else None,
            "company_name": piece.company.name if piece.company else None,
            "location_code": piece.storage_location,
        }

    return None
