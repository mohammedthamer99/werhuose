from __future__ import annotations

import base64
import json
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any
from uuid import UUID

import psycopg
from psycopg.conninfo import conninfo_to_dict
from psycopg.rows import dict_row

from django.utils import timezone

LOCAL_HOSTS = {"", "127.0.0.1", "localhost", "::1"}

AUTH_USER_COLUMNS = (
    "id",
    "email",
    "encrypted_password",
    "created_at",
    "updated_at",
    "last_sign_in_at",
    "raw_user_meta_data",
)

PROFILE_COLUMNS = (
    "id",
    "full_name",
    "role",
    "created_at",
    "updated_at",
)

PUBLIC_TABLES = ("profiles", "companies", "pallets", "pieces", "activity_logs")


class StagingExportError(Exception):
    pass


def _connection_params(dsn: str) -> dict[str, Any]:
    if not dsn or not dsn.strip():
        raise StagingExportError("DSN قاعدة staging مطلوب")
    try:
        params = conninfo_to_dict(dsn)
    except Exception as exc:
        raise StagingExportError(f"DSN غير صالح: {exc}") from exc
    return params


def assert_local_staging_dsn(dsn: str, target_db: str) -> dict[str, Any]:
    params = _connection_params(dsn)
    hosts = [
        item.strip().lower()
        for item in str(params.get("host") or "").split(",")
        if item.strip()
    ]
    if any(host not in LOCAL_HOSTS for host in hosts):
        raise StagingExportError(
            "يُسمح فقط بقاعدة staging محلية (localhost أو 127.0.0.1 أو ::1). "
            f"المضيف الحالي: {params.get('host')}"
        )

    dbname = str(params.get("dbname") or "").strip()
    if not dbname:
        raise StagingExportError("DSN لا يحتوي على اسم قاعدة بيانات (dbname)")
    if dbname == target_db:
        raise StagingExportError(
            "قاعدة staging لا يمكن أن تكون نفس قاعدة الهدف المحلية. "
            "أنشئ قاعدة staging منفصلة."
        )
    return params


def _json_default(value: Any) -> Any:
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, bytes):
        return base64.b64encode(value).decode("ascii")
    raise TypeError(f"قيمة غير قابلة للتحويل إلى JSON: {type(value).__name__}")


def _table_columns(cursor, schema: str, table: str) -> set[str]:
    cursor.execute(
        "SELECT column_name FROM information_schema.columns "
        "WHERE table_schema = %s AND table_name = %s",
        [schema, table],
    )
    return {row["column_name"] for row in cursor.fetchall()}


def _select_columns(
    cursor,
    schema: str,
    table: str,
    requested: tuple[str, ...] | None,
) -> list[dict[str, Any]]:
    existing = _table_columns(cursor, schema, table)
    if not existing:
        raise StagingExportError(f"الجدول غير موجود: {schema}.{table}")

    if requested is None:
        columns = "*"
    else:
        available = [column for column in requested if column in existing]
        if not available:
            raise StagingExportError(f"لا توجد أعمدة مطلوبة في {schema}.{table}")
        columns = ", ".join(f'"{column}"' for column in available)

    order_column = '"id"' if "id" in existing else "1"
    cursor.execute(f'SELECT {columns} FROM "{schema}"."{table}" ORDER BY {order_column}')
    return list(cursor.fetchall())


def export_staging_json(
    dsn: str,
    output_dir: Path,
    target_db: str,
) -> dict[str, Any]:
    params = assert_local_staging_dsn(dsn, target_db)
    output_dir = output_dir.expanduser().resolve()
    output_dir.mkdir(parents=True, exist_ok=True)

    with psycopg.connect(dsn, row_factory=dict_row) as connection:
        with connection.cursor() as cursor:
            cursor.execute("SET TRANSACTION READ ONLY")
            users = _select_columns(cursor, "auth", "users", AUTH_USER_COLUMNS)
            profiles = _select_columns(
                cursor, "public", "profiles", PROFILE_COLUMNS
            )
            companies = _select_columns(cursor, "public", "companies", None)
            pallets = _select_columns(cursor, "public", "pallets", None)
            pieces = _select_columns(cursor, "public", "pieces", None)
            activity_logs = _select_columns(
                cursor, "public", "activity_logs", None
            )

    exported_at = timezone.now().isoformat()
    payload = {
        "version": 2,
        "source": "supabase-staging",
        "exported_at": exported_at,
        "users": users,
        "profiles": profiles,
        "companies": companies,
        "pallets": pallets,
        "pieces": pieces,
        "activity_logs": activity_logs,
    }
    manifest = {
        "source": "supabase-staging",
        "exported_at": exported_at,
        "database": params.get("dbname"),
        "host": params.get("host") or "local",
        "port": params.get("port"),
        "counts": {
            "users": len(users),
            "profiles": len(profiles),
            "companies": len(companies),
            "pallets": len(pallets),
            "pieces": len(pieces),
            "activity_logs": len(activity_logs),
        },
    }

    export_path = output_dir / "export.json"
    manifest_path = output_dir / "manifest.json"
    export_path.write_text(
        json.dumps(payload, ensure_ascii=False, default=_json_default, indent=2),
        encoding="utf-8",
    )
    manifest_path.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return {
        "export_path": export_path,
        "manifest_path": manifest_path,
        "counts": manifest["counts"],
    }
