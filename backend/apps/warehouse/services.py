from decimal import Decimal

from django.db import IntegrityError, transaction
from rest_framework.exceptions import ValidationError

from .models import ActivityLog, Company, Pallet, Piece


def get_profile(user):
    return getattr(user, "profile", None)


def _json_value(value):
    if value is None:
        return None
    if isinstance(value, Decimal):
        return float(value)
    if hasattr(value, "isoformat"):
        return value.isoformat()
    return value


def log_activity(
    *,
    action_type,
    user,
    item_name=None,
    company=None,
    batch_code=None,
    quantity=None,
    remaining_quantity=None,
    source_location=None,
    destination_location=None,
    metadata=None,
):
    return ActivityLog.objects.create(
        action_type=action_type,
        item_name=item_name,
        company=company,
        batch_code=batch_code,
        quantity=quantity,
        remaining_quantity=remaining_quantity,
        source_location=source_location,
        destination_location=destination_location,
        user=get_profile(user),
        metadata=metadata or {},
    )


def resolve_company(name, *, user=None, log_create=True):
    clean = (name or "").strip()
    if not clean:
        return None

    existing = Company.objects.filter(name__iexact=clean).first()
    if existing is not None:
        return existing

    try:
        with transaction.atomic():
            company = Company.objects.create(name=clean)
    except IntegrityError:
        existing = Company.objects.filter(name__iexact=clean).first()
        if existing is not None:
            return existing
        raise

    if log_create and user is not None:
        log_activity(
            action_type="company_in",
            user=user,
            item_name=company.name,
            company=company,
        )
    return company


def duplicate_pallet_warning(item_name, batch_code, company, exclude_id=None):
    query = Pallet.objects.select_related("company")
    if batch_code:
        query = query.filter(batch_code__iexact=batch_code)
    else:
        query = query.filter(item_name__iexact=item_name)
        if company is not None:
            query = query.filter(company=company)
    if exclude_id is not None:
        query = query.exclude(pk=exclude_id)

    rows = list(query[:4])
    if not rows:
        return None

    locations = "، ".join(
        f"{row.location_code} ({_json_value(row.quantity) or 0})" for row in rows
    )
    return f"تنبيه: المادة أو الباتش موجود مسبقاً في: {locations}"


def pallet_warning_for_piece(item_name, batch_code, company_name):
    batch = (batch_code or "").strip()
    item = (item_name or "").strip()
    if not batch and not item:
        return None

    query = Pallet.objects.select_related("company")
    if batch:
        query = query.filter(batch_code__iexact=batch)
    else:
        query = query.filter(item_name__iexact=item)

    clean_company = (company_name or "").strip()
    if clean_company:
        company = Company.objects.filter(name__iexact=clean_company).first()
        if company is not None:
            query = query.filter(company=company)

    rows = list(query[:20])
    if not rows:
        return None

    locations = "، ".join(
        f"{row.location_code} ({_json_value(row.quantity) or 0})" for row in rows
    )
    return f"تنبيه: هذه المادة موجودة أيضاً في الباليتات: {locations}"


