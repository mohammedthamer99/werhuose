from __future__ import annotations

import json
import uuid
from collections import Counter
from dataclasses import dataclass, field
from datetime import date, datetime, timezone as dt_timezone
from decimal import Decimal, InvalidOperation
from pathlib import Path
from typing import Any

from django.conf import settings
from django.db import connection, transaction
from django.db.models import Model
from django.db.models.signals import post_save
from django.utils import timezone

from apps.accounts.models import Profile, User, UserRole
from apps.accounts.signals import create_profile_for_user
from apps.warehouse.models import ActivityLog, Company, Pallet, PalletStatus, Piece


SOURCE_FILES = {
    "users": ("users.json", "auth_users.json", "auth.users.json"),
    "profiles": ("profiles.json",),
    "companies": ("companies.json",),
    "pallets": ("pallets.json",),
    "pieces": ("pieces.json",),
    "activity_logs": ("activity_logs.json", "activity.json"),
}

TABLE_ORDER = ("users", "profiles", "companies", "pallets", "pieces", "activity_logs")

MODEL_BY_TABLE = {
    "users": User,
    "profiles": Profile,
    "companies": Company,
    "pallets": Pallet,
    "pieces": Piece,
    "activity_logs": ActivityLog,
}

PK_FIELD = {
    "users": "id",
    "profiles": "user_id",
    "companies": "id",
    "pallets": "id",
    "pieces": "id",
    "activity_logs": "id",
}

INSERT_FIELDS = {
    "users": (
        "id",
        "email",
        "password",
        "is_active",
        "is_staff",
        "is_superuser",
        "last_login",
        "created_at",
        "updated_at",
    ),
    "profiles": ("user_id", "full_name", "role", "created_at", "updated_at"),
    "companies": ("id", "name", "created_at", "updated_at"),
    "pallets": (
        "id",
        "row_code",
        "position_number",
        "level_number",
        "company_id",
        "item_name",
        "batch_code",
        "quantity",
        "status",
        "expiry_date",
        "legacy_key",
        "metadata",
        "created_at",
        "updated_at",
        "created_by_id",
        "updated_by_id",
    ),
    "pieces": (
        "id",
        "company_id",
        "item_name",
        "batch_code",
        "quantity",
        "storage_location",
        "expiry_date",
        "legacy_key",
        "metadata",
        "created_at",
        "updated_at",
        "created_by_id",
        "updated_by_id",
    ),
    "activity_logs": (
        "id",
        "action_type",
        "item_name",
        "company_id",
        "batch_code",
        "quantity",
        "remaining_quantity",
        "source_location",
        "destination_location",
        "user_id",
        "metadata",
        "legacy_key",
        "created_at",
    ),
}

COMPARE_FIELDS = {
    "users": (
        "email",
        "password",
        "is_active",
        "is_staff",
        "is_superuser",
        "last_login",
        "created_at",
        "updated_at",
    ),
    "profiles": ("full_name", "role", "created_at", "updated_at"),
    "companies": ("name", "created_at", "updated_at"),
    "pallets": (
        "row_code",
        "position_number",
        "level_number",
        "company_id",
        "item_name",
        "batch_code",
        "quantity",
        "status",
        "expiry_date",
        "legacy_key",
        "metadata",
        "created_at",
        "updated_at",
        "created_by_id",
        "updated_by_id",
    ),
    "pieces": (
        "company_id",
        "item_name",
        "batch_code",
        "quantity",
        "storage_location",
        "expiry_date",
        "legacy_key",
        "metadata",
        "created_at",
        "updated_at",
        "created_by_id",
        "updated_by_id",
    ),
    "activity_logs": (
        "action_type",
        "item_name",
        "company_id",
        "batch_code",
        "quantity",
        "remaining_quantity",
        "source_location",
        "destination_location",
        "user_id",
        "metadata",
        "legacy_key",
        "created_at",
    ),
}

ROWS = frozenset("ABCDEFGHJK")

EXPECTED_INDEXES = {
    "companies_name_unique",
    "pallets_company_idx",
    "pallets_status_idx",
    "pallets_expiry_idx",
    "pallets_row_level_idx",
    "pallets_item_trgm_idx",
    "pallets_batch_trgm_idx",
    "pallets_location_trgm_idx",
    "pallets_search_trgm_idx",
    "pallets_location_unique",
    "pallets_location_code_unique",
    "pallets_legacy_key_key",
    "pieces_company_idx",
    "pieces_expiry_idx",
    "pieces_item_trgm_idx",
    "pieces_batch_trgm_idx",
    "pieces_search_trgm_idx",
    "pieces_legacy_key_key",
    "activity_logs_created_idx",
    "activity_logs_user_idx",
    "activity_logs_company_idx",
    "activity_logs_action_idx",
    "activity_logs_item_trgm_idx",
    "activity_logs_legacy_key_key",
}

EXPECTED_CONSTRAINTS = {
    "companies_name_check",
    "profiles_role_check",
    "pallets_row_check",
    "pallets_position_check",
    "pallets_level_check",
    "pallets_quantity_check",
    "pallets_item_name_check",
    "pallets_location_unique",
    "pallets_location_code_unique",
    "pallets_legacy_key_key",
    "pieces_quantity_check",
    "pieces_item_name_check",
    "pieces_legacy_key_key",
    "activity_logs_legacy_key_key",
}

_MISSING = object()


class ImportValidationError(Exception):
    def __init__(self, errors: list[str]):
        self.errors = errors
        super().__init__(" | ".join(errors[:10]))


class ImportVerificationError(Exception):
    def __init__(self, result: "VerificationResult"):
        self.result = result
        super().__init__("فشل التحقق بعد الاستيراد")


@dataclass
class ImportPlan:
    source_label: str
    exported_at: str | None = None
    data_kind: str | None = None
    users: list[dict[str, Any]] = field(default_factory=list)
    profiles: list[dict[str, Any]] = field(default_factory=list)
    companies: list[dict[str, Any]] = field(default_factory=list)
    pallets: list[dict[str, Any]] = field(default_factory=list)
    pieces: list[dict[str, Any]] = field(default_factory=list)
    activity_logs: list[dict[str, Any]] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)

    def rows(self) -> dict[str, list[dict[str, Any]]]:
        return {
            "users": self.users,
            "profiles": self.profiles,
            "companies": self.companies,
            "pallets": self.pallets,
            "pieces": self.pieces,
            "activity_logs": self.activity_logs,
        }

    def counts(self) -> dict[str, int]:
        return {table: len(rows) for table, rows in self.rows().items()}


@dataclass
class VerificationResult:
    before: dict[str, int]
    source_counts: dict[str, int]
    after: dict[str, int]
    missing: dict[str, list[str]]
    extra: dict[str, list[str]]
    duplicate_source: dict[str, int]
    fk_orphans: dict[str, int]
    data_mismatch_count: int
    data_mismatch_details: list[str]
    generated_mismatches: list[str]
    generated_errors: list[str]
    missing_indexes: list[str]
    missing_constraints: list[str]
    role_counts_source: dict[str, int]
    role_counts_db: dict[str, int]
    warnings: list[str]
    errors: list[str]

    @property
    def ok(self) -> bool:
        return (
            self.after == self.source_counts
            and not any(self.missing.values())
            and not any(self.extra.values())
            and not any(self.duplicate_source.values())
            and not any(self.fk_orphans.values())
            and self.data_mismatch_count == 0
            and not self.generated_errors
            and not self.missing_indexes
            and not self.missing_constraints
            and not self.errors
        )


