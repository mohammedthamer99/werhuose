from datetime import date, datetime, timezone
from decimal import Decimal
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import SimpleTestCase

from apps.warehouse.staging import (
    StagingExportError,
    _json_default,
    assert_local_staging_dsn,
)


class StagingDsnTests(SimpleTestCase):
    def test_accepts_local_staging_dsn(self):
        params = assert_local_staging_dsn(
            "postgresql://user:pass@127.0.0.1:5434/werhuose_staging",
            "werhuose",
        )

        self.assertEqual(params["dbname"], "werhuose_staging")
        self.assertEqual(params["host"], "127.0.0.1")

    def test_rejects_remote_host(self):
        with self.assertRaises(StagingExportError):
            assert_local_staging_dsn(
                "postgresql://user:pass@db.example.supabase.co:5432/postgres",
                "werhuose",
            )

    def test_rejects_target_database(self):
        with self.assertRaises(StagingExportError):
            assert_local_staging_dsn(
                "postgresql://user:pass@127.0.0.1:5434/werhuose",
                "werhuose",
            )

    def test_rejects_blank_dsn(self):
        with self.assertRaises(StagingExportError):
            assert_local_staging_dsn("", "werhuose")

    def test_json_default_serializes_postgres_values(self):
        value = uuid4()
        moment = datetime(2025, 1, 2, 3, 4, 5, tzinfo=timezone.utc)

        self.assertEqual(_json_default(value), str(value))
        self.assertEqual(_json_default(moment), moment.isoformat())
        self.assertEqual(_json_default(date(2025, 1, 2)), "2025-01-02")
        self.assertEqual(_json_default(Decimal("10.50")), "10.50")
        self.assertEqual(_json_default(b"abc"), "YWJj")


class StagingCommandTests(SimpleTestCase):
    def test_refuses_output_outside_backups(self):
        with TemporaryDirectory() as tempdir:
            with self.assertRaises(CommandError):
                call_command(
                    "export_staging_json",
                    dsn="postgresql://user:pass@127.0.0.1:5434/werhuose_staging",
                    output=Path(tempdir) / "export",
                    stdout=StringIO(),
                    stderr=StringIO(),
                )
