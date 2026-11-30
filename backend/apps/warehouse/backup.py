from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from common.normalization import ar_normalize

from .models import ActivityLog, Company, Pallet, Piece


def _create(model, **kwargs):
    try:
        with transaction.atomic():
            return model.objects.create(**kwargs), None
    except IntegrityError as exc:
        return None, exc


def _empty_section():
    return {"inserted": 0, "skipped": 0, "failed": 0, "errors": []}


def _push_error(section, message):
    if len(section["errors"]) < 25:
        section["errors"].append(message)


def _company_map():
    mapping = {}
    for company in Company.objects.all():
        mapping[ar_normalize(company.name)] = str(company.pk)
    return mapping


def _as_decimal(value):
    if value is None or value == "":
        return None
    try:
        return value
    except (TypeError, ValueError):
        return None


def import_backup(payload):
    started_at = timezone.now()

    companies = _empty_section()
    pallets = _empty_section()
    pieces = _empty_section()
    activity = _empty_section()

    company_id_by_key = _company_map()

    # ---- Companies ----
    for row in payload.get("companies", []):
        key = row.get("key")
        name = (row.get("name") or "").strip()
        if not name:
            companies["failed"] += 1
            _push_error(companies, "اسم شركة فارغ")
            continue
        if key in company_id_by_key:
            companies["skipped"] += 1
            continue
        company, error = _create(Company, name=name)
        if error is not None:
            existing = Company.objects.filter(name__iexact=name).first()
            if existing is not None:
                company_id_by_key[key] = str(existing.pk)
                companies["skipped"] += 1
                continue
            companies["failed"] += 1
            _push_error(companies, f"{name}: تعذر إنشاء الشركة")
            continue
        company_id_by_key[key] = str(company.pk)
        companies["inserted"] += 1

    # ---- Pallets ----
    existing_pallet_keys = set(
        Pallet.objects.exclude(legacy_key__isnull=True).values_list(
            "legacy_key", flat=True
        )
    )
    occupied_locations = set(
        Pallet.objects.values_list("location_code", flat=True)
    )

    for row in payload.get("pallets", []):
        legacy_key = row.get("legacy_key")
        location_code = row.get("location_code")
        if legacy_key in existing_pallet_keys:
            pallets["skipped"] += 1
            continue
        if location_code in occupied_locations:
            pallets["failed"] += 1
            _push_error(
                pallets,
                f"{location_code}: الموقع مشغول بسجل آخر، لم يتم استيراده",
            )
            continue

        company_key = row.get("company_key")
        try:
            pallet, error = _create(
                Pallet,
                row_code=row["row_code"],
                position_number=row["position_number"],
                level_number=row["level_number"],
                company_id=company_id_by_key.get(company_key),
                item_name=row["item_name"],
                batch_code=row.get("batch_code") or None,
                gtin=row.get("gtin") or None,
                quantity=_as_decimal(row.get("quantity")),
                status=row.get("status") or "normal",
                expiry_date=row.get("expiry_date") or None,
                legacy_key=legacy_key,
                metadata=row.get("metadata") or {},
            )
        except KeyError as exc:
            pallets["failed"] += 1
            _push_error(pallets, str(exc))
            continue
        if error is not None:
            if Pallet.objects.filter(legacy_key=legacy_key).exists():
                pallets["skipped"] += 1
            else:
                pallets["failed"] += 1
                _push_error(
                    pallets,
                    f"{row.get('row_code')}-{row.get('position_number')}-"
                    f"{row.get('level_number')}: {error}",
                )
            continue

        occupied_locations.add(location_code)
        existing_pallet_keys.add(legacy_key)
        pallets["inserted"] += 1

    # ---- Pieces ----
    existing_piece_keys = set(
        Piece.objects.exclude(legacy_key__isnull=True).values_list(
            "legacy_key", flat=True
        )
    )

    for row in payload.get("pieces", []):
        legacy_key = row.get("legacy_key")
        if legacy_key in existing_piece_keys:
            pieces["skipped"] += 1
            continue

        company_key = row.get("company_key")
        try:
            piece, error = _create(
                Piece,
                company_id=company_id_by_key.get(company_key),
                item_name=row["item_name"],
                batch_code=row.get("batch_code") or None,
                gtin=row.get("gtin") or None,
                quantity=_as_decimal(row.get("quantity")),
                storage_location=row.get("storage_location") or None,
                expiry_date=row.get("expiry_date") or None,
                legacy_key=legacy_key,
                metadata=row.get("metadata") or {},
            )
        except KeyError as exc:
            pieces["failed"] += 1
            _push_error(pieces, str(exc))
            continue
        if error is not None:
            if Piece.objects.filter(legacy_key=legacy_key).exists():
                pieces["skipped"] += 1
            else:
                pieces["failed"] += 1
                _push_error(pieces, f"{row.get('item_name')}: {error}")
            continue

        existing_piece_keys.add(legacy_key)
        pieces["inserted"] += 1

    # ---- Activity ----
    existing_log_keys = set(
        ActivityLog.objects.exclude(legacy_key__isnull=True).values_list(
            "legacy_key", flat=True
        )
    )

    for row in payload.get("activity", []):
        legacy_key = row.get("legacy_key")
        if legacy_key in existing_log_keys:
            activity["skipped"] += 1
            continue

        company_key = row.get("company_key")
        created_at = parse_datetime(row.get("created_at") or "")
        try:
            with transaction.atomic():
                log = ActivityLog.objects.create(
                    action_type=row["action_type"],
                    item_name=row.get("item_name"),
                    company_id=company_id_by_key.get(company_key),
                    batch_code=row.get("batch_code") or None,
                    quantity=_as_decimal(row.get("quantity")),
                    remaining_quantity=_as_decimal(
                        row.get("remaining_quantity")
                    ),
                    source_location=row.get("source_location") or None,
                    destination_location=row.get("destination_location") or None,
                    user_id=None,
                    metadata=row.get("metadata") or {},
                    legacy_key=legacy_key,
                )
                if created_at is not None:
                    ActivityLog.objects.filter(pk=log.pk).update(
                        created_at=created_at
                    )
        except KeyError as exc:
            activity["failed"] += 1
            _push_error(activity, str(exc))
            continue
        except IntegrityError as exc:
            if ActivityLog.objects.filter(legacy_key=legacy_key).exists():
                activity["skipped"] += 1
            else:
                activity["failed"] += 1
                _push_error(activity, str(exc))
            continue

        existing_log_keys.add(legacy_key)
        activity["inserted"] += 1

    return {
        "companies": companies,
        "pallets": pallets,
        "pieces": pieces,
        "activity": activity,
        "warnings": payload.get("warnings", []),
        "started_at": started_at,
        "finished_at": timezone.now(),
    }
