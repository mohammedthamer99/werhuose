from __future__ import annotations

import calendar
import re
from dataclasses import dataclass, field
from datetime import date

import numpy as np
import zxingcpp

GTIN_LENGTHS = {8, 12, 13, 14}
DATE_AI = {"17", "11", "15"}
FIXED_AI_LENGTHS = {
    "01": 14,
    "11": 6,
    "15": 6,
    "17": 6,
    "20": 2,
}
GS_MARKERS = ("<GS>", "\x1d", "\x1e", "\x04", "|")


@dataclass
class BarcodeHit:
    format: str
    text: str
    raw: str = ""
    gtin: str | None = None
    batch: str | None = None
    expiry: str | None = None
    serial: str | None = None
    confidence: float = 0.9
    metadata: dict = field(default_factory=dict)

    def as_dict(self) -> dict:
        return {
            "format": self.format,
            "text": self.text,
            "gtin": self.gtin,
            "batch": self.batch,
            "expiry": self.expiry,
            "serial": self.serial,
            "confidence": self.confidence,
        }


def normalize_digits(value: str) -> str:
    table = str.maketrans(
        {
            "٠": "0",
            "١": "1",
            "٢": "2",
            "٣": "3",
            "٤": "4",
            "٥": "5",
            "٦": "6",
            "٧": "7",
            "٨": "8",
            "٩": "9",
            "۰": "0",
            "۱": "1",
            "۲": "2",
            "۳": "3",
            "۴": "4",
            "۵": "5",
            "۶": "6",
            "۷": "7",
            "۸": "8",
            "۹": "9",
        }
    )
    return value.translate(table)


def normalize_gs1_text(value: str) -> str:
    text = value
    for marker in GS_MARKERS:
        text = text.replace(marker, "\x1d")
    return text


def normalize_gtin(value: str | None) -> str | None:
    if not value:
        return None
    digits = re.sub(r"\D", "", normalize_digits(value))
    if len(digits) in GTIN_LENGTHS:
        return digits
    return None


def gtin_variants(gtin: str) -> set[str]:
    variants = {gtin}
    stripped = gtin.lstrip("0") or "0"
    variants.add(stripped)
    variants.add(gtin.zfill(14))
    variants.add(gtin.zfill(13))
    variants.add(gtin.zfill(12))
    return {value for value in variants if len(value) in GTIN_LENGTHS}


def gs1_date(value: str) -> str | None:
    digits = re.sub(r"\D", "", normalize_digits(value))
    if len(digits) != 6:
        return None
    year_two = int(digits[0:2])
    month = int(digits[2:4])
    day = int(digits[4:6])
    year = 2000 + year_two if year_two <= 49 else 1900 + year_two
    if not 1 <= month <= 12:
        return None
    if day == 0:
        day = calendar.monthrange(year, month)[1]
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        return None


def parse_gs1(value: str) -> dict[str, str]:
    text = normalize_gs1_text(normalize_digits(value))
    result: dict[str, str] = {}
    index = 0
    length = len(text)
    while index < length:
        char = text[index]
        if char.isspace() or char == "\x1d":
            index += 1
            continue

        matched_ai = None
        for ai in ("01", "17", "11", "15", "10", "21", "20"):
            if text.startswith(ai, index):
                matched_ai = ai
                break

        if matched_ai is None:
            index += 1
            continue

        cursor = index + len(matched_ai)
        fixed_length = FIXED_AI_LENGTHS.get(matched_ai)
        if fixed_length is not None:
            result[matched_ai] = text[cursor : cursor + fixed_length]
            index = cursor + fixed_length
            continue

        end = text.find("\x1d", cursor)
        if end == -1:
            end = length
        result[matched_ai] = text[cursor:end].strip()
        index = end

    return result


def _clean_batch(value: str | None) -> str | None:
    if not value:
        return None
    cleaned = re.sub(r"[^A-Za-z0-9\-./]", "", normalize_digits(value)).strip(" .-/")
    if not cleaned or len(cleaned) < 2 or len(cleaned) > 30:
        return None
    if not re.search(r"\d", cleaned):
        return None
    if re.fullmatch(r"\d{6}", cleaned):
        return None
    return cleaned


def _parse_text(text: str) -> dict:
    ais = parse_gs1(text)
    gtin = normalize_gtin(ais.get("01")) or normalize_gtin(text)
    batch = _clean_batch(ais.get("10"))
    expiry_raw = ais.get("17") or ais.get("15")
    expiry = gs1_date(expiry_raw) if expiry_raw else None
    serial = _clean_batch(ais.get("21"))
    return {
        "gtin": gtin,
        "batch": batch,
        "expiry": expiry,
        "serial": serial,
        "ais": ais,
    }


def decode_barcodes(bgr: np.ndarray) -> list[BarcodeHit]:
    hits: list[BarcodeHit] = []
    try:
        results = zxingcpp.read_barcodes(bgr)
    except Exception:
        return hits

    for result in results:
        text = getattr(result, "text", "") or ""
        raw_bytes = getattr(result, "bytes", b"") or b""
        raw = raw_bytes.decode("latin-1", errors="ignore")
        parsed = _parse_text(text)
        if not parsed["gtin"] and not parsed["batch"] and not parsed["expiry"]:
            parsed = _parse_text(raw)

        fmt = str(getattr(result, "format", "unknown")).split(".")[-1]
        confidence = 0.99 if parsed["ais"] else 0.95
        hits.append(
            BarcodeHit(
                format=fmt,
                text=text,
                raw=raw,
                gtin=parsed["gtin"],
                batch=parsed["batch"],
                expiry=parsed["expiry"],
                serial=parsed["serial"],
                confidence=confidence,
                metadata={"ais": parsed["ais"]},
            )
        )
    return hits