def _add_error(errors: list[str], message: str) -> None:
    errors.append(message)


def _add_warning(warnings: list[str], message: str) -> None:
    if message not in warnings:
        warnings.append(message)


def _get(row: dict[str, Any], *keys: str, default: Any = _MISSING) -> Any:
    for key in keys:
        if key in row:
            return row[key]
    return default


def _read_json(path: Path) -> Any:
    try:
        with path.open("r", encoding="utf-8") as handle:
            return json.load(handle)
    except FileNotFoundError as exc:
        raise ImportValidationError([f"الملف غير موجود: {path}"]) from exc
    except json.JSONDecodeError as exc:
        raise ImportValidationError(
            [f"ملف JSON غير صالح: {path} ({exc.lineno}:{exc.colno})"]
        ) from exc
    except OSError as exc:
        raise ImportValidationError([f"تعذر قراءة الملف: {path} ({exc})"]) from exc


def _source_payload(source_path: Path) -> dict[str, Any]:
    if source_path.is_dir():
        payload: dict[str, Any] = {}
        for key, names in SOURCE_FILES.items():
            for name in names:
                candidate = source_path / name
                if candidate.exists():
                    payload[key] = _read_json(candidate)
                    break
        return payload

    if source_path.suffix.lower() in {".sql", ".dump", ".tar", ".gz", ".tgz"}:
        raise ImportValidationError(
            [
                "هذه الأداة تستورد JSON Export فقط. لا تُقرأ ملفات SQL/Dump مباشرة حفاظاً على السلامة. "
                "استورد الـ dump إلى قاعدة staging محلية ثم صدّر الجداول إلى JSON، أو زوّدني بملف JSON."
            ]
        )

    payload = _read_json(source_path)
    if not isinstance(payload, dict):
        raise ImportValidationError(["الملف يجب أن يحتوي على كائن JSON في المستوى الأعلى"])
    if isinstance(payload.get("data"), dict):
        nested = payload["data"]
        if any(key in nested for key in SOURCE_FILES):
            payload = nested
    return payload


def _rows(payload: dict[str, Any], *keys: str) -> list[Any]:
    for key in keys:
        if key not in payload:
            continue
        value = payload[key]
        if isinstance(value, dict) and isinstance(value.get("data"), list):
            value = value["data"]
        if value is None:
            return []
        if isinstance(value, list):
            return value
        if isinstance(value, dict):
            return [item for item in value.values() if isinstance(item, dict)]
        raise ImportValidationError([f"{key}: يجب أن يكون مصفوفة أو كائن سجلات"])
    return []


def _users_payload(path: Path) -> list[Any]:
    payload = _read_json(path)
    if isinstance(payload, list):
        return payload
    if not isinstance(payload, dict):
        raise ImportValidationError(["ملف المستخدمين يجب أن يحتوي على مصفوفة أو كائن JSON"])
    rows = _rows(payload, "users", "auth_users", "auth.users")
    if rows:
        return rows
    if "id" in payload:
        return [payload]
    raise ImportValidationError(["ملف المستخدمين لا يحتوي على users أو auth_users"])


def _uuid(value: Any, label: str, errors: list[str]) -> uuid.UUID | None:
    if value is _MISSING:
        value = None
    if value is None or value == "":
        _add_error(errors, f"{label}: UUID مطلوب")
        return None
    try:
        return uuid.UUID(str(value))
    except (ValueError, TypeError, AttributeError):
        _add_error(errors, f"{label}: UUID غير صالح «{value}»")
        return None


def _optional_uuid(value: Any, label: str, errors: list[str]) -> uuid.UUID | None:
    if value is _MISSING:
        value = None
    if value is None or value == "":
        return None
    return _uuid(value, label, errors)


def _text(
    value: Any,
    label: str,
    errors: list[str],
    *,
    required: bool = False,
    nonblank: bool = False,
    default: Any = None,
) -> Any:
    if value is _MISSING:
        value = None
    if value is None:
        if required:
            _add_error(errors, f"{label}: قيمة مطلوبة")
        return default
    if value == "":
        if required:
            _add_error(errors, f"{label}: قيمة مطلوبة")
        if nonblank:
            _add_error(errors, f"{label}: لا يمكن أن تكون فارغة")
        if default is not None:
            return default
        return ""
    if isinstance(value, (dict, list, bool)):
        _add_error(errors, f"{label}: يجب أن تكون قيمة نصية")
        return default
    text = str(value)
    if "\x00" in text:
        _add_error(errors, f"{label}: تحتوي على محرف NUL غير مسموح")
    if nonblank and not text.strip():
        _add_error(errors, f"{label}: لا يمكن أن تكون فارغة")
    return text


def _bool(value: Any, default: bool) -> bool:
    if value is _MISSING or value is None:
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        return bool(value)
    text = str(value).strip().lower()
    if text in {"true", "1", "yes", "on"}:
        return True
    if text in {"false", "0", "no", "off"}:
        return False
    return default


def _datetime(
    value: Any,
    label: str,
    errors: list[str],
    *,
    default: datetime | None = None,
) -> datetime | None:
    if value is _MISSING:
        value = None
    if value is None or value == "":
        return default
    if isinstance(value, bool):
        _add_error(errors, f"{label}: توقيت غير صالح")
        return default
    if isinstance(value, (int, float)):
        number = float(value)
        if number > 10**12:
            number /= 1000
        try:
            return datetime.fromtimestamp(number, tz=dt_timezone.utc)
        except (OverflowError, OSError, ValueError):
            _add_error(errors, f"{label}: توقيت رقمي غير صالح «{value}»")
            return default
    text = str(value).strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError:
        _add_error(errors, f"{label}: توقيت غير صالح «{value}»")
        return default
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=dt_timezone.utc)
    return parsed.astimezone(dt_timezone.utc)


def _date(value: Any, label: str, errors: list[str]) -> date | None:
    if value is _MISSING:
        value = None
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value.date()
    text = str(value).strip()
    try:
        return date.fromisoformat(text[:10])
    except ValueError:
        _add_error(errors, f"{label}: تاريخ غير صالح «{value}»")
        return None


def _decimal(
    value: Any,
    label: str,
    errors: list[str],
    *,
    non_negative: bool = False,
) -> Decimal | None:
    if value is _MISSING:
        value = None
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        _add_error(errors, f"{label}: رقم غير صالح")
        return None
    try:
        number = Decimal(str(value))
    except (InvalidOperation, ValueError):
        _add_error(errors, f"{label}: رقم غير صالح «{value}»")
        return None
    if not number.is_finite():
        _add_error(errors, f"{label}: رقم غير منتهٍ")
        return None
    if non_negative and number < 0:
        _add_error(errors, f"{label}: قيمة سالبة غير مسموحة")
    if number > Decimal("999999999999.99") or number < Decimal("-999999999999.99"):
        _add_error(errors, f"{label}: يتجاوز الحد المسموح numeric(14,2)")
    return number


