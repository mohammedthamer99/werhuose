import os
import shutil
from decimal import Decimal
from io import BytesIO

import cv2
import numpy as np
import zxingcpp
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from PIL import Image, ImageDraw, ImageFont
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.warehouse.models import Company, Pallet
from apps.warehouse.scanner.barcodes import gs1_date, normalize_gtin, parse_gs1
from apps.warehouse.scanner.extract import (
    extract_batch,
    extract_expiry,
    extract_name_text,
)

URL = "/api/scanner/analyze/"
FONT_PATH = "/System/Library/Fonts/Supplemental/Arial.ttf"


def _line(text: str, confidence: float = 0.9, top: int = 0) -> dict:
    return {
        "text": text,
        "confidence": confidence,
        "box": (0, top, 400, top + 30),
    }


def _png_bytes(image: np.ndarray) -> bytes:
    ok, buffer = cv2.imencode(".png", image)
    assert ok
    return buffer.tobytes()


def _barcode_image(
    payload,
    fmt=zxingcpp.BarcodeFormat.DataMatrix,
    padding: int = 40,
) -> np.ndarray:
    code = np.array(zxingcpp.write_barcode(fmt, payload))
    canvas = np.full(
        (code.shape[0] + padding * 2, code.shape[1] + padding * 2),
        255,
        dtype=np.uint8,
    )
    canvas[
        padding : padding + code.shape[0],
        padding : padding + code.shape[1],
    ] = code
    return cv2.cvtColor(canvas, cv2.COLOR_GRAY2BGR)


def _text_and_barcode_image() -> np.ndarray:
    font = ImageFont.truetype(FONT_PATH, 34)
    canvas = Image.new("RGB", (760, 540), "white")
    draw = ImageDraw.Draw(canvas)
    draw.text((30, 20), "TENSART 16mg", fill="black", font=font)
    draw.text((30, 80), "Film-coated tablets", fill="black", font=font)
    draw.text((30, 160), "BATCH NO: 26C193", fill="black", font=font)
    draw.text((30, 220), "MFG 02/2026", fill="black", font=font)
    draw.text((30, 280), "EXP 05/2028", fill="black", font=font)
    code = np.array(
        zxingcpp.write_barcode(
            zxingcpp.BarcodeFormat.EAN13,
            "5901234123457",
            width=360,
            height=110,
        )
    )
    image = cv2.cvtColor(np.array(canvas), cv2.COLOR_RGB2BGR)
    height, width = code.shape[:2]
    image[360 : 360 + height, 30 : 30 + width] = cv2.cvtColor(
        code, cv2.COLOR_GRAY2BGR
    )
    return image


class Gs1ParsingTests(TestCase):
    def test_parse_gs1_with_ai_17_and_10(self):
        parsed = parse_gs1("01062812345678901728020510ABC123")
        self.assertEqual(parsed["01"], "06281234567890")
        self.assertEqual(parsed["17"], "280205")
        self.assertEqual(parsed["10"], "ABC123")

    def test_parse_gs1_with_group_separator(self):
        parsed = parse_gs1("010628123456789010ABC123<GS>17280205")
        self.assertEqual(parsed["10"], "ABC123")
        self.assertEqual(parsed["17"], "280205")

    def test_gs1_date_handles_end_of_month(self):
        self.assertEqual(gs1_date("280200"), "2028-02-29")
        self.assertEqual(gs1_date("281300"), None)

    def test_normalize_gtin_variants(self):
        self.assertEqual(normalize_gtin("5901234123457"), "5901234123457")
        self.assertIsNone(normalize_gtin("123"))


class ExtractExpiryTests(TestCase):
    def test_ignores_manufacturing_date(self):
        lines = [_line("MFG 02/2026", 0.95)]
        self.assertIsNone(extract_expiry(lines))

    def test_extracts_labelled_expiry(self):
        result = extract_expiry([_line("EXP 05/2028", 0.95)])
        self.assertIsNotNone(result)
        self.assertEqual(result["value"], "2028-05-31")
        self.assertGreaterEqual(result["confidence"], 0.55)

    def test_expiry_on_line_below_label(self):
        lines = [_line("EXP DATE", 0.9, top=0), _line("17/05/2028", 0.9, top=40)]
        result = extract_expiry(lines)
        self.assertIsNotNone(result)
        self.assertEqual(result["value"], "2028-05-17")

    def test_month_year_short_format(self):
        result = extract_expiry([_line("USE BEFORE 05/28", 0.9)])
        self.assertIsNotNone(result)
        self.assertEqual(result["value"], "2028-05-31")

    def test_invalid_dates_are_rejected(self):
        self.assertIsNone(extract_expiry([_line("EXP 31/02/2028", 0.9)]))
        self.assertIsNone(extract_expiry([_line("EXP 05/1820", 0.9)]))

    def test_prefers_expiry_over_manufacturing_on_same_line(self):
        result = extract_expiry([_line("MFG 02/2026 EXP 05/2028", 0.95)])
        self.assertIsNotNone(result)
        self.assertEqual(result["value"], "2028-05-31")


