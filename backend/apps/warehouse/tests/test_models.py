import uuid
from decimal import Decimal

from django.db import IntegrityError, connection, transaction
from django.db.models import RestrictedError
from django.test import TestCase

from apps.accounts.models import User
from apps.warehouse.models import ActivityLog, Company, Pallet, PalletStatus, Piece


class WarehouseModelTests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            email="warehouse@example.com",
            password="secret123",
        )
        self.company = Company.objects.create(name="شركة النور")
        self.pallet = Pallet.objects.create(
            company=self.company,
            row_code="A",
            position_number=5,
            level_number=2,
            item_name="أحمد",
            batch_code="b1",
            quantity=Decimal("10.00"),
            created_by=self.user.profile,
            updated_by=self.user.profile,
        )

    def test_generated_location_code(self):
        self.pallet.refresh_from_db()

        self.assertEqual(self.pallet.location_code, "A-05-02")

    def test_generated_pallet_search_text(self):
        self.pallet.refresh_from_db()

        self.assertEqual(self.pallet.search_text, "احمد B1")

    def test_generated_piece_search_text(self):
        piece = Piece.objects.create(
            company=self.company,
            item_name="مستشفى",
            batch_code="x1",
            storage_location="مستودع",
        )
        piece.refresh_from_db()

        self.assertEqual(piece.search_text, "مستشفي X1 مستودع")

    def test_company_name_unique_case_insensitive_and_trimmed(self):
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                Company.objects.create(name="  شركة النور  ")

    def test_company_name_cannot_be_blank(self):
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                Company.objects.create(name="   ")

    def test_pallet_row_check(self):
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                Pallet.objects.create(
                    row_code="I",
                    position_number=1,
                    level_number=1,
                    item_name="منتج",
                )

    def test_pallet_level_check(self):
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                Pallet.objects.create(
                    row_code="A",
                    position_number=1,
                    level_number=5,
                    item_name="منتج",
                )

    def test_pallet_quantity_check(self):
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                Pallet.objects.create(
                    row_code="B",
                    position_number=1,
                    level_number=1,
                    item_name="منتج",
                    quantity=Decimal("-1.00"),
                )

    def test_pallet_location_is_unique(self):
        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                Pallet.objects.create(
                    row_code="A",
                    position_number=5,
                    level_number=2,
                    item_name="منتج آخر",
                )

    def test_multiple_null_legacy_keys_are_allowed(self):
        first = Pallet.objects.create(
            row_code="B",
            position_number=1,
            level_number=1,
            item_name="منتج أول",
            legacy_key=None,
        )
        second = Pallet.objects.create(
            row_code="B",
            position_number=2,
            level_number=1,
            item_name="منتج ثاني",
            legacy_key=None,
        )

        self.assertIsNone(first.legacy_key)
        self.assertIsNone(second.legacy_key)

    def test_activity_log_relations_and_metadata(self):
        log = ActivityLog.objects.create(
            action_type="move",
            company=self.company,
            user=self.user.profile,
            item_name="أحمد",
            metadata={"source": "test"},
        )
        log.refresh_from_db()

        self.assertIsInstance(log.id, uuid.UUID)
        self.assertEqual(log.company, self.company)
        self.assertEqual(log.user, self.user.profile)
        self.assertEqual(log.metadata, {"source": "test"})
        self.assertIsNotNone(log.created_at)

    def test_activity_log_company_and_user_set_null_on_delete(self):
        company = Company.objects.create(name="شركة مؤقتة")
        log = ActivityLog.objects.create(
            action_type="move",
            company=company,
            user=self.user.profile,
        )

        company.delete()
        log.refresh_from_db()
        self.assertIsNone(log.company)

        self.user.delete()
        log.refresh_from_db()
        self.assertIsNone(log.user)

    def test_pallet_company_is_restricted(self):
        with self.assertRaises(RestrictedError):
            with transaction.atomic():
                self.company.delete()

    def test_database_generated_uuid_and_timestamps(self):
        with connection.cursor() as cursor:
            cursor.execute(
                "INSERT INTO companies (name) VALUES (%s) RETURNING id, created_at, updated_at",
                ["Raw Company"],
            )
            company_id, created_at, updated_at = cursor.fetchone()

        self.assertIsInstance(company_id, uuid.UUID)
        self.assertIsNotNone(created_at)
        self.assertIsNotNone(updated_at)
        self.assertTrue(Company.objects.filter(pk=company_id).exists())

    def test_generated_columns_are_stored(self):
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT column_name, is_generated, generation_expression "
                "FROM information_schema.columns "
                "WHERE table_schema = 'public' "
                "AND table_name IN ('pallets', 'pieces') "
                "AND column_name IN ('location_code', 'search_text') "
                "ORDER BY table_name, column_name"
            )
            rows = cursor.fetchall()

        self.assertEqual(len(rows), 3)
        for column_name, is_generated, expression in rows:
            self.assertEqual(is_generated, "ALWAYS")
            self.assertIsNotNone(expression)
            self.assertTrue(expression)

    def test_trgm_extension_and_indexes(self):
        with connection.cursor() as cursor:
            cursor.execute("SELECT extname FROM pg_extension WHERE extname = 'pg_trgm'")
            self.assertEqual(cursor.fetchone(), ("pg_trgm",))

            cursor.execute(
                "SELECT indexname, indexdef FROM pg_indexes "
                "WHERE schemaname = 'public' AND tablename = 'pallets'"
            )
            pallet_indexes = dict(cursor.fetchall())

            cursor.execute(
                "SELECT indexname, indexdef FROM pg_indexes "
                "WHERE schemaname = 'public' AND tablename = 'pieces'"
            )
            piece_indexes = dict(cursor.fetchall())

        for index_name in [
            "pallets_item_trgm_idx",
            "pallets_batch_trgm_idx",
            "pallets_location_trgm_idx",
            "pallets_search_trgm_idx",
        ]:
            self.assertIn(index_name, pallet_indexes)
            self.assertIn("USING gin", pallet_indexes[index_name])

        for index_name in [
            "pieces_item_trgm_idx",
            "pieces_batch_trgm_idx",
            "pieces_search_trgm_idx",
        ]:
            self.assertIn(index_name, piece_indexes)
            self.assertIn("USING gin", piece_indexes[index_name])

    def test_database_ar_normalize_function(self):
        with connection.cursor() as cursor:
            cursor.execute("SELECT ar_normalize(%s)", ["أحمد مستشفى"])
            self.assertEqual(cursor.fetchone(), ("احمد مستشفي",))

    def test_foreign_key_columns_match_schema(self):
        expected_columns = {
            "pallets": {"company_id", "created_by", "updated_by"},
            "pieces": {"company_id", "created_by", "updated_by"},
            "activity_logs": {"company_id", "user_id"},
        }

        with connection.cursor() as cursor:
            for table_name, columns in expected_columns.items():
                cursor.execute(
                    "SELECT column_name FROM information_schema.columns "
                    "WHERE table_schema = 'public' AND table_name = %s",
                    [table_name],
                )
                actual_columns = {row[0] for row in cursor.fetchall()}
                self.assertTrue(columns.issubset(actual_columns))

    def test_default_pallet_status(self):
        pallet = Pallet.objects.create(
            row_code="C",
            position_number=1,
            level_number=1,
            item_name="منتج",
        )

        self.assertEqual(pallet.status, PalletStatus.NORMAL)