def _int(
    value: Any,
    label: str,
    errors: list[str],
    *,
    minimum: int | None = None,
    maximum: int | None = None,
) -> int | None:
    if value is _MISSING:
        value = None
    if value is None or value == "":
        _add_error(errors, f"{label}: قيمة مطلوبة")
        return None
    if isinstance(value, bool):
        _add_error(errors, f"{label}: عدد صحيح غير صالح")
        return None
    try:
        number = Decimal(str(value))
    except (InvalidOperation, ValueError):
        _add_error(errors, f"{label}: عدد صحيح غير صالح «{value}»")
        return None
    if number != number.to_integral_value():
        _add_error(errors, f"{label}: يجب أن يكون عدداً صحيحاً")
        return None
    result = int(number)
    if minimum is not None and result < minimum:
        _add_error(errors, f"{label}: أصغر من الحد الأدنى {minimum}")
    if maximum is not None and result > maximum:
        _add_error(errors, f"{label}: أكبر من الحد الأعلى {maximum}")
    return result


def _metadata(
    value: Any,
    label: str,
    errors: list[str],
    warnings: list[str],
) -> Any:
    if value is _MISSING:
        _add_warning(warnings, f"{label}: metadata مفقود، استُخدم {{}}")
        return {}
    if value is None:
        _add_error(errors, f"{label}: metadata لا يمكن أن يكون NULL")
        return {}
    if not isinstance(value, (dict, list, str, int, float, bool)):
        _add_error(errors, f"{label}: metadata ليس JSON صالحاً")
        return {}
    try:
        json.dumps(value, ensure_ascii=False)
    except (TypeError, ValueError):
        _add_error(errors, f"{label}: metadata ليس JSON صالحاً")
        return {}
    return value


def _normalize_users(
    raw_rows: list[Any],
    errors: list[str],
    warnings: list[str],
) -> list[dict[str, Any]]:
    users: list[dict[str, Any]] = []
    seen_ids: set[uuid.UUID] = set()
    seen_emails: set[str] = set()
    bcrypt_warned = False

    for index, raw in enumerate(raw_rows):
        label = f"users[{index}]"
        if not isinstance(raw, dict):
            _add_error(errors, f"{label}: سجل مستخدم غير صالح")
            continue

        user_id = _uuid(_get(raw, "id"), f"{label}.id", errors)
        email = _text(
            _get(raw, "email"),
            f"{label}.email",
            errors,
            required=True,
            nonblank=True,
        )
        password_value = _get(raw, "encrypted_password", "password", "password_hash")
        password = ""
        if password_value is _MISSING:
            _add_error(errors, f"{label}.password: encrypted_password مطلوب")
        elif password_value is None:
            _add_warning(warnings, f"{label}: password فارغ في المصدر، حُفظ كما هو")
        else:
            password = str(password_value)
            if "\x00" in password:
                _add_error(errors, f"{label}.password: يحتوي على NUL")
            if len(password) > 128:
                _add_error(errors, f"{label}.password: أطول من 128 محرفاً")
            if password.startswith(("$2a$", "$2b$", "$2y$")):
                if not bcrypt_warned:
                    _add_warning(
                        warnings,
                        "المصدر يحتوي على bcrypt password hashes. سيتم حفظها كما هي؛ التحقق منها مدعوم عبر User.check_password.",
                    )
                    bcrypt_warned = True
            elif password:
                _add_warning(
                    warnings,
                    "يوجد password hash بتنسيق غير bcrypt؛ سيُحفظ كما هو لكن التحقق منه غير مضمون.",
                )

        if user_id is None or email is None:
            continue

        if user_id in seen_ids:
            _add_error(errors, f"{label}.id: UUID مكرر في المصدر")
        else:
            seen_ids.add(user_id)

        email_key = email.strip().casefold()
        if email_key in seen_emails:
            _add_error(errors, f"{label}.email: بريد مكرر في المصدر")
        else:
            seen_emails.add(email_key)

        created_at = _datetime(_get(raw, "created_at"), f"{label}.created_at", errors)
        if created_at is None:
            created_at = timezone.now()
            _add_warning(warnings, f"{label}: created_at مفقود، استُخدم وقت الاستيراد")

        updated_at = _datetime(_get(raw, "updated_at"), f"{label}.updated_at", errors)
        if updated_at is None:
            updated_at = created_at
            _add_warning(warnings, f"{label}: updated_at مفقود، استُخدم created_at")

        last_login = _datetime(
            _get(raw, "last_login", "last_sign_in_at"),
            f"{label}.last_login",
            errors,
        )

        users.append(
            {
                "id": user_id,
                "email": email,
                "password": password,
                "is_active": _bool(_get(raw, "is_active"), True),
                "is_staff": _bool(_get(raw, "is_staff"), False),
                "is_superuser": _bool(_get(raw, "is_superuser"), False),
                "last_login": last_login,
                "created_at": created_at,
                "updated_at": updated_at,
            }
        )

    return users


def _normalize_profiles(
    raw_rows: list[Any],
    users_by_id: dict[uuid.UUID, dict[str, Any]],
    errors: list[str],
    warnings: list[str],
) -> list[dict[str, Any]]:
    profiles: list[dict[str, Any]] = []
    seen_ids: set[uuid.UUID] = set()

    for index, raw in enumerate(raw_rows):
        label = f"profiles[{index}]"
        if not isinstance(raw, dict):
            _add_error(errors, f"{label}: سجل Profile غير صالح")
            continue

        raw_id = _get(raw, "id")
        raw_user_id = _get(raw, "user_id")
        if raw_id is _MISSING:
            raw_id = None
        if raw_user_id is _MISSING:
            raw_user_id = None
        if (
            raw_id not in (None, "")
            and raw_user_id not in (None, "")
            and str(raw_id) != str(raw_user_id)
        ):
            _add_error(errors, f"{label}: id و user_id غير متطابقين")

        profile_id = _uuid(
            raw_id if raw_id not in (None, "") else raw_user_id,
            f"{label}.id",
            errors,
        )
        if profile_id is None:
            continue

        user = users_by_id.get(profile_id)
        if user is None:
            _add_error(errors, f"{label}.id: لا يوجد مستخدم مطابق في المصدر")
            continue

        if profile_id in seen_ids:
            _add_error(errors, f"{label}.id: Profile مكرر في المصدر")
        else:
            seen_ids.add(profile_id)

        full_name_value = _get(raw, "full_name")
        if full_name_value is _MISSING:
            _add_warning(warnings, f"{label}: full_name مفقود، استُخدم نص فارغ")
        full_name = _text(
            full_name_value if full_name_value is not _MISSING else "",
            f"{label}.full_name",
            errors,
            default="",
        )

        role_value = _get(raw, "role")
        if role_value is _MISSING:
            _add_warning(warnings, f"{label}: role مفقود، استُخدم employee")
            role = UserRole.EMPLOYEE
        else:
            role = _text(role_value, f"{label}.role", errors, default=UserRole.EMPLOYEE)
            if role not in UserRole.values:
                _add_error(errors, f"{label}.role: قيمة غير معروفة «{role}»")
                role = UserRole.EMPLOYEE

        created_at = _datetime(
            _get(raw, "created_at"),
            f"{label}.created_at",
            errors,
            default=user["created_at"],
        )
        updated_at = _datetime(
            _get(raw, "updated_at"),
            f"{label}.updated_at",
            errors,
            default=created_at,
        )
        if _get(raw, "updated_at") is _MISSING:
            _add_warning(warnings, "profiles: updated_at مفقود، استُخدم created_at")

        profiles.append(
            {
                "user_id": profile_id,
                "full_name": full_name,
                "role": role,
                "created_at": created_at,
                "updated_at": updated_at,
            }
        )

    return profiles


