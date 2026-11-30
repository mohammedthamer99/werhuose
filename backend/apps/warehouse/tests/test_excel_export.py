from decimal import Decimal
from io import BytesIO

from django.core.cache import cache
from django.test import TestCase
from openpyxl import load_workbook
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.warehouse.excel_export import HEADER
from apps.warehouse.models import Company, Pallet

URL = "/api/reports/inventory/excel/"


class InventoryExcelTests(TestCase):
    def setUp(self):
        cache.clear()
        self.admin = User.objects.create_superuser(
            email="admin@example.com",
            password="AdminPassword!2026",
        )
        self.employee = User.objects.create_user(
            email="employee@example.com",
            password="EmployeePassword!2026",
        )
        self.company = Company.objects.create(name="شركة النور")
        self.pallet = Pallet.objects.create(
            row_code="A",
            position_number=1,
            level_number=1,
            company=self.company,
            item_name="باراسيتامول",
            batch_code="B1",
            quantity=Decimal("10.00"),
            status="normal",
        )

    def auth(self, user, password):
        client = APIClient()
        response = client.post(
            "/api/auth/login/",
            {"email": user.email, "password": password},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {response.json()['access']}"
        )
        return client

    def test_requires_authentication(self):
        response = APIClient().get(URL)
        self.assertEqual(response.status_code, 401)

    def test_admin_only(self):
        client = self.auth(self.employee, "EmployeePassword!2026")
        response = client.get(URL)
        self.assertEqual(response.status_code, 403)

    def test_accepts_binary_accept_header(self):
        client = self.auth(self.admin, "AdminPassword!2026")
        response = client.get(URL, HTTP_ACCEPT="application/octet-stream")
        self.assertEqual(response.status_code, 200)

    def test_downloads_inventory_workbook(self):
        client = self.auth(self.admin, "AdminPassword!2026")
        response = client.get(URL)

        self.assertEqual(response.status_code, 200)
        self.assertIn(
            "spreadsheetml.sheet",
            response["Content-Type"],
        )
        self.assertIn("attachment", response["Content-Disposition"])
        self.assertIn(".xlsx", response["Content-Disposition"])

        workbook = load_workbook(BytesIO(response.content))
        sheet = workbook.active

        self.assertEqual(sheet.title, "المخزون")
        self.assertEqual(
            [cell.value for cell in sheet[1]],
            HEADER,
        )
        self.assertEqual(sheet.max_row, 2)
        self.assertEqual(sheet.max_column, 5)
        self.assertEqual(sheet.cell(row=2, column=1).value, "A-01-01")
        self.assertEqual(sheet.cell(row=2, column=2).value, "باراسيتامول")
        self.assertEqual(sheet.cell(row=2, column=3).value, "B1")
        self.assertEqual(sheet.cell(row=2, column=4).value, 10)
        self.assertEqual(sheet.freeze_panes, "A2")
