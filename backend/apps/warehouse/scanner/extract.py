from __future__ import annotations

import calendar
import re
from datetime import date

from .barcodes import normalize_digits

EXPIRY_LABELS = re.compile(
    r"(EXP(?:IRY|IRES|\.?\s*DATE)?|USE\s*BEFORE|BEST\s*BEFORE|"
    r"تاريخ\s*الانتهاء|تاريخ\s*الإنتهاء|الانتهاء|الإنتهاء|"
    r"ينتهي|صلاحية|الصلاحية)",
    re.IGNORECASE,
)
MFG_LABELS = re.compile(
    r"(MFG|MFD|MANUFACTURED|MANUFACTURING|PROD(?:UCTION|UCED)?|"
    r"تاريخ\s*الإنتاج|تاريخ\s*الانتاج|الإنتاج|الانتاج|التصنيع|صنع)",
    re.IGNORECASE,
)
BATCH_LABELS = re.compile(
    r"\b(?P<label>BATCH(?:\s*(?:NO|NUMBER|#|CODE))?|LOT(?:\s*(?:NO|NUMBER|#))?|"
    r"B\.?\s*NO\.?|BN|رقم\s*الباج|الباج|التشغيلة|رقم\s*التشغيلة|باتش)",
    re.IGNORECASE,
)
BATCH_VALUE = re.compile(r"[A-Za-z0-9][A-Za-z0-9\-./]{1,24}")

MONTHS = {
    "JAN": 1,
    "FEB": 2,
    "MAR": 3,
    "APR": 4,
    "MAY": 5,
    "JUN": 6,
    "JUL": 7,
    "AUG": 8,
    "SEP": 9,
    "OCT": 10,
    "NOV": 11,
    "DEC": 12,
}

NAME_HINTS = re.compile(
    r"(MG|ML|MCG|GM|G\b|TABLET|CAPSULE|SYRUP|SUSPENSION|INJECTION|"
    r"CREAM|OINTMENT|DROPS|أقراص|كبسولات|شراب|معلق|حقن|مرهم|كريم|قطرة)",
    re.IGNORECASE,
)
NOISE_LABELS = re.compile(
    r"(EXPIRY|EXP\.?\s*DATE|USE\s*BEFORE|BATCH|LOT|MFG|MFD|PROD|GTIN|"
    r"BARCODE|NDC|STORAGE|KEEP|WARNING|DOSE|تاريخ\s*الانتهاء|"
    r"تاريخ\s*الإنتاج|رقم\s*الباج|التشغيلة|الصلاحية)",
    re.IGNORECASE,
)


def _expand_year(value: str) -> int | None:
    if len(value) == 2:
        number = int(value)
        return 2000 + number if number <= 79 else 1900 + number
    if len(value) == 4:
        return int(value)
    return None


def _safe_date(year: int, month: int, day: int) -> date | None:
    if not 1990 <= year <= 2100:
        return None
    try:
        return date(year, month, day)
    except ValueError:
        return None


def _month_end(year: int, month: int) -> date | None:
    if not 1990 <= year <= 2100 or not 1 <= month <= 12:
        return None
    return date(year, month, calendar.monthrange(year, month)[1])


