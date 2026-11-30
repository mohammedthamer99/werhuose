from decimal import Decimal

from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.warehouse.models import ActivityLog, Company, Pallet, Piece
from common.normalization import ar_normalize


class WarehouseApiTestBase(TestCase):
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

    def admin_client(self):
        return self.auth(self.admin, "AdminPassword!2026")

    def employee_client(self):
        return self.auth(self.employee, "EmployeePassword!2026")

    def create_pallet(self, **overrides):
        data = {
            "row_code": "A",
            "position_number": 1,
            "level_number": 1,
            "company_name": self.company.name,
            "item_name": "باراسيتامول",
            "batch_code": "B1",
            "quantity": "10.00",
            "status": "normal",
        }
        data.update(overrides)
        return Pallet.objects.create(
            row_code=data["row_code"],
            position_number=data["position_number"],
            level_number=data["level_number"],
            company=self.company,
            item_name=data["item_name"],
            batch_code=data["batch_code"],
            quantity=Decimal(data["quantity"]),
            status=data["status"],
        )


class AuthRequirementTests(WarehouseApiTestBase):
    def test_requires_authentication(self):
        anonymous = APIClient()
        for path in (
            "/api/companies/",
            "/api/pallets/",
            "/api/pieces/",
            "/api/dashboard/stats/",
        ):
            self.assertEqual(anonymous.get(path).status_code, 401)