def save_pallet(data, *, user, pallet=None):
    profile = get_profile(user)
    company = resolve_company(data.get("company_name"), user=user)
    quantity = data.get("quantity")

    if pallet is None:
        row_code = data["row_code"]
        position = data["position_number"]
        level = data["level_number"]

        if Pallet.objects.filter(
            row_code=row_code,
            position_number=position,
            level_number=level,
        ).exists():
            raise ValidationError(
                {"detail": "هذا الموقع مشغول بالفعل، اختر موقعاً آخر"}
            )

        try:
            with transaction.atomic():
                pallet = Pallet.objects.create(
                    row_code=row_code,
                    position_number=position,
                    level_number=level,
                    company=company,
                    item_name=data["item_name"],
                    batch_code=data.get("batch_code") or None,
                    gtin=data.get("gtin") or None,
                    quantity=quantity,
                    status=data.get("status") or "normal",
                    expiry_date=data.get("expiry_date"),
                    created_by=profile,
                    updated_by=profile,
                )
                log_activity(
                    action_type="pallet_in",
                    user=user,
                    item_name=pallet.item_name,
                    company=company,
                    batch_code=pallet.batch_code,
                    quantity=pallet.quantity,
                    remaining_quantity=pallet.quantity,
                    source_location=pallet.location_code,
                    metadata={
                        "status": pallet.status,
                        "expiry_date": _json_value(pallet.expiry_date),
                    },
                )
        except IntegrityError as exc:
            raise ValidationError(
                {"detail": "هذا الموقع مشغول بالفعل، اختر موقعاً آخر"}
            ) from exc
    else:
        previous = {
            "item_name": pallet.item_name,
            "company_id": str(pallet.company_id) if pallet.company_id else None,
            "batch_code": pallet.batch_code,
            "gtin": pallet.gtin,
            "quantity": _json_value(pallet.quantity),
            "status": pallet.status,
            "expiry_date": _json_value(pallet.expiry_date),
            "location_code": pallet.location_code,
        }

        if "company_name" in data:
            pallet.company = company
        if "item_name" in data:
            pallet.item_name = data["item_name"]
        if "batch_code" in data:
            pallet.batch_code = data.get("batch_code") or None
        if "gtin" in data:
            pallet.gtin = data.get("gtin") or None
        if "quantity" in data:
            pallet.quantity = quantity
        if "status" in data:
            pallet.status = data["status"]
        if "expiry_date" in data:
            pallet.expiry_date = data.get("expiry_date")
        pallet.updated_by = profile

        with transaction.atomic():
            pallet.save()
            log_activity(
                action_type="pallet_edit",
                user=user,
                item_name=pallet.item_name,
                company=pallet.company,
                batch_code=pallet.batch_code,
                quantity=pallet.quantity,
                remaining_quantity=pallet.quantity,
                source_location=pallet.location_code,
                metadata={
                    "previous": previous,
                    "status": pallet.status,
                    "expiry_date": _json_value(pallet.expiry_date),
                },
            )

    warning = duplicate_pallet_warning(
        pallet.item_name,
        pallet.batch_code,
        pallet.company,
        exclude_id=pallet.pk,
    )
    return pallet, warning


@transaction.atomic
def withdraw_quantity(*, location, quantity, user):
    if quantity is None or quantity <= 0:
        raise ValidationError(
            {"detail": "الكمية المسحوبة يجب أن تكون أكبر من صفر"}
        )

    try:
        pallet = (
            Pallet.objects.select_for_update(of=("self",))
            .select_related("company")
            .get(location_code=location)
        )
    except Pallet.DoesNotExist:
        raise ValidationError({"detail": f"الموقع {location} غير موجود"}) from None

    if pallet.quantity is None:
        raise ValidationError(
            {"detail": "لا توجد كمية مسجلة في هذا الموقع"}
        )
    if quantity > pallet.quantity:
        raise ValidationError(
            {
                "detail": (
                    f"الكمية المطلوبة أكبر من المتوفر ({quantity}). "
                    f"المتوفر: {pallet.quantity}"
                )
            }
        )

    remaining = pallet.quantity - quantity
    cleared = remaining <= 0

    if cleared:
        pallet.delete()
        remaining = Decimal("0")
    else:
        pallet.quantity = remaining
        pallet.save(update_fields=["quantity", "updated_at"])

    log_activity(
        action_type="withdraw",
        user=user,
        item_name=pallet.item_name,
        company=pallet.company,
        batch_code=pallet.batch_code,
        quantity=quantity,
        remaining_quantity=remaining,
        source_location=location,
        metadata={"cleared": cleared, "status": pallet.status},
    )

    return {"remaining": float(remaining), "cleared": cleared}


@transaction.atomic
def move_pallet(
    *,
    source,
    row_code,
    position_number,
    level_number,
    user,
):
    destination = f"{row_code}-{position_number:02d}-{level_number:02d}"
    if destination == source:
        raise ValidationError({"detail": "اختر موقعاً مختلفاً"})

    try:
        pallet = (
            Pallet.objects.select_for_update(of=("self",))
            .select_related("company")
            .get(location_code=source)
        )
    except Pallet.DoesNotExist:
        raise ValidationError({"detail": f"الموقع {source} غير موجود"}) from None

    if Pallet.objects.filter(location_code=destination).exists():
        raise ValidationError({"detail": f"الموقع الجديد {destination} مشغول"})

    pallet.row_code = row_code
    pallet.position_number = position_number
    pallet.level_number = level_number
    pallet.save(update_fields=["row_code", "position_number", "level_number", "updated_at"])

    log_activity(
        action_type="move",
        user=user,
        item_name=pallet.item_name,
        company=pallet.company,
        batch_code=pallet.batch_code,
        quantity=pallet.quantity,
        source_location=source,
        destination_location=destination,
        metadata={"status": pallet.status},
    )

    return {"destination": destination}


