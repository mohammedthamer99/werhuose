import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.warehouse.importing import (
    ImportValidationError,
    ImportVerificationError,
    assert_local_database,
    default_report_path,
    import_plan,
    load_plan,
    table_counts,
    write_report,
)


class Command(BaseCommand):
    help = "استيراد بيانات Supabase من JSON Export إلى PostgreSQL المحلية فقط"

    def add_arguments(self, parser):
        parser.add_argument(
            "--source",
            type=Path,
            required=True,
            help="ملف JSON أو مجلد يحتوي على تصدير الجداول",
        )
        parser.add_argument(
            "--users",
            type=Path,
            default=None,
            help="ملف JSON منفصل لمستخدمي auth.users",
        )
        parser.add_argument(
            "--commit",
            action="store_true",
            help="تنفيذ الكتابة فعلياً. بدون هذا الخيار يكون Dry run فقط.",
        )
        parser.add_argument(
            "--report",
            type=Path,
            default=None,
            help="مسار تقرير Markdown بعد الاستيراد",
        )

    def handle(self, *args, **options):
        source = options["source"]
        users = options["users"]
        commit = options["commit"]
        report_path = options["report"] or default_report_path()

        try:
            assert_local_database()
            plan = load_plan(source, users)
        except ImportValidationError as exc:
            for error in exc.errors:
                self.stderr.write(f"- {error}")
            raise CommandError(
                f"فشل التحقق من المصدر ({len(exc.errors)} خطأ). لم يتم الاستيراد."
            )

        try:
            report_path.parent.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            raise CommandError(f"تعذر تهيئة مسار التقرير: {report_path} ({exc})")
        if report_path.is_dir():
            raise CommandError(f"مسار التقرير مجلد وليس ملفاً: {report_path}")

        before = table_counts()
        self.stdout.write(f"المصدر: {plan.source_label}")
        self.stdout.write(
            "أعداد المصدر: "
            + json.dumps(plan.counts(), ensure_ascii=False, sort_keys=True)
        )
        self.stdout.write(
            "أعداد القاعدة قبل الاستيراد: "
            + json.dumps(before, ensure_ascii=False, sort_keys=True)
        )

        if not commit:
            self.stdout.write(
                self.style.WARNING(
                    "Dry run فقط. أعد التنفيذ مع --commit بعد مراجعة الأعداد والتحذيرات."
                )
            )
            for warning in plan.warnings:
                self.stdout.write(f"- تحذير: {warning}")
            return

        try:
            result = import_plan(plan)
        except ImportValidationError as exc:
            for error in exc.errors:
                self.stderr.write(f"- {error}")
            raise CommandError("تم إيقاف الاستيراد قبل أي كتابة.")
        except ImportVerificationError as exc:
            write_report(plan, exc.result, report_path)
            for error in exc.result.errors:
                self.stderr.write(f"- {error}")
            raise CommandError(
                "فشل التحقق بعد الاستيراد. تم التراجع عن كل الكتابات. "
                f"تقرير الفشل: {report_path}"
            )

        write_report(plan, result, report_path)
        self.stdout.write(
            self.style.SUCCESS(
                f"تم الاستيراد والتحقق بنجاح. التقرير: {report_path}"
            )
        )
        self.stdout.write(
            "أعداد القاعدة بعد الاستيراد: "
            + json.dumps(result.after, ensure_ascii=False, sort_keys=True)
        )
        for warning in result.warnings:
            self.stdout.write(f"- تحذير: {warning}")