class CompanyApiTests(WarehouseApiTestBase):
    def test_list_and_with_usage(self):
        pallet = self.create_pallet(quantity="7.00")
        Piece.objects.create(
            company=self.company,
            item_name="قطعة",
            quantity=Decimal("3.00"),
        )
        client = self.employee_client()

        companies = client.get("/api/companies/").json()
        self.assertEqual(companies[0]["name"], self.company.name)

        usage = client.get("/api/companies/with-usage/").json()
        self.assertEqual(usage[0]["pallets_count"], 1)
        self.assertEqual(usage[0]["pieces_count"], 1)
        self.assertEqual(usage[0]["materials_count"], 2)
        self.assertEqual(usage[0]["total_quantity"], 10.0)
        self.assertEqual(pallet.company_id, self.company.pk)

    def test_create_and_resolve(self):
        client = self.employee_client()
        response = client.post(
            "/api/companies/",
            {"name": "شركة جديدة"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertTrue(
            ActivityLog.objects.filter(action_type="company_in").exists()
        )

        resolve = client.post(
            "/api/companies/resolve/",
            {"name": "شركة جديدة"},
            content_type="application/json",
        )
        self.assertEqual(resolve.status_code, 200)
        self.assertEqual(resolve.json()["id"], response.json()["id"])

    def test_duplicate_name_rejected(self):
        client = self.admin_client()
        response = client.post(
            "/api/companies/",
            {"name": "شركة النور"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)

    def test_update_requires_admin(self):
        employee = self.employee_client()
        response = employee.patch(
            f"/api/companies/{self.company.pk}/",
            {"name": "اسم آخر"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 403)

        admin = self.admin_client()
        response = admin.patch(
            f"/api/companies/{self.company.pk}/",
            {"name": "اسم آخر"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        self.company.refresh_from_db()
        self.assertEqual(self.company.name, "اسم آخر")

    def test_delete_linked_company_rejected(self):
        self.create_pallet()
        admin = self.admin_client()
        response = admin.delete(f"/api/companies/{self.company.pk}/")
        self.assertEqual(response.status_code, 400)


class PalletApiTests(WarehouseApiTestBase):
    def test_list_pagination_and_filters(self):
        self.create_pallet(position_number=1, item_name="صنف أ")
        self.create_pallet(position_number=2, item_name="صنف ب", status="hold")
        client = self.employee_client()

        response = client.get("/api/pallets/?page=1&page_size=1")
        body = response.json()
        self.assertEqual(body["total"], 2)
        self.assertEqual(body["pageCount"], 2)
        self.assertEqual(len(body["rows"]), 1)
        self.assertIn("company_name", body["rows"][0])
        self.assertIsInstance(body["rows"][0]["quantity"], float)

        hold = client.get("/api/pallets/?status=hold").json()
        self.assertEqual(hold["total"], 1)

        search = client.get("/api/pallets/?q=صنف أ").json()
        self.assertEqual(search["total"], 1)

    def test_sort_by_location_desc(self):
        self.create_pallet(position_number=1)
        self.create_pallet(position_number=2)
        client = self.employee_client()
        rows = client.get("/api/pallets/?sort=location_desc").json()["rows"]
        self.assertEqual(rows[0]["position_number"], 2)

    def test_create_pallet_logs_activity(self):
        client = self.employee_client()
        response = client.post(
            "/api/pallets/",
            {
                "row_code": "B",
                "position_number": 3,
                "level_number": 2,
                "company_name": "شركة النور",
                "item_name": "مادة",
                "batch_code": "X1",
                "quantity": "5",
                "status": "normal",
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertIn("id", response.json())
        self.assertTrue(
            ActivityLog.objects.filter(
                action_type="pallet_in", source_location="B-03-02"
            ).exists()
        )

    def test_duplicate_location_rejected(self):
        self.create_pallet(position_number=4)
        client = self.employee_client()
        response = client.post(
            "/api/pallets/",
            {
                "row_code": "A",
                "position_number": 4,
                "level_number": 1,
                "item_name": "أخرى",
                "status": "normal",
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)

    def test_edit_logs_previous_values(self):
        pallet = self.create_pallet()
        client = self.employee_client()
        response = client.patch(
            f"/api/pallets/{pallet.pk}/",
            {"item_name": "مادة معدلة", "quantity": "8", "status": "hold"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        pallet.refresh_from_db()
        self.assertEqual(pallet.item_name, "مادة معدلة")
        self.assertEqual(pallet.quantity, Decimal("8.00"))

        log = ActivityLog.objects.get(action_type="pallet_edit")
        self.assertEqual(log.metadata["previous"]["item_name"], "باراسيتامول")

    def test_withdraw_partial_and_full(self):
        pallet = self.create_pallet(quantity="10.00")
        client = self.employee_client()

        partial = client.post(
            "/api/pallets/withdraw/",
            {"location": pallet.location_code, "quantity": "3"},
            content_type="application/json",
        )
        self.assertEqual(partial.status_code, 200)
        self.assertEqual(partial.json()["remaining"], 7.0)
        self.assertFalse(partial.json()["cleared"])

        full = client.post(
            "/api/pallets/withdraw/",
            {"location": pallet.location_code, "quantity": "7"},
            content_type="application/json",
        )
        self.assertTrue(full.json()["cleared"])
        self.assertFalse(Pallet.objects.filter(pk=pallet.pk).exists())
        self.assertEqual(
            ActivityLog.objects.filter(action_type="withdraw").count(), 2
        )

    def test_withdraw_over_available_rejected(self):
        pallet = self.create_pallet(quantity="2.00")
        client = self.employee_client()
        response = client.post(
            "/api/pallets/withdraw/",
            {"location": pallet.location_code, "quantity": "5"},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)

    def test_move_pallet(self):
        pallet = self.create_pallet()
        client = self.employee_client()
        response = client.post(
            "/api/pallets/move/",
            {
                "source": pallet.location_code,
                "row_code": "B",
                "position_number": 2,
                "level_number": 3,
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["destination"], "B-02-03")
        pallet.refresh_from_db()
        self.assertEqual(pallet.location_code, "B-02-03")
        self.assertTrue(ActivityLog.objects.filter(action_type="move").exists())

    def test_move_to_occupied_rejected(self):
        pallet = self.create_pallet(position_number=1)
        self.create_pallet(position_number=2)
        client = self.employee_client()
        response = client.post(
            "/api/pallets/move/",
            {
                "source": pallet.location_code,
                "row_code": "A",
                "position_number": 2,
                "level_number": 1,
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 400)

    def test_clear_pallet_logs_out(self):
        pallet = self.create_pallet()
        client = self.employee_client()
        response = client.delete(f"/api/pallets/{pallet.pk}/")
        self.assertEqual(response.status_code, 204)
        self.assertTrue(ActivityLog.objects.filter(action_type="pallet_out").exists())

    def test_by_location_and_expiring_and_index(self):
        pallet = self.create_pallet()
        client = self.employee_client()
        found = client.get(f"/api/pallets/by-location/{pallet.location_code}/")
        self.assertEqual(found.status_code, 200)
        self.assertEqual(found.json()["id"], str(pallet.pk))

        missing = client.get("/api/pallets/by-location/Z-99-99/")
        self.assertEqual(missing.status_code, 204)

        index = client.get("/api/pallets/index/").json()
        self.assertEqual(index[0]["location_code"], pallet.location_code)


class PieceApiTests(WarehouseApiTestBase):
    def test_create_logs_activity(self):
        client = self.employee_client()
        response = client.post(
            "/api/pieces/",
            {
                "company_name": "شركة النور",
                "item_name": "قطعة جديدة",
                "quantity": "1",
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 201)
        self.assertTrue(
            ActivityLog.objects.filter(action_type="piece_in").exists()
        )

    def test_delete_requires_admin(self):
        piece = Piece.objects.create(item_name="قطعة")
        employee = self.employee_client()
        self.assertEqual(
            employee.delete(f"/api/pieces/{piece.pk}/").status_code, 403
        )

        admin = self.admin_client()
        response = admin.delete(f"/api/pieces/{piece.pk}/")
        self.assertEqual(response.status_code, 204)
        self.assertTrue(
            ActivityLog.objects.filter(action_type="piece_delete").exists()
        )

    def test_list_and_search(self):
        Piece.objects.create(item_name="قفازات", storage_location="رف أ")
        client = self.employee_client()
        body = client.get("/api/pieces/?q=قفازات").json()
        self.assertEqual(body["total"], 1)


class ActivityApiTests(WarehouseApiTestBase):
    def test_requires_admin(self):
        employee = self.employee_client()
        self.assertEqual(employee.get("/api/activity-logs/").status_code, 403)

    def test_list_attaches_names(self):
        pallet = self.create_pallet()
        client = self.employee_client()
        client.patch(
            f"/api/pallets/{pallet.pk}/",
            {"item_name": "مادة معدلة"},
            content_type="application/json",
        )

        admin = self.admin_client()
        body = admin.get("/api/activity-logs/").json()
        self.assertGreaterEqual(body["total"], 1)
        self.assertEqual(body["rows"][0]["company_name"], "شركة النور")
        self.assertEqual(
            body["rows"][0]["user_name"], self.employee.profile.full_name
        )

        recent = admin.get("/api/activity-logs/recent/?limit=1").json()
        self.assertEqual(len(recent), 1)


class DashboardApiTests(WarehouseApiTestBase):
    def test_stats(self):
        self.create_pallet(quantity="10")
        self.create_pallet(position_number=2, status="hold", quantity="5")
        Piece.objects.create(item_name="قطعة", quantity=Decimal("2"))
        client = self.employee_client()

        stats = client.get("/api/dashboard/stats/").json()
        self.assertEqual(stats["pallets_count"], 2)
        self.assertEqual(stats["pieces_count"], 1)
        self.assertEqual(stats["materials_count"], 3)
        self.assertEqual(stats["pallets_quantity"], 15.0)
        self.assertEqual(stats["hold_count"], 1)
        self.assertEqual(stats["occupied"], 2)
        self.assertEqual(stats["empty"], 2592 - 2)


class BackupApiTests(WarehouseApiTestBase):
    def test_export_requires_admin(self):
        employee = self.employee_client()
        self.assertEqual(employee.get("/api/admin/backup/").status_code, 403)

        admin = self.admin_client()
        response = admin.get("/api/admin/backup/")
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["version"], 2)
        self.assertEqual(body["source"], "mustawadi")

    def test_import_is_idempotent(self):
        company_key = ar_normalize("شركة مستوردة")
        payload = {
            "companies": [{"key": company_key, "name": "شركة مستوردة"}],
            "pallets": [
                {
                    "legacy_key": "legacy:pallet:C-01-01",
                    "location_code": "C-01-01",
                    "row_code": "C",
                    "position_number": 1,
                    "level_number": 1,
                    "company_key": company_key,
                    "item_name": "مادة مستوردة",
                    "batch_code": "IMP",
                    "quantity": 4,
                    "status": "normal",
                    "expiry_date": None,
                    "metadata": {"migration": "legacy-backup"},
                }
            ],
            "pieces": [],
            "activity": [
                {
                    "legacy_key": "legacy:log:1",
                    "action_type": "pallet_in",
                    "item_name": "مادة مستوردة",
                    "company_key": company_key,
                    "batch_code": "IMP",
                    "quantity": 4,
                    "remaining_quantity": 4,
                    "source_location": "C-01-01",
                    "destination_location": None,
                    "metadata": {},
                    "created_at": "2026-01-01T10:00:00+00:00",
                }
            ],
            "warnings": [],
        }
        admin = self.admin_client()

        first = admin.post(
            "/api/admin/backup/import/",
            payload,
            content_type="application/json",
        )
        self.assertEqual(first.status_code, 200)
        self.assertEqual(first.json()["pallets"]["inserted"], 1)
        self.assertEqual(first.json()["activity"]["inserted"], 1)
        self.assertEqual(Pallet.objects.filter(legacy_key="legacy:pallet:C-01-01").count(), 1)

        second = admin.post(
            "/api/admin/backup/import/",
            payload,
            content_type="application/json",
        )
        self.assertEqual(second.status_code, 200)
        self.assertEqual(second.json()["pallets"]["skipped"], 1)
        self.assertEqual(
            Pallet.objects.filter(legacy_key="legacy:pallet:C-01-01").count(), 1
        )