def _normalize_companies(
    raw_rows: list[Any],
    errors: list[str],
    warnings: list[str],
) -> list[dict[str, Any]]:
    companies: list[dict[str, Any]] = []
    seen_ids: set[uuid.UUID] = set()
    seen_names: set[str] = set()

    for index, raw in enumerate(raw_rows):
        label = f"companies[{index}]"
        if not isinstance(raw, dict):
            _add_error(errors, f"{label}: سجل شركة غير صالح")
            continue

        company_id = _uuid(_get(raw, "id"), f"{label}.id", errors)
        name = _text(
            _get(raw, "name"),
            f"{label}.name",
            errors,
            required=True,
            nonblank=True,
        )
        if company_id is None or name is None:
            continue

        if company_id in seen_ids:
            _add_error(errors, f"{label}.id: UUID مكرر في المصدر")
        else:
            seen_ids.add(company_id)

        name_key = name.strip(" ").casefold()
        if name_key in seen_names:
            _add_error(errors, f"{label}.name: اسم شركة مكرر بعد trim/lower")
        else:
            seen_names.add(name_key)

        created_at = _datetime(_get(raw, "created_at"), f"{label}.created_at", errors)
        if created_at is None:
            created_at = timezone.now()
            _add_warning(warnings, f"{label}: created_at مفقود، استُخدم وقت الاستيراد")
        updated_at = _datetime(
            _get(raw, "updated_at"),
            f"{label}.updated_at",
            errors,
            default=created_at,
        )

        companies.append(
            {
                "id": company_id,
                "name": name,
                "created_at": created_at,
                "updated_at": updated_at,
            }
        )

    return companies


def _normalize_pallets(
    raw_rows: list[Any],
    errors: list[str],
    warnings: list[str],
) -> list[dict[str, Any]]:
    pallets: list[dict[str, Any]] = []
    seen_ids: set[uuid.UUID] = set()
    seen_locations: set[str] = set()
    seen_legacy_keys: set[str] = set()

    for index, raw in enumerate(raw_rows):
        label = f"pallets[{index}]"
        if not isinstance(raw, dict):
            _add_error(errors, f"{label}: سجل باليت غير صالح")
            continue

        pallet_id = _uuid(_get(raw, "id"), f"{label}.id", errors)
        row_code = _text(
            _get(raw, "row_code"),
            f"{label}.row_code",
            errors,
            required=True,
            nonblank=True,
        )
        position_number = _int(
            _get(raw, "position_number"),
            f"{label}.position_number",
            errors,
            minimum=1,
            maximum=54,
        )
        level_number = _int(
            _get(raw, "level_number"),
            f"{label}.level_number",
            errors,
            minimum=1,
            maximum=5,
        )
        item_name = _text(
            _get(raw, "item_name"),
            f"{label}.item_name",
            errors,
            required=True,
            nonblank=True,
        )

        if row_code is not None and row_code not in ROWS:
            _add_error(errors, f"{label}.row_code: قيمة غير مسموحة «{row_code}»")
        if row_code in {"A", "H"} and level_number is not None and level_number > 4:
            _add_error(errors, f"{label}.level_number: الصف {row_code} يسمح حتى 4 فقط")

        if pallet_id is None or row_code is None or position_number is None or level_number is None or item_name is None:
            continue

        if pallet_id in seen_ids:
            _add_error(errors, f"{label}.id: UUID مكرر في المصدر")
        else:
            seen_ids.add(pallet_id)

        location_code = f"{row_code}-{position_number:02d}-{level_number:02d}"
        if location_code in seen_locations:
            _add_error(errors, f"{label}: موقع مكرر في المصدر «{location_code}»")
        else:
            seen_locations.add(location_code)

        legacy_key = _text(_get(raw, "legacy_key"), f"{label}.legacy_key", errors)
        if legacy_key is not None:
            if legacy_key in seen_legacy_keys:
                _add_error(errors, f"{label}.legacy_key: مفتاح مكرر في المصدر")
            else:
                seen_legacy_keys.add(legacy_key)

        status = _text(
            _get(raw, "status"),
            f"{label}.status",
            errors,
            default=PalletStatus.NORMAL,
        )
        if status not in PalletStatus.values:
            _add_error(errors, f"{label}.status: قيمة غير معروفة «{status}»")
            status = PalletStatus.NORMAL

        created_at = _datetime(_get(raw, "created_at"), f"{label}.created_at", errors)
        if created_at is None:
            created_at = timezone.now()
            _add_warning(warnings, f"{label}: created_at مفقود، استُخدم وقت الاستيراد")
        updated_at = _datetime(
            _get(raw, "updated_at"),
            f"{label}.updated_at",
            errors,
            default=created_at,
        )

        pallets.append(
            {
                "id": pallet_id,
                "row_code": row_code,
                "position_number": position_number,
                "level_number": level_number,
                "company_id": _optional_uuid(
                    _get(raw, "company_id"),
                    f"{label}.company_id",
                    errors,
                ),
                "item_name": item_name,
                "batch_code": _text(_get(raw, "batch_code"), f"{label}.batch_code", errors),
                "quantity": _decimal(
                    _get(raw, "quantity"),
                    f"{label}.quantity",
                    errors,
                    non_negative=True,
                ),
                "status": status,
                "expiry_date": _date(_get(raw, "expiry_date"), f"{label}.expiry_date", errors),
                "legacy_key": legacy_key,
                "metadata": _metadata(
                    _get(raw, "metadata"),
                    f"{label}.metadata",
                    errors,
                    warnings,
                ),
                "created_at": created_at,
                "updated_at": updated_at,
                "created_by_id": _optional_uuid(
                    _get(raw, "created_by", "created_by_id"),
                    f"{label}.created_by",
                    errors,
                ),
                "updated_by_id": _optional_uuid(
                    _get(raw, "updated_by", "updated_by_id"),
                    f"{label}.updated_by",
                    errors,
                ),
                "location_code": _text(
                    _get(raw, "location_code"),
                    f"{label}.location_code",
                    errors,
                ),
                "search_text": _text(
                    _get(raw, "search_text"),
                    f"{label}.search_text",
                    errors,
                ),
            }
        )

    return pallets