def find_dates(text: str) -> list[dict]:
    normalized = normalize_digits(text)
    candidates: list[dict] = []
    occupied: list[tuple[int, int]] = []

    def overlaps(start: int, end: int) -> bool:
        return any(start < other_end and end > other_start for other_start, other_end in occupied)

    def add(value: date | None, precision: str, start: int, end: int, ambiguous: bool = False):
        if value is None or overlaps(start, end):
            return
        candidates.append(
            {
                "value": value,
                "precision": precision,
                "start": start,
                "end": end,
                "ambiguous": ambiguous,
            }
        )
        occupied.append((start, end))

    for match in re.finditer(
        r"\b(?P<y>\d{4})[-/.](?P<m>\d{1,2})[-/.](?P<d>\d{1,2})\b",
        normalized,
    ):
        y, m, d = int(match.group("y")), int(match.group("m")), int(match.group("d"))
        add(_safe_date(y, m, d), "day", match.start(), match.end())

    for match in re.finditer(
        r"\b(?P<d>\d{1,2})[-/.](?P<m>\d{1,2})[-/.](?P<y>\d{2,4})\b",
        normalized,
    ):
        if overlaps(match.start(), match.end()):
            continue
        d, m = int(match.group("d")), int(match.group("m"))
        y = _expand_year(match.group("y"))
        if y is None:
            continue
        ambiguous = False
        if m > 12 and d <= 12:
            d, m = m, d
            ambiguous = True
        elif d <= 12 and m <= 12:
            ambiguous = True
        add(_safe_date(y, m, d), "day", match.start(), match.end(), ambiguous)

    for match in re.finditer(
        r"(?<![\d/.\-])\b(?P<m>\d{1,2})[-/.](?P<y>\d{4})\b",
        normalized,
    ):
        if overlaps(match.start(), match.end()):
            continue
        m, y = int(match.group("m")), int(match.group("y"))
        add(_month_end(y, m), "month", match.start(), match.end())

    for match in re.finditer(
        r"(?<![\d/.\-])\b(?P<m>\d{1,2})[-/.](?P<y>\d{2})\b",
        normalized,
    ):
        if overlaps(match.start(), match.end()):
            continue
        m, y = int(match.group("m")), _expand_year(match.group("y"))
        if y is None:
            continue
        add(_month_end(y, m), "month", match.start(), match.end(), ambiguous=True)

    month_pattern = "|".join(MONTHS)
    for match in re.finditer(
        rf"\b(?P<d>\d{{1,2}})\s*(?P<mon>{month_pattern})[A-Za-z]*\s*(?P<y>\d{{2,4}})\b",
        normalized,
        re.IGNORECASE,
    ):
        if overlaps(match.start(), match.end()):
            continue
        day = int(match.group("d"))
        month = MONTHS[match.group("mon").upper()]
        year = _expand_year(match.group("y"))
        if year is None:
            continue
        add(_safe_date(year, month, day), "day", match.start(), match.end())

    for match in re.finditer(
        rf"\b(?P<mon>{month_pattern})[A-Za-z]*\s*(?P<y>\d{{4}})\b",
        normalized,
        re.IGNORECASE,
    ):
        if overlaps(match.start(), match.end()):
            continue
        month = MONTHS[match.group("mon").upper()]
        year = int(match.group("y"))
        add(_month_end(year, month), "month", match.start(), match.end())

    for match in re.finditer(r"\b(?P<y>20\d{2})(?P<m>\d{2})(?P<d>\d{2})\b", normalized):
        if overlaps(match.start(), match.end()):
            continue
        y, m, d = int(match.group("y")), int(match.group("m")), int(match.group("d"))
        add(_safe_date(y, m, d), "day", match.start(), match.end())

    for match in re.finditer(r"\b(?P<m>0[1-9]|1[0-2])(?P<y>20\d{2})\b", normalized):
        if overlaps(match.start(), match.end()):
            continue
        m, y = int(match.group("m")), int(match.group("y"))
        add(_month_end(y, m), "month", match.start(), match.end())

    return candidates


def _nearest_label_distance(text: str, start: int, pattern: re.Pattern) -> int | None:
    distances: list[int] = []
    for match in pattern.finditer(text):
        if match.end() <= start:
            distances.append(start - match.end())
        elif match.start() >= start:
            distances.append(match.start() - start)
    return min(distances) if distances else None


def extract_expiry(lines: list[dict]) -> dict | None:
    best: dict | None = None
    for index, line in enumerate(lines):
        text = line["text"]
        line_confidence = line["confidence"]
        previous_text = lines[index - 1]["text"] if index > 0 else ""

        for candidate in find_dates(text):
            expiry_distance = _nearest_label_distance(
                text, candidate["start"], EXPIRY_LABELS
            )
            mfg_distance = _nearest_label_distance(
                text, candidate["start"], MFG_LABELS
            )
            if mfg_distance is not None and (
                expiry_distance is None or mfg_distance < expiry_distance
            ):
                continue

            labelled = expiry_distance is not None and expiry_distance <= 24
            if (
                not labelled
                and EXPIRY_LABELS.search(previous_text)
                and index > 0
                and (lines[index - 1]["box"][3] <= line["box"][1] + 8)
            ):
                labelled = True

            base = 0.9 if candidate["precision"] == "day" else 0.82
            if candidate["ambiguous"]:
                base -= 0.06
            score = base * (0.55 + 0.45 * line_confidence)
            if labelled:
                score += 0.08
            if text.strip() == text.strip(" "):
                score += 0.02
            score = max(0.0, min(0.98, score))

            if score < 0.55:
                continue

            record = {
                "value": candidate["value"].isoformat(),
                "confidence": round(score, 3),
                "source": "ocr_expiry_label" if labelled else "ocr_expiry",
                "raw": text,
                "precision": candidate["precision"],
            }
            if best is None or record["confidence"] > best["confidence"]:
                best = record
    return best


