from __future__ import annotations

import re
from functools import lru_cache

import cv2
import numpy as np
import pytesseract
from django.conf import settings


class OcrUnavailable(Exception):
    pass


@lru_cache(maxsize=1)
def _available_languages() -> set[str]:
    try:
        return set(pytesseract.get_languages(config=""))
    except Exception:
        return set()


def _configure_tesseract() -> None:
    command = (getattr(settings, "TESSERACT_CMD", "") or "").strip()
    if command:
        pytesseract.pytesseract.tesseract_cmd = command


def resolve_languages() -> str:
    _configure_tesseract()
    configured = (getattr(settings, "TESSERACT_LANGS", "ara+eng") or "eng").split(
        "+"
    )
    configured = [item.strip() for item in configured if item.strip()]
    available = _available_languages()
    if not available:
        return "+".join(configured) or "eng"
    selected = [item for item in configured if item in available]
    if not selected:
        selected = ["eng"] if "eng" in available else list(available)[:1]
    return "+".join(selected)


def _deskew(gray: np.ndarray) -> np.ndarray:
    try:
        inverted = cv2.bitwise_not(gray)
        _, binary = cv2.threshold(
            inverted, 0, 255, cv2.THRESH_BINARY | cv2.THRESH_OTSU
        )
        coords = cv2.findNonZero(binary)
        if coords is None:
            return gray
        angle = cv2.minAreaRect(coords)[-1]
        if angle < -45:
            angle = 90 + angle
        elif angle > 45:
            angle = angle - 90
        if abs(angle) < 0.5 or abs(angle) > 15:
            return gray
        height, width = gray.shape[:2]
        matrix = cv2.getRotationMatrix2D((width / 2, height / 2), angle, 1.0)
        return cv2.warpAffine(
            gray,
            matrix,
            (width, height),
            flags=cv2.INTER_CUBIC,
            borderMode=cv2.BORDER_REPLICATE,
        )
    except Exception:
        return gray


def _upscale(gray: np.ndarray) -> np.ndarray:
    height, width = gray.shape[:2]
    longest = max(height, width)
    if longest > 1600:
        scale = 1600 / longest
        return cv2.resize(
            gray,
            (int(width * scale), int(height * scale)),
            interpolation=cv2.INTER_AREA,
        )
    if longest < 900:
        scale = min(2.0, 1400 / max(longest, 1))
        return cv2.resize(
            gray,
            (int(width * scale), int(height * scale)),
            interpolation=cv2.INTER_CUBIC,
        )
    return gray


def _enhance(gray: np.ndarray) -> np.ndarray:
    clahe = cv2.createCLAHE(clipLimit=2.4, tileGridSize=(8, 8))
    enhanced = clahe.apply(gray)
    blurred = cv2.GaussianBlur(enhanced, (0, 0), 3)
    sharpened = cv2.addWeighted(enhanced, 1.6, blurred, -0.6, 0)
    return sharpened


def _adaptive(gray: np.ndarray) -> np.ndarray:
    return cv2.adaptiveThreshold(
        gray,
        255,
        cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv2.THRESH_BINARY,
        31,
        15,
    )


def _otsu(gray: np.ndarray) -> np.ndarray:
    _, binary = cv2.threshold(
        gray, 0, 255, cv2.THRESH_BINARY | cv2.THRESH_OTSU
    )
    return binary