def _normalize_pieces(
    raw_rows: list[Any],
    errors: list[str],
    warnings: list[str],
) -> list[dict[str, Any]]:
    pieces: list[dict[str, Any]] = []
    seen_ids: set[uuid.UUID] = set()
    seen_legacy_keys: set[str] = set()

    for index, raw in enumerate(raw_rows):
        label = f"pieces[{index}]"
        if not isinstance(raw, dict):
            _add_error(errors, f"{label}: سجل قطعة غير صالح")
            continue

        piece_id = _uuid(_get(raw, "id"), f"{label}.id", errors)
        item_name = _text(
            _get(raw, "item_name"),
            f"{label}.item_name",
            errors,
            required=True,
            nonblank=True,
        )
        if piece_id is None or item_name is None:
            continue

        if piece_id in seen_ids:
            _add_error(errors, f"{label}.id: UUID مكرر في المصدر")
        else:
            seen_ids.add(piece_id)

        legacy_key = _text(_get(raw, "legacy_key"), f"{label}.legacy_key", errors)
        if legacy_key is not None:
            if legacy_key in seen_legacy_keys:
                _add_error(errors, f"{label}.legacy_key: مفتاح مكرر في المصدر")
            else:
                seen_legacy_keys.add(legacy_key)

        created_at = _datetime(_get(raw, "created_at"), f"{label}.created_at", errors)
        if created_at is None:
            created_at = timezone.now()
            _add_warning(warnings, f"{label}: created_at مفقود، استُخدم وقت الاستيراد")
        updated_at = _datetime(
            _get(raw, "updated_at"),
            f"{label}.updated_at",
            errors,
            default=created_at,
        )

        pieces.append(
            {
                "id": piece_id,
                "company_id": _optional_uuid(
                    _get(raw, "company_id"),
                    f"{label}.company_id",
                    errors,
                ),
                "item_name": item_name,
                "batch_code": _text(_get(raw, "batch_code"), f"{label}.batch_code", errors),
                "quantity": _decimal(
                    _get(raw, "quantity"),
                    f"{label}.quantity",
                    errors,
                    non_negative=True,
                ),
                "storage_location": _text(
                    _get(raw, "storage_location"),
                    f"{label}.storage_location",
                    errors,
                ),
                "expiry_date": _date(_get(raw, "expiry_date"), f"{label}.expiry_date", errors),
                "legacy_key": legacy_key,
                "metadata": _metadata(
                    _get(raw, "metadata"),
                    f"{label}.metadata",
                    errors,
                    warnings,
                ),
                "created_at": created_at,
                "updated_at": updated_at,
                "created_by_id": _optional_uuid(
                    _get(raw, "created_by", "created_by_id"),
                    f"{label}.created_by",
                    errors,
                ),
                "updated_by_id": _optional_uuid(
                    _get(raw, "updated_by", "updated_by_id"),
                    f"{label}.updated_by",
                    errors,
                ),
                "search_text": _text(
                    _get(raw, "search_text"),
                    f"{label}.search_text",
                    errors,
                ),
            }
        )

    return pieces


def _normalize_activity_logs(
    raw_rows: list[Any],
    errors: list[str],
    warnings: list[str],
) -> list[dict[str, Any]]:
    logs: list[dict[str, Any]] = []
    seen_ids: set[uuid.UUID] = set()
    seen_legacy_keys: set[str] = set()

    for index, raw in enumerate(raw_rows):
        label = f"activity_logs[{index}]"
        if not isinstance(raw, dict):
            _add_error(errors, f"{label}: سجل حركة غير صالح")
            continue

        log_id = _uuid(_get(raw, "id"), f"{label}.id", errors)
        action_type = _text(
            _get(raw, "action_type"),
            f"{label}.action_type",
            errors,
            required=True,
            nonblank=True,
        )
        if log_id is None or action_type is None:
            continue

        if log_id in seen_ids:
            _add_error(errors, f"{label}.id: UUID مكرر في المصدر")
        else:
            seen_ids.add(log_id)

        legacy_key = _text(_get(raw, "legacy_key"), f"{label}.legacy_key", errors)
        if legacy_key is not None:
            if legacy_key in seen_legacy_keys:
                _add_error(errors, f"{label}.legacy_key: مفتاح مكرر في المصدر")
            else:
                seen_legacy_keys.add(legacy_key)

        created_at = _datetime(_get(raw, "created_at"), f"{label}.created_at", errors)
        if created_at is None:
            created_at = timezone.now()
            _add_warning(warnings, f"{label}: created_at مفقود، استُخدم وقت الاستيراد")

        quantity = _decimal(_get(raw, "quantity"), f"{label}.quantity", errors)
        if quantity is not None and quantity < 0:
            _add_warning(warnings, f"{label}: quantity سالب ومحفوظ كما هو")
        remaining = _decimal(
            _get(raw, "remaining_quantity"),
            f"{label}.remaining_quantity",
            errors,
        )
        if remaining is not None and remaining < 0:
            _add_warning(warnings, f"{label}: remaining_quantity سالب ومحفوظ كما هو")

        logs.append(
            {
                "id": log_id,
                "action_type": action_type,
                "item_name": _text(_get(raw, "item_name"), f"{label}.item_name", errors),
                "company_id": _optional_uuid(
                    _get(raw, "company_id"),
                    f"{label}.company_id",
                    errors,
                ),
                "batch_code": _text(_get(raw, "batch_code"), f"{label}.batch_code", errors),
                "quantity": quantity,
                "remaining_quantity": remaining,
                "source_location": _text(
                    _get(raw, "source_location"),
                    f"{label}.source_location",
                    errors,
                ),
                "destination_location": _text(
                    _get(raw, "destination_location"),
                    f"{label}.destination_location",
                    errors,
                ),
                "user_id": _optional_uuid(
                    _get(raw, "user_id"),
                    f"{label}.user_id",
                    errors,
                ),
                "metadata": _metadata(
                    _get(raw, "metadata"),
                    f"{label}.metadata",
                    errors,
                    warnings,
                ),
                "legacy_key": legacy_key,
                "created_at": created_at,
            }
        )

    return logs