def clear_pallet(*, pallet, user):
    with transaction.atomic():
        log_activity(
            action_type="pallet_out",
            user=user,
            item_name=pallet.item_name,
            company=pallet.company,
            batch_code=pallet.batch_code,
            quantity=pallet.quantity,
            source_location=pallet.location_code,
            metadata={
                "status": pallet.status,
                "expiry_date": _json_value(pallet.expiry_date),
            },
        )
        pallet.delete()


def save_piece(data, *, user, piece=None):
    profile = get_profile(user)
    company = resolve_company(data.get("company_name"), user=user)

    if piece is None:
        with transaction.atomic():
            piece = Piece.objects.create(
                company=company,
                item_name=data["item_name"],
                batch_code=data.get("batch_code") or None,
                gtin=data.get("gtin") or None,
                quantity=data.get("quantity"),
                storage_location=data.get("storage_location") or None,
                expiry_date=data.get("expiry_date"),
                created_by=profile,
                updated_by=profile,
            )
            log_activity(
                action_type="piece_in",
                user=user,
                item_name=piece.item_name,
                company=company,
                batch_code=piece.batch_code,
                quantity=piece.quantity,
                source_location=piece.storage_location,
                metadata={"expiry_date": _json_value(piece.expiry_date)},
            )
    else:
        previous = {
            "item_name": piece.item_name,
            "company_id": str(piece.company_id) if piece.company_id else None,
            "batch_code": piece.batch_code,
            "gtin": piece.gtin,
            "quantity": _json_value(piece.quantity),
            "storage_location": piece.storage_location,
            "expiry_date": _json_value(piece.expiry_date),
        }

        if "company_name" in data:
            piece.company = company
        if "item_name" in data:
            piece.item_name = data["item_name"]
        if "batch_code" in data:
            piece.batch_code = data.get("batch_code") or None
        if "gtin" in data:
            piece.gtin = data.get("gtin") or None
        if "quantity" in data:
            piece.quantity = data.get("quantity")
        if "storage_location" in data:
            piece.storage_location = data.get("storage_location") or None
        if "expiry_date" in data:
            piece.expiry_date = data.get("expiry_date")
        piece.updated_by = profile

        with transaction.atomic():
            piece.save()
            log_activity(
                action_type="piece_edit",
                user=user,
                item_name=piece.item_name,
                company=piece.company,
                batch_code=piece.batch_code,
                quantity=piece.quantity,
                source_location=piece.storage_location,
                metadata={
                    "previous": previous,
                    "expiry_date": _json_value(piece.expiry_date),
                },
            )

    return piece


def delete_piece(*, piece, user):
    with transaction.atomic():
        log_activity(
            action_type="piece_delete",
            user=user,
            item_name=piece.item_name,
            company=piece.company,
            batch_code=piece.batch_code,
            quantity=piece.quantity,
            source_location=piece.storage_location,
            metadata={"expiry_date": _json_value(piece.expiry_date)},
        )
        piece.delete()


def create_company(*, name, user, require_admin=False):
    clean = (name or "").strip()
    if Company.objects.filter(name__iexact=clean).exists():
        raise ValidationError({"detail": "اسم الشركة موجود مسبقاً"})

    try:
        with transaction.atomic():
            company = Company.objects.create(name=clean)
            log_activity(
                action_type="company_in",
                user=user,
                item_name=company.name,
                company=company,
            )
    except IntegrityError as exc:
        raise ValidationError({"detail": "اسم الشركة موجود مسبقاً"}) from exc
    return company


def update_company(*, company, name, user):
    clean = (name or "").strip()
    duplicate = (
        Company.objects.filter(name__iexact=clean)
        .exclude(pk=company.pk)
        .exists()
    )
    if duplicate:
        raise ValidationError({"detail": "اسم الشركة موجود مسبقاً"})

    previous_name = company.name
    with transaction.atomic():
        company.name = clean
        company.save(update_fields=["name", "updated_at"])
        log_activity(
            action_type="company_edit",
            user=user,
            item_name=company.name,
            company=company,
            metadata={"previous_name": previous_name},
        )
    return company


def delete_company(*, company, user):
    linked = company.pallets.count() + company.pieces.count()
    if linked > 0:
        raise ValidationError(
            {
                "detail": (
                    f"لا يمكن حذف الشركة لارتباطها بـ {linked} سجل. "
                    "أعد ربط السجلات أولاً."
                )
            }
        )

    with transaction.atomic():
        log_activity(
            action_type="company_delete",
            user=user,
            item_name=company.name,
            metadata={"company_id": str(company.pk)},
        )
        company.delete()
