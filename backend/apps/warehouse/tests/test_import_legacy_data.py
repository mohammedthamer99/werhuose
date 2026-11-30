import json
from datetime import datetime, timezone
from decimal import Decimal
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
from uuid import uuid4

import bcrypt
from django.conf import settings
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase

from apps.accounts.models import Profile, User
from apps.warehouse.importing import table_counts
from apps.warehouse.models import ActivityLog, Company, Pallet, Piece


class ImportLegacyDataTests(TestCase):
    def setUp(self):
        self.tempdir = TemporaryDirectory()
        self.addCleanup(self.tempdir.cleanup)
        root = Path(self.tempdir.name)
        self.source_path = root / "backup.json"
        self.users_path = root / "users.json"
        self.report_path = root / "DATA_MIGRATION_REPORT.md"

        self.user_id = uuid4()
        self.company_id = uuid4()
        self.pallet_id = uuid4()
        self.piece_id = uuid4()
        self.log_id = uuid4()

        self.user_created = datetime(2025, 1, 2, 3, 4, 5, 123456, tzinfo=timezone.utc)
        self.user_updated = datetime(2025, 2, 3, 4, 5, 6, 654321, tzinfo=timezone.utc)
        self.profile_created = datetime(2025, 1, 2, 3, 4, 6, tzinfo=timezone.utc)
        self.profile_updated = datetime(2025, 1, 3, 3, 4, 6, tzinfo=timezone.utc)
        self.company_created = datetime(2025, 1, 4, 5, 6, 7, tzinfo=timezone.utc)
        self.company_updated = datetime(2025, 1, 5, 5, 6, 7, tzinfo=timezone.utc)
        self.pallet_created = datetime(2025, 1, 6, 7, 8, 9, tzinfo=timezone.utc)
        self.pallet_updated = datetime(2025, 1, 7, 7, 8, 9, tzinfo=timezone.utc)
        self.piece_created = datetime(2025, 1, 8, 9, 10, 11, tzinfo=timezone.utc)
        self.piece_updated = datetime(2025, 1, 9, 9, 10, 11, tzinfo=timezone.utc)
        self.log_created = datetime(2025, 1, 10, 11, 12, 13, tzinfo=timezone.utc)
        self.raw_password = "supabase-test-password"
        self.password_hash = bcrypt.hashpw(
            self.raw_password.encode("utf-8"),
            bcrypt.gensalt(rounds=10),
        ).decode("ascii")

        self.user = {
            "id": str(self.user_id),
            "email": "admin@example.com",
            "encrypted_password": self.password_hash,
            "is_active": True,
            "is_staff": True,
            "is_superuser": True,
            "last_login": None,
            "created_at": self.user_created.isoformat(),
            "updated_at": self.user_updated.isoformat(),
        }
        self.profile = {
            "id": str(self.user_id),
            "full_name": "مدير المستودع",
            "role": "admin",
            "created_at": self.profile_created.isoformat(),
            "updated_at": self.profile_updated.isoformat(),
        }
        self.company = {
            "id": str(self.company_id),
            "name": "شركة النور",
            "created_at": self.company_created.isoformat(),
            "updated_at": self.company_updated.isoformat(),
        }
        self.pallet = {
            "id": str(self.pallet_id),
            "row_code": "A",
            "position_number": 5,
            "level_number": 2,
            "location_code": "WRONG",
            "company_id": str(self.company_id),
            "item_name": "أحمد",
            "batch_code": "b1",
            "quantity": "10.50",
            "status": "hold",
            "expiry_date": "2026-12-31",
            "legacy_key": "legacy-pallet-1",
            "metadata": {"note": "عربي"},
            "search_text": "WRONG",
            "created_at": self.pallet_created.isoformat(),
            "updated_at": self.pallet_updated.isoformat(),
            "created_by": str(self.user_id),
            "updated_by": str(self.user_id),
        }
        self.piece = {
            "id": str(self.piece_id),
            "company_id": str(self.company_id),
            "item_name": "مستشفى",
            "batch_code": "x1",
            "quantity": "3.25",
            "storage_location": "مستودع",
            "expiry_date": "2026-11-30",
            "legacy_key": "legacy-piece-1",
            "metadata": {"note": "قطعة"},
            "search_text": "WRONG",
            "created_at": self.piece_created.isoformat(),
            "updated_at": self.piece_updated.isoformat(),
            "created_by": str(self.user_id),
            "updated_by": str(self.user_id),
        }
        self.activity = {
            "id": str(self.log_id),
            "action_type": "pallet_in",
            "item_name": "أحمد",
            "company_id": str(self.company_id),
            "batch_code": "b1",
            "quantity": "10.50",
            "remaining_quantity": "10.50",
            "source_location": "A-05-02",
            "destination_location": None,
            "user_id": str(self.user_id),
            "metadata": {"status": "hold"},
            "legacy_key": "legacy-log-1",
            "created_at": self.log_created.isoformat(),
        }
        self.source = {
            "version": 2,
            "source": "mustawadi",
            "exported_at": self.log_created.isoformat(),
            "users": [self.user],
            "profiles": [self.profile],
            "companies": [self.company],
            "pallets": [self.pallet],
            "pieces": [self.piece],
            "activity_logs": [self.activity],
        }
        self.write_source()

    def write_source(self, source=None):
        payload = self.source if source is None else source
        self.source_path.write_text(
            json.dumps(payload, ensure_ascii=False),
            encoding="utf-8",
        )

    def run_import(self, commit=True, users=None):
        return call_command(
            "import_legacy_data",
            source=self.source_path,
            users=users,
            commit=commit,
            report=self.report_path,
            stdout=StringIO(),
            stderr=StringIO(),
        )

    def test_import_preserves_ids_roles_timestamps_and_values(self):
        self.run_import()

        self.assertEqual(User.objects.count(), 1)
        self.assertEqual(Profile.objects.count(), 1)
        self.assertEqual(Company.objects.count(), 1)
        self.assertEqual(Pallet.objects.count(), 1)
        self.assertEqual(Piece.objects.count(), 1)
        self.assertEqual(ActivityLog.objects.count(), 1)

        user = User.objects.get(pk=self.user_id)
        self.assertEqual(user.email, "admin@example.com")
        self.assertEqual(user.password, self.password_hash)
        self.assertTrue(user.check_password(self.raw_password))
        self.assertFalse(user.check_password("wrong-password"))
        self.assertTrue(user.is_active)
        self.assertTrue(user.is_staff)
        self.assertTrue(user.is_superuser)
        self.assertEqual(user.created_at, self.user_created)
        self.assertEqual(user.updated_at, self.user_updated)
        self.assertEqual(user.profile.full_name, "مدير المستودع")
        self.assertEqual(user.profile.role, "admin")
        self.assertEqual(user.role, "admin")
        self.assertEqual(user.profile.created_at, self.profile_created)
        self.assertEqual(user.profile.updated_at, self.profile_updated)

        company = Company.objects.get(pk=self.company_id)
        self.assertEqual(company.name, "شركة النور")
        self.assertEqual(company.created_at, self.company_created)
        self.assertEqual(company.updated_at, self.company_updated)

        pallet = Pallet.objects.get(pk=self.pallet_id)
        self.assertEqual(pallet.company_id, self.company_id)
        self.assertEqual(pallet.created_by_id, self.user_id)
        self.assertEqual(pallet.updated_by_id, self.user_id)
        self.assertEqual(pallet.location_code, "A-05-02")
        self.assertEqual(pallet.search_text, "احمد B1")
        self.assertEqual(pallet.quantity, Decimal("10.50"))
        self.assertEqual(pallet.status, "hold")
        self.assertEqual(pallet.metadata, {"note": "عربي"})
        self.assertEqual(pallet.created_at, self.pallet_created)
        self.assertEqual(pallet.updated_at, self.pallet_updated)

        piece = Piece.objects.get(pk=self.piece_id)
        self.assertEqual(piece.company_id, self.company_id)
        self.assertEqual(piece.search_text, "مستشفي X1 مستودع")
        self.assertEqual(piece.quantity, Decimal("3.25"))
        self.assertEqual(piece.created_at, self.piece_created)
        self.assertEqual(piece.updated_at, self.piece_updated)

        log = ActivityLog.objects.get(pk=self.log_id)
        self.assertEqual(log.company_id, self.company_id)
        self.assertEqual(log.user_id, self.user_id)
        self.assertEqual(log.created_at, self.log_created)
        self.assertEqual(log.metadata, {"status": "hold"})

        report = self.report_path.read_text(encoding="utf-8")
        self.assertIn("PASS", report)
        self.assertIn(self.log_created.isoformat(), report)
        self.assertIn("location_code", report)
        self.assertIn("search_text", report)

    def test_dry_run_does_not_write(self):
        self.run_import(commit=False)

        self.assertEqual(
            table_counts(),
            {
                "users": 0,
                "profiles": 0,
                "companies": 0,
                "pallets": 0,
                "pieces": 0,
                "activity_logs": 0,
            },
        )
        self.assertFalse(self.report_path.exists())

    def test_refuses_non_empty_target(self):
        Company.objects.create(name="شركة موجودة")

        with self.assertRaises(CommandError):
            self.run_import()

        self.assertEqual(User.objects.count(), 0)
        self.assertEqual(Company.objects.count(), 1)

    def test_refuses_missing_password_hash(self):
        source = dict(self.source)
        source["users"] = [dict(self.user)]
        source["users"][0].pop("encrypted_password")
        self.write_source(source)

        with self.assertRaises(CommandError):
            self.run_import()

        self.assertEqual(table_counts()["users"], 0)

    def test_accepts_separate_users_file(self):
        source = dict(self.source)
        source.pop("users")
        self.write_source(source)
        self.users_path.write_text(
            json.dumps({"users": [self.user]}, ensure_ascii=False),
            encoding="utf-8",
        )

        self.run_import(users=self.users_path)

        self.assertEqual(User.objects.get(pk=self.user_id).email, "admin@example.com")
        self.assertEqual(Profile.objects.count(), 1)

    def test_failure_rolls_back_all_writes_and_writes_fail_report(self):
        with patch(
            "apps.warehouse.importing._compare_rows",
            return_value=(1, ["forced mismatch"]),
        ):
            with self.assertRaises(CommandError):
                self.run_import()

        self.assertEqual(
            table_counts(),
            {
                "users": 0,
                "profiles": 0,
                "companies": 0,
                "pallets": 0,
                "pieces": 0,
                "activity_logs": 0,
            },
        )
        report = self.report_path.read_text(encoding="utf-8")
        self.assertIn("FAIL", report)
        self.assertIn("forced mismatch", report)

    def test_fixture_preserves_values_and_generated_columns(self):
        fixture = Path(settings.BASE_DIR).parent / "fixtures" / "legacy_sample.json"
        call_command(
            "import_legacy_data",
            source=fixture,
            commit=True,
            report=self.report_path,
            stdout=StringIO(),
            stderr=StringIO(),
        )

        admin = User.objects.get(pk="a0000000-0000-4000-8000-000000000001")
        self.assertEqual(admin.email, "admin@mustawadi.local")
        self.assertEqual(admin.role, "admin")
        self.assertEqual(Profile.objects.filter(user_id=admin.pk).count(), 1)
        self.assertEqual(Profile.objects.count(), User.objects.count())

        pallet = Pallet.objects.get(pk="c0000000-0000-4000-8000-000000000001")
        self.assertEqual(pallet.location_code, "A-01-01")
        self.assertEqual(pallet.search_text, "باراسيتامول 500 ملغ P500-A")
        self.assertEqual(
            pallet.created_at,
            datetime(2026, 1, 11, 8, 0, tzinfo=timezone.utc),
        )
        self.assertEqual(
            pallet.updated_at,
            datetime(2026, 1, 19, 8, 0, tzinfo=timezone.utc),
        )

        piece = Piece.objects.get(pk="d0000000-0000-4000-8000-000000000001")
        self.assertEqual(piece.search_text, "قطن طبي COT-01 رف القطع A")
        self.assertEqual(ActivityLog.objects.count(), 8)
        self.assertEqual(
            Company.objects.get(pk="b0000000-0000-4000-8000-000000000001").name,
            "شركة النور للأدوية",
        )

    def test_reimport_refuses_non_empty_target_from_fixture(self):
        fixture = Path(settings.BASE_DIR).parent / "fixtures" / "legacy_sample.json"

        call_command(
            "import_legacy_data",
            source=fixture,
            commit=True,
            report=self.report_path,
            stdout=StringIO(),
            stderr=StringIO(),
        )
        before = table_counts()
        self.assertEqual(
            before,
            {
                "users": 3,
                "profiles": 3,
                "companies": 2,
                "pallets": 4,
                "pieces": 4,
                "activity_logs": 8,
            },
        )
        report = self.report_path.read_text(encoding="utf-8")
        self.assertIn("بيانات تجريبية (Sample)", report)
        self.assertIn("ليست تصديراً حقيقياً من Supabase", report)

        with self.assertRaises(CommandError):
            call_command(
                "import_legacy_data",
                source=fixture,
                commit=True,
                report=self.report_path,
                stdout=StringIO(),
                stderr=StringIO(),
            )

        self.assertEqual(table_counts(), before)