def _run_tesseract(
    image: np.ndarray, languages: str, psm: int = 6
) -> list[dict]:
    try:
        data = pytesseract.image_to_data(
            image,
            lang=languages,
            config=f"--oem 1 --psm {psm}",
            output_type=pytesseract.Output.DICT,
        )
    except pytesseract.TesseractNotFoundError as exc:
        raise OcrUnavailable("Tesseract غير مثبت على الخادم") from exc
    except pytesseract.TesseractError as exc:
        raise OcrUnavailable(str(exc)) from exc

    grouped: dict[tuple, dict] = {}
    count = len(data.get("text", []))
    for index in range(count):
        text = (data["text"][index] or "").strip()
        if not text:
            continue
        try:
            confidence = float(data["conf"][index])
        except (TypeError, ValueError):
            confidence = -1
        if confidence < 0:
            continue
        key = (
            data.get("page_num", [0] * count)[index],
            data.get("block_num", [0] * count)[index],
            data.get("par_num", [0] * count)[index],
            data.get("line_num", [0] * count)[index],
        )
        token = {
            "text": text,
            "confidence": confidence,
            "left": int(data["left"][index]),
            "top": int(data["top"][index]),
            "width": int(data["width"][index]),
            "height": int(data["height"][index]),
        }
        bucket = grouped.setdefault(key, {"tokens": []})
        bucket["tokens"].append(token)

    lines: list[dict] = []
    for bucket in grouped.values():
        tokens = bucket["tokens"]
        if not tokens:
            continue
        text = " ".join(token["text"] for token in tokens)
        text = re.sub(r"\s+", " ", text).strip()
        if len(text) < 2:
            continue
        confidence = sum(token["confidence"] for token in tokens) / len(tokens)
        left = min(token["left"] for token in tokens)
        top = min(token["top"] for token in tokens)
        right = max(token["left"] + token["width"] for token in tokens)
        bottom = max(token["top"] + token["height"] for token in tokens)
        lines.append(
            {
                "text": text,
                "confidence": max(0.0, min(1.0, confidence / 100.0)),
                "box": (left, top, right, bottom),
            }
        )
    return lines


LABEL_HINT = re.compile(
    r"(BATCH|LOT|B\.?\s*NO|EXP|MFG|MFD|PROD|الانتهاء|الإنتهاء|"
    r"الإنتاج|الانتاج|الباج|التشغيلة|صلاحية)",
    re.IGNORECASE,
)


def _refine_label_lines(
    image: np.ndarray, lines: list[dict], languages: str
) -> list[dict]:
    height, width = image.shape[:2]
    extra: list[dict] = []
    seen: set[tuple[int, str]] = set()
    for line in lines:
        if not LABEL_HINT.search(line["text"]):
            continue
        left, top, right, bottom = line["box"]
        key = (top // 12, line["text"].strip().lower())
        if key in seen:
            continue
        seen.add(key)

        pad = 8
        crop = image[
            max(0, top - pad) : min(height, bottom + pad),
            max(0, left - pad) : min(width, right + pad),
        ]
        if crop.size == 0 or crop.shape[0] < 8 or crop.shape[1] < 20:
            continue
        if crop.shape[0] < 64:
            scale = min(3.0, 64 / crop.shape[0])
            crop = cv2.resize(
                crop, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC
            )

        try:
            text = pytesseract.image_to_string(
                crop, lang=languages, config="--oem 1 --psm 7"
            )
        except (pytesseract.TesseractNotFoundError, pytesseract.TesseractError):
            continue
        text = re.sub(r"\s+", " ", text).strip()
        if not text or not LABEL_HINT.search(text):
            continue
        if text.lower() == line["text"].strip().lower():
            continue
        extra.append(
            {
                "text": text,
                "confidence": max(0.9, line["confidence"]),
                "box": line["box"],
            }
        )
    return extra


def _merge_lines(lines: list[dict]) -> list[dict]:
    best: dict[str, dict] = {}
    for line in lines:
        key = re.sub(r"\s+", " ", line["text"]).strip().lower()
        if not key:
            continue
        current = best.get(key)
        if current is None or line["confidence"] > current["confidence"]:
            best[key] = line
    return sorted(best.values(), key=lambda item: (item["box"][1], item["box"][0]))


def extract_text(bgr: np.ndarray) -> tuple[list[dict], list[str]]:
    warnings: list[str] = []
    languages = resolve_languages()
    gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
    gray = _upscale(gray)
    gray = _deskew(gray)
    enhanced = _enhance(gray)

    try:
        lines = _run_tesseract(enhanced, languages, psm=6)
        lines.extend(_run_tesseract(enhanced, languages, psm=11))
        if len(lines) < 3:
            adaptive = _adaptive(enhanced)
            lines.extend(_run_tesseract(adaptive, languages, psm=6))
            lines.extend(_run_tesseract(adaptive, languages, psm=11))
        if len(lines) < 2:
            lines.extend(_run_tesseract(_otsu(enhanced), languages, psm=6))
    except OcrUnavailable as exc:
        warnings.append(f"تعذر تشغيل OCR: {exc}")
        return [], warnings

    lines.extend(_refine_label_lines(enhanced, lines, languages))
    merged = _merge_lines(lines)
    if not merged:
        warnings.append("لم يتم استخراج أي نص واضح من الصورة.")
    return merged, warnings