def _validate_links(plan: ImportPlan, errors: list[str]) -> None:
    user_ids = {row["id"] for row in plan.users}
    profile_ids = {row["user_id"] for row in plan.profiles}
    company_ids = {row["id"] for row in plan.companies}

    missing_profiles = user_ids - profile_ids
    if missing_profiles:
        _add_error(
            errors,
            f"profiles: {len(missing_profiles)} مستخدم بلا Profile مطابق",
        )

    extra_profiles = profile_ids - user_ids
    if extra_profiles:
        _add_error(
            errors,
            f"profiles: {len(extra_profiles)} Profile بدون مستخدم مطابق",
        )

    for row in plan.pallets:
        if row["company_id"] is not None and row["company_id"] not in company_ids:
            _add_error(errors, f"pallets[{row['id']}].company_id: شركة غير موجودة")
        for field in ("created_by_id", "updated_by_id"):
            if row[field] is not None and row[field] not in profile_ids:
                _add_error(errors, f"pallets[{row['id']}].{field}: Profile غير موجود")

    for row in plan.pieces:
        if row["company_id"] is not None and row["company_id"] not in company_ids:
            _add_error(errors, f"pieces[{row['id']}].company_id: شركة غير موجودة")
        for field in ("created_by_id", "updated_by_id"):
            if row[field] is not None and row[field] not in profile_ids:
                _add_error(errors, f"pieces[{row['id']}].{field}: Profile غير موجود")

    for row in plan.activity_logs:
        if row["company_id"] is not None and row["company_id"] not in company_ids:
            _add_error(
                errors,
                f"activity_logs[{row['id']}].company_id: شركة غير موجودة",
            )
        if row["user_id"] is not None and row["user_id"] not in profile_ids:
            _add_error(
                errors,
                f"activity_logs[{row['id']}].user_id: Profile غير موجود",
            )


def load_plan(source_path: Path, users_path: Path | None = None) -> ImportPlan:
    source_path = Path(source_path).expanduser().resolve()
    if not source_path.exists():
        raise ImportValidationError([f"المصدر غير موجود: {source_path}"])

    payload = _source_payload(source_path)
    if users_path is not None:
        users_path = Path(users_path).expanduser().resolve()
        payload["users"] = _users_payload(users_path)

    if any(key in payload for key in ("items", "pcs", "cos", "log")):
        has_users = bool(_rows(payload, "users", "auth_users", "auth.users"))
        if not has_users:
            raise ImportValidationError(
                [
                    "هذا يبدو تنسيق legacy v1 ولا يحفظ UUIDs. "
                    "استخدم Backup v2 أو تصدير جداول Supabase كـ JSON مع auth.users."
                ]
            )

    raw_users = _rows(payload, "users", "auth_users", "auth.users")
    raw_profiles = _rows(payload, "profiles")
    raw_companies = _rows(payload, "companies")
    raw_pallets = _rows(payload, "pallets")
    raw_pieces = _rows(payload, "pieces")
    raw_activity_logs = _rows(payload, "activity_logs", "activity")

    errors: list[str] = []
    warnings: list[str] = []

    if not raw_users:
        _add_error(
            errors,
            "users: لا يوجد تصدير لمستخدمي auth.users. زوّد الملف بـ users أو استخدم --users.",
        )
    if not raw_profiles:
        _add_error(errors, "profiles: لا يوجد تصدير Profiles.")

    users = _normalize_users(raw_users, errors, warnings)
    users_by_id = {row["id"]: row for row in users}
    profiles = _normalize_profiles(raw_profiles, users_by_id, errors, warnings)
    companies = _normalize_companies(raw_companies, errors, warnings)
    pallets = _normalize_pallets(raw_pallets, errors, warnings)
    pieces = _normalize_pieces(raw_pieces, errors, warnings)
    activity_logs = _normalize_activity_logs(raw_activity_logs, errors, warnings)

    source_label = str(source_path)
    if users_path is not None:
        source_label = f"{source_label} + {users_path}"

    source_exported_at = _text(
        _get(payload, "exported_at", "exportedAt"),
        "exported_at",
        errors,
    )
    data_kind = _text(_get(payload, "data_kind", "dataKind"), "data_kind", errors)

    plan = ImportPlan(
        source_label=source_label,
        exported_at=source_exported_at,
        data_kind=data_kind,
        users=users,
        profiles=profiles,
        companies=companies,
        pallets=pallets,
        pieces=pieces,
        activity_logs=activity_logs,
        warnings=warnings,
        errors=errors,
    )
    _validate_links(plan, errors)

    if errors:
        raise ImportValidationError(errors)
    return plan


def assert_local_database() -> None:
    if connection.vendor != "postgresql":
        raise ImportValidationError(["الاستيراد يتطلب PostgreSQL"])
    host = (connection.settings_dict.get("HOST") or "").strip().lower()
    if host not in {"", "127.0.0.1", "localhost", "::1"}:
        raise ImportValidationError(
            [f"قاعدة البيانات ليست محلية (HOST={host}). تم إيقاف الاستيراد."]
        )


def table_counts() -> dict[str, int]:
    return {
        table: model.objects.count()
        for table, model in MODEL_BY_TABLE.items()
    }


def _bulk_create(model: type[Model], rows: list[dict[str, Any]], fields: tuple[str, ...]) -> None:
    objects = [model(**{field: row[field] for field in fields}) for row in rows]
    if objects:
        model.objects.bulk_create(objects, batch_size=500)


def _restore_timestamps(
    model: type[Model],
    rows: list[dict[str, Any]],
    pk_field: str,
    fields: tuple[str, ...],
) -> None:
    for row in rows:
        update = {field: row[field] for field in fields if field in row}
        if update:
            model.objects.filter(**{pk_field: row[pk_field]}).update(**update)


def import_plan(plan: ImportPlan) -> VerificationResult:
    before = table_counts()
    if any(before.values()):
        raise ImportValidationError(
            [
                "قاعدة البيانات المحلية ليست فارغة. "
                "لا يتم الاستيراد أو الاستبدال دون موافقة صريحة وتوثيق. "
                f"الأعداد الحالية: {before}"
            ]
        )

    was_connected = post_save.disconnect(create_profile_for_user, sender=User)
    try:
        with transaction.atomic():
            if any(table_counts().values()):
                raise ImportValidationError(
                    ["ظهرت سجلات أثناء بدء الاستيراد. تم الإلغاء."]
                )

            _bulk_create(User, plan.users, INSERT_FIELDS["users"])
            _restore_timestamps(
                User,
                plan.users,
                "id",
                ("created_at", "updated_at"),
            )

            _bulk_create(Profile, plan.profiles, INSERT_FIELDS["profiles"])
            _restore_timestamps(
                Profile,
                plan.profiles,
                "user_id",
                ("created_at", "updated_at"),
            )

            _bulk_create(Company, plan.companies, INSERT_FIELDS["companies"])
            _restore_timestamps(
                Company,
                plan.companies,
                "id",
                ("created_at", "updated_at"),
            )

            _bulk_create(Pallet, plan.pallets, INSERT_FIELDS["pallets"])
            _restore_timestamps(
                Pallet,
                plan.pallets,
                "id",
                ("created_at", "updated_at"),
            )

            _bulk_create(Piece, plan.pieces, INSERT_FIELDS["pieces"])
            _restore_timestamps(
                Piece,
                plan.pieces,
                "id",
                ("created_at", "updated_at"),
            )

            _bulk_create(ActivityLog, plan.activity_logs, INSERT_FIELDS["activity_logs"])
            _restore_timestamps(
                ActivityLog,
                plan.activity_logs,
                "id",
                ("created_at",),
            )

            result = verify_plan(plan, before)
            if not result.ok:
                raise ImportVerificationError(result)
        return result
    finally:
        if was_connected:
            post_save.connect(create_profile_for_user, sender=User)