class ExtractBatchTests(TestCase):
    def test_extracts_batch_after_label(self):
        result = extract_batch([_line("BATCH NO: 26C193")])
        self.assertIsNotNone(result)
        self.assertEqual(result["value"], "26C193")

    def test_extracts_arabic_batch_label(self):
        result = extract_batch([_line("رقم الباج 26C193")])
        self.assertIsNotNone(result)
        self.assertEqual(result["value"], "26C193")

    def test_does_not_guess_unlabelled_text(self):
        self.assertIsNone(extract_batch([_line("TENSART 16mg")]))

    def test_rejects_date_like_batch(self):
        self.assertIsNone(extract_batch([_line("BATCH 05/2028")]))


class ExtractNameTests(TestCase):
    def test_picks_medicine_name(self):
        lines = [_line("TENSART 16mg", 0.95)]
        result = extract_name_text(lines)
        self.assertIsNotNone(result)
        self.assertEqual(result["value"], "TENSART 16mg")

    def test_skips_labels(self):
        lines = [_line("EXP 05/2028", 0.95)]
        self.assertIsNone(extract_name_text(lines))


class ScannerApiTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_superuser(
            email="scanner@example.com",
            password="ScannerPassword!2026",
        )
        self.company = Company.objects.create(name="شركة النور")

    def auth(self):
        client = APIClient()
        response = client.post(
            "/api/auth/login/",
            {"email": self.user.email, "password": "ScannerPassword!2026"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {response.json()['access']}"
        )
        return client

    def upload(self, client, image: np.ndarray):
        file = SimpleUploadedFile(
            "medicine.png",
            _png_bytes(image),
            content_type="image/png",
        )
        return client.post(URL, {"image": file}, format="multipart")

    def test_requires_authentication(self):
        response = APIClient().post(URL, {}, format="multipart")
        self.assertEqual(response.status_code, 401)

    def test_requires_image(self):
        response = self.auth().post(URL, {}, format="multipart")
        self.assertEqual(response.status_code, 400)

    def test_rejects_invalid_image(self):
        file = SimpleUploadedFile(
            "note.txt", b"not an image", content_type="image/png"
        )
        response = self.auth().post(URL, {"image": file}, format="multipart")
        self.assertEqual(response.status_code, 400)

    def test_gs1_datamatrix_returns_batch_and_expiry(self):
        image = _barcode_image(
            b"010628123456789010ABC123\x1d17280205"
        )
        response = self.upload(self.auth(), image)
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["gtin"]["value"], "06281234567890")
        self.assertEqual(payload["batch_code"]["value"], "ABC123")
        self.assertEqual(payload["expiry_date"]["value"], "2028-02-05")
        self.assertGreater(payload["batch_code"]["confidence"], 0.9)
        self.assertEqual(Pallet.objects.count(), 0)

    def test_gtin_match_uses_catalog_name(self):
        Pallet.objects.create(
            row_code="A",
            position_number=1,
            level_number=1,
            company=self.company,
            item_name="TENSART 16mg",
            batch_code="OLD123",
            gtin="06281234567890",
            quantity=Decimal("10"),
        )
        image = _barcode_image("01062812345678901728020510ABC123")
        response = self.upload(self.auth(), image)
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["medicine_name"]["value"], "TENSART 16mg")
        self.assertEqual(payload["medicine_name"]["source"], "catalog_gtin")
        self.assertTrue(payload["medicine_name"]["matched"])

    @override_settings(TESSERACT_LANGS="eng")
    def test_printed_box_text_extracts_all_fields(self):
        if not shutil.which("tesseract") or not os.path.exists(FONT_PATH):
            self.skipTest("Tesseract/font not available")
        response = self.upload(self.auth(), _text_and_barcode_image())
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["medicine_name"]["value"], "TENSART 16mg")
        self.assertEqual(payload["batch_code"]["value"], "26C193")
        self.assertEqual(payload["expiry_date"]["value"], "2028-05-31")
        self.assertNotEqual(payload["expiry_date"]["value"], "2026-02-28")