def _clean_batch_value(value: str, known_gtin: str | None) -> str | None:
    cleaned = value.strip(" .,:;#/-")
    if not cleaned:
        return None
    cleaned = re.split(r"\s+", cleaned)[0]
    if not 2 <= len(cleaned) <= 30:
        return None
    if not re.search(r"[A-Za-z0-9]", cleaned):
        return None
    if not re.search(r"\d", cleaned):
        return None
    if re.fullmatch(r"\d{6}", cleaned):
        return None
    if known_gtin and cleaned == known_gtin:
        return None
    if find_dates(cleaned):
        return None
    return cleaned


def extract_batch(lines: list[dict], known_gtin: str | None = None) -> dict | None:
    best: dict | None = None
    for index, line in enumerate(lines):
        text = line["text"]
        for match in BATCH_LABELS.finditer(text):
            remainder = text[match.end() :]
            remainder = re.sub(r"^[\s:#\-]+", "", remainder)
            value_match = BATCH_VALUE.search(remainder)
            value = _clean_batch_value(
                value_match.group(0) if value_match else "",
                known_gtin,
            )
            source = "ocr_batch_label"
            confidence = line["confidence"] * 0.9 + 0.06

            if not value and index + 1 < len(lines):
                next_line = lines[index + 1]
                candidate = _clean_batch_value(next_line["text"], known_gtin)
                if candidate:
                    value = candidate
                    source = "ocr_batch_next_line"
                    confidence = min(confidence, next_line["confidence"] * 0.85)
                elif (next_line["box"][1] - line["box"][3]) > 40:
                    continue
            elif not value and index > 0:
                previous_line = lines[index - 1]
                candidate = _clean_batch_value(previous_line["text"], known_gtin)
                if candidate and len(previous_line["text"]) <= 24:
                    value = candidate
                    source = "ocr_batch_previous_line"
                    confidence = min(confidence, previous_line["confidence"] * 0.8)

            if not value:
                continue

            confidence = max(0.0, min(0.96, confidence))
            if confidence < 0.5:
                continue

            record = {
                "value": value,
                "confidence": round(confidence, 3),
                "source": source,
                "raw": text,
            }
            if best is None or record["confidence"] > best["confidence"]:
                best = record
    return best


def extract_name_text(lines: list[dict]) -> dict | None:
    if not lines:
        return None
    max_bottom = max(line["box"][3] for line in lines) or 1
    best: dict | None = None
    for line in lines:
        text = re.sub(r"\s+", " ", line["text"]).strip(" .,:;|-_")
        if not 3 <= len(text) <= 90:
            continue
        if NOISE_LABELS.search(text):
            continue
        letters = len(re.findall(r"[A-Za-z\u0600-\u06FF]", text))
        digits = len(re.findall(r"\d", text))
        if letters < 4 or letters < digits:
            continue
        if find_dates(text) and len(text) <= 14:
            continue

        top = line["box"][1]
        position_bonus = 0.08 if top <= max_bottom * 0.45 else 0.0
        hint_bonus = 0.05 if NAME_HINTS.search(text) else 0.0
        score = (
            line["confidence"] * 0.75
            + position_bonus
            + hint_bonus
            + min(0.1, letters / 200)
        )
        score = max(0.0, min(0.86, score))
        if score < 0.45:
            continue

        record = {
            "value": text,
            "confidence": round(score, 3),
            "source": "ocr_name",
            "raw": line["text"],
        }
        if best is None or record["confidence"] > best["confidence"]:
            best = record
    return best