def _fk_orphans() -> dict[str, int]:
    profile_ids = Profile.objects.values("user_id")
    company_ids = Company.objects.values("id")
    return {
        "profiles.user_id": Profile.objects.exclude(user_id__in=User.objects.values("id")).count(),
        "pallets.company_id": Pallet.objects.filter(company_id__isnull=False)
        .exclude(company_id__in=company_ids)
        .count(),
        "pallets.created_by_id": Pallet.objects.filter(created_by_id__isnull=False)
        .exclude(created_by_id__in=profile_ids)
        .count(),
        "pallets.updated_by_id": Pallet.objects.filter(updated_by_id__isnull=False)
        .exclude(updated_by_id__in=profile_ids)
        .count(),
        "pieces.company_id": Piece.objects.filter(company_id__isnull=False)
        .exclude(company_id__in=company_ids)
        .count(),
        "pieces.created_by_id": Piece.objects.filter(created_by_id__isnull=False)
        .exclude(created_by_id__in=profile_ids)
        .count(),
        "pieces.updated_by_id": Piece.objects.filter(updated_by_id__isnull=False)
        .exclude(updated_by_id__in=profile_ids)
        .count(),
        "activity_logs.company_id": ActivityLog.objects.filter(company_id__isnull=False)
        .exclude(company_id__in=company_ids)
        .count(),
        "activity_logs.user_id": ActivityLog.objects.filter(user_id__isnull=False)
        .exclude(user_id__in=profile_ids)
        .count(),
    }


def _values_equal(left: Any, right: Any) -> bool:
    return left == right


def _compare_rows(plan: ImportPlan) -> tuple[int, list[str]]:
    total = 0
    details: list[str] = []
    rows_by_table = plan.rows()
    for table in TABLE_ORDER:
        rows = rows_by_table[table]
        model = MODEL_BY_TABLE[table]
        pk_field = PK_FIELD[table]
        ids = [row[pk_field] for row in rows]
        objects = model.objects.in_bulk(ids)
        for row in rows:
            obj = objects.get(row[pk_field])
            if obj is None:
                continue
            for field in COMPARE_FIELDS[table]:
                source_value = row[field]
                db_value = getattr(obj, field)
                if _values_equal(source_value, db_value):
                    continue
                total += 1
                if len(details) < 50:
                    if field == "password":
                        details.append(f"{table}[{row[pk_field]}]: password hash مختلف")
                    else:
                        details.append(
                            f"{table}[{row[pk_field]}].{field}: المصدر={source_value!r} / القاعدة={db_value!r}"
                        )
    return total, details


def _generated_checks(plan: ImportPlan) -> tuple[list[str], list[str]]:
    mismatches: list[str] = []
    errors: list[str] = []

    pallets = Pallet.objects.in_bulk([row["id"] for row in plan.pallets])
    for row in plan.pallets:
        obj = pallets.get(row["id"])
        if obj is None:
            continue
        if obj.location_code is None:
            errors.append(f"pallets[{row['id']}]: location_code مولّد بقيمة NULL")
        source_location = row.get("location_code")
        if source_location not in (None, "") and source_location != obj.location_code:
            mismatches.append(
                f"pallets[{row['id']}].location_code: المصدر={source_location!r} / المولّد={obj.location_code!r}"
            )
        if obj.search_text is None:
            errors.append(f"pallets[{row['id']}]: search_text مولّد بقيمة NULL")
        source_search = row.get("search_text")
        if source_search not in (None, "") and source_search != obj.search_text:
            mismatches.append(
                f"pallets[{row['id']}].search_text: المصدر={source_search!r} / المولّد={obj.search_text!r}"
            )

    pieces = Piece.objects.in_bulk([row["id"] for row in plan.pieces])
    for row in plan.pieces:
        obj = pieces.get(row["id"])
        if obj is None:
            continue
        if obj.search_text is None:
            errors.append(f"pieces[{row['id']}]: search_text مولّد بقيمة NULL")
        source_search = row.get("search_text")
        if source_search not in (None, "") and source_search != obj.search_text:
            mismatches.append(
                f"pieces[{row['id']}].search_text: المصدر={source_search!r} / المولّد={obj.search_text!r}"
            )

    return mismatches, errors


def _schema_checks() -> tuple[list[str], list[str]]:
    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT indexname FROM pg_indexes WHERE schemaname = 'public'"
        )
        indexes = {row[0] for row in cursor.fetchall()}
        cursor.execute(
            "SELECT conname FROM pg_constraint WHERE connamespace = 'public'::regnamespace"
        )
        constraints = {row[0] for row in cursor.fetchall()}
    return (
        sorted(EXPECTED_INDEXES - indexes),
        sorted(EXPECTED_CONSTRAINTS - constraints),
    )


def verify_plan(plan: ImportPlan, before: dict[str, int]) -> VerificationResult:
    source_counts = plan.counts()
    after = table_counts()
    rows_by_table = plan.rows()
    missing: dict[str, list[str]] = {}
    extra: dict[str, list[str]] = {}
    duplicate_source: dict[str, int] = {}

    for table in TABLE_ORDER:
        rows = rows_by_table[table]
        pk_field = PK_FIELD[table]
        ids = [row[pk_field] for row in rows]
        id_set = set(ids)
        db_ids = set(
            MODEL_BY_TABLE[table].objects.values_list(pk_field, flat=True)
        )
        missing[table] = sorted(str(value) for value in id_set - db_ids)[:100]
        extra[table] = sorted(str(value) for value in db_ids - id_set)[:100]
        duplicate_source[table] = len(ids) - len(id_set)

    data_mismatch_count, data_mismatch_details = _compare_rows(plan)
    generated_mismatches, generated_errors = _generated_checks(plan)
    missing_indexes, missing_constraints = _schema_checks()

    role_counts_source = dict(
        Counter(row["role"] for row in plan.profiles)
    )
    role_counts_db = dict(
        Counter(Profile.objects.values_list("role", flat=True))
    )

    errors: list[str] = []
    if after != source_counts:
        errors.append("أعداد السجلات بعد الاستيراد لا تطابق المصدر")
    for table in TABLE_ORDER:
        if missing[table]:
            errors.append(f"{table}: {len(missing[table])} سجل مفقود")
        if extra[table]:
            errors.append(f"{table}: {len(extra[table])} سجل زائد")
        if duplicate_source[table]:
            errors.append(f"{table}: {duplicate_source[table]} UUID مكرر في المصدر")
    if data_mismatch_count:
        errors.append(f"يوجد {data_mismatch_count} اختلاف في قيم السجلات")
    if missing_indexes:
        errors.append(f"فهارس مفقودة: {', '.join(missing_indexes)}")
    if missing_constraints:
        errors.append(f"قيود مفقودة: {', '.join(missing_constraints)}")

    fk_orphans = _fk_orphans()
    for name, count in fk_orphans.items():
        if count:
            errors.append(f"Foreign Key يتيم: {name} ({count})")

    warnings = list(plan.warnings)
    if generated_mismatches:
        _add_warning(
            warnings,
            f"اختلافات بين قيم المصدر والقيم المولّدة محلياً: {len(generated_mismatches)}",
        )

    return VerificationResult(
        before=before,
        source_counts=source_counts,
        after=after,
        missing=missing,
        extra=extra,
        duplicate_source=duplicate_source,
        fk_orphans=fk_orphans,
        data_mismatch_count=data_mismatch_count,
        data_mismatch_details=data_mismatch_details,
        generated_mismatches=generated_mismatches,
        generated_errors=generated_errors,
        missing_indexes=missing_indexes,
        missing_constraints=missing_constraints,
        role_counts_source=role_counts_source,
        role_counts_db=role_counts_db,
        warnings=warnings,
        errors=errors,
    )


