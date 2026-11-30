import os
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from apps.warehouse.staging import StagingExportError, export_staging_json


class Command(BaseCommand):
    help = "تصدير قاعدة staging محلية إلى JSON متوافق مع import_legacy_data"

    def add_arguments(self, parser):
        parser.add_argument(
            "--dsn",
            default=None,
            help="DSN محلي لقاعدة staging. يمكن استخدام STAGING_DATABASE_URL.",
        )
        parser.add_argument(
            "--output",
            type=Path,
            default=None,
            help="مجلد الإخراج داخل backups/phase3/. الافتراضي مجلد بتاريخ الوقت.",
        )

    def handle(self, *args, **options):
        dsn = options["dsn"] or os.getenv("STAGING_DATABASE_URL")
        if not dsn:
            raise CommandError(
                "مرّر --dsn أو اضبط STAGING_DATABASE_URL لقاعدة staging المحلية."
            )

        backup_root = (settings.BASE_DIR.parent / "backups" / "phase3").resolve()
        output = options["output"]
        if output is None:
            stamp = timezone.now().strftime("%Y%m%d-%H%M%S")
            output = backup_root / f"export-{stamp}"
        output = output.expanduser().resolve()
        if output != backup_root and backup_root not in output.parents:
            raise CommandError(
                f"مجلد الإخراج يجب أن يكون داخل {backup_root} حتى لا تُضاف بيانات حساسة إلى Git."
            )

        target_db = str(settings.DATABASES["default"]["NAME"])
        try:
            result = export_staging_json(dsn, output, target_db)
        except StagingExportError as exc:
            raise CommandError(str(exc)) from exc
        except Exception as exc:
            raise CommandError(f"فشل تصدير staging: {exc}") from exc

        self.stdout.write(
            self.style.SUCCESS(f"تم التصدير: {result['export_path']}")
        )
        self.stdout.write(f"Manifest: {result['manifest_path']}")
        self.stdout.write(
            "الأعداد: "
            + ", ".join(
                f"{table}={count}" for table, count in result["counts"].items()
            )
        )
        self.stdout.write(
            "لم تُكتب أي بيانات إلى قاعدة staging؛ القراءة تمت داخل معاملة READ ONLY."
        )