def _password_hash_summary(users: list[dict[str, Any]]) -> dict[str, int]:
    summary = {"bcrypt": 0, "other": 0, "empty": 0}
    for row in users:
        password = row["password"]
        if not password:
            summary["empty"] += 1
        elif password.startswith(("$2a$", "$2b$", "$2y$")):
            summary["bcrypt"] += 1
        else:
            summary["other"] += 1
    return summary


def write_report(
    plan: ImportPlan,
    result: VerificationResult,
    report_path: Path,
) -> None:
    status = "PASS" if result.ok else "FAIL"
    password_summary = _password_hash_summary(plan.users)
    rejected = sum(
        max(0, result.source_counts[table] - result.after[table])
        for table in TABLE_ORDER
    )
    is_sample = (plan.data_kind or "").strip().lower() == "sample"
    data_kind_label = "بيانات تجريبية (Sample)" if is_sample else "تصدير فعلي من Supabase"
    lines = [
        "# تقرير ترحيل البيانات",
        "",
    ]
    if is_sample:
        lines.extend(
            [
                "> **تنبيه:** هذه البيانات تجريبية (Sample Dataset) وليست تصديراً حقيقياً من Supabase. "
                "تم استخدامها لاختبار الترحيل فقط.",
                "",
            ]
        )
    lines.extend(
        [
            f"- **النتيجة النهائية:** {status}",
            f"- **تاريخ التقرير:** {timezone.now().isoformat()}",
            f"- **تاريخ تصدير المصدر:** `{plan.exported_at or 'غير متوفر'}`",
            f"- **المصدر:** `{plan.source_label}`",
            f"- **نوع البيانات:** {data_kind_label}",
            "- **قاعدة الهدف:** PostgreSQL المحلية فقط",
            f"- **السجلات المرفوضة:** {rejected}",
            "",
            "## أعداد السجلات",
            "",
            "| الجدول | المصدر | قبل | بعد | مستورد | مرفوض | الفرق |",
            "|---|---:|---:|---:|---:|---:|---:|",
        ]
    )

    for table in TABLE_ORDER:
        source = result.source_counts[table]
        before = result.before[table]
        after = result.after[table]
        imported = max(0, after - before)
        rejected = max(0, source - after)
        lines.append(
            f"| `{table}` | {source} | {before} | {after} | "
            f"{imported} | {rejected} | {after - source} |"
        )

    lines.extend(
        [
            "",
            "## UUIDs والسجلات",
            "",
            "| الجدول | المصدر | في القاعدة | مفقود | زائد | مكرر بالمصدر |",
            "|---|---:|---:|---:|---:|---:|",
        ]
    )
    for table in TABLE_ORDER:
        lines.append(
            f"| `{table}` | {result.source_counts[table]} | {result.after[table]} | "
            f"{len(result.missing[table])} | {len(result.extra[table])} | "
            f"{result.duplicate_source[table]} |"
        )

    lines.extend(
        [
            "",
            "## سلامة Foreign Keys",
            "",
            "| العلاقة | سجلات يتيمة |",
            "|---|---:|",
        ]
    )
    for name, count in result.fk_orphans.items():
        lines.append(f"| `{name}` | {count} |")

    lines.extend(
        [
            "",
            "## المستخدمون وProfiles",
            "",
            f"- مستخدمون في المصدر: **{result.source_counts['users']}**",
            f"- Profiles في المصدر: **{result.source_counts['profiles']}**",
            f"- الأدوار في المصدر: `{result.role_counts_source}`",
            f"- الأدوار في القاعدة: `{result.role_counts_db}`",
            "- كلمات المرور: تم نسخ `encrypted_password` كما هو دون إعادة تعيين أو إنشاء كلمات مرور.",
            f"- تنسيقات كلمات المرور: bcrypt={password_summary['bcrypt']}، أخرى={password_summary['other']}، فارغة={password_summary['empty']}.",
            "- توافق bcrypt: مدعوم في `User.check_password` ومختبر محلياً على `$2a$` و`$2b$` و`$2y$`؛ التحقق الفعلي لكل مستخدم يحتاج كلمة مرور اختبار معروفة.",
            "",
            "## البيانات والترميز العربي",
            "",
            f"- مقارنة الحقول المستوردة كلها (بما فيها النصوص العربية والتواريخ): **{result.data_mismatch_count} اختلاف**.",
            "- تمت مقارنة `created_at` و`updated_at` و`last_login` و`created_at` لسجلات الحركة مع المصدر.",
        ]
    )
    if result.data_mismatch_details:
        lines.append("- عينات الاختلافات:")
        for detail in result.data_mismatch_details:
            lines.append(f"  - {detail}")

    lines.extend(
        [
            "",
            "## الأعمدة المولّدة",
            "",
            f"- اختلافات بين قيمة المصدر والقيمة المولّدة محلياً: **{len(result.generated_mismatches)}**.",
            f"- أخطاء توليد: **{len(result.generated_errors)}**.",
        ]
    )
    for detail in (result.generated_mismatches + result.generated_errors)[:20]:
        lines.append(f"  - {detail}")

    lines.extend(
        [
            "",
            "## الفهارس والقيود",
            "",
            f"- فهارس مفقودة: `{result.missing_indexes or 'لا يوجد'}`",
            f"- قيود مفقودة: `{result.missing_constraints or 'لا يوجد'}`",
            "",
            "## الأخطاء والتحذيرات",
            "",
            "### أخطاء",
            "",
        ]
    )
    if result.errors:
        for error in result.errors:
            lines.append(f"- {error}")
    else:
        lines.append("- لا توجد أخطاء.")

    lines.extend(["", "### تحذيرات", ""])
    if result.warnings:
        for warning in result.warnings:
            lines.append(f"- {warning}")
    else:
        lines.append("- لا توجد تحذيرات.")

    lines.extend(
        [
            "",
            "## الخلاصة",
            "",
            f"نتيجة التحقق النهائية: **{status}**.",
            "",
            "لم تُنفذ أي عمليات حذف أو استبدال لسجلات موجودة.",
            "لم تُعدَّل أي كلمة مرور أو hash، ولم تُنشأ كلمات مرور جديدة.",
            "",
        ]
    )
    if status == "FAIL":
        lines.append("تم التراجع عن جميع كتابات هذه المحاولة بعد فشل التحقق.")
        lines.append("")

    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text("\n".join(lines), encoding="utf-8")


def default_report_path() -> Path:
    return Path(settings.BASE_DIR).parent / "DATA_MIGRATION_REPORT.md"
