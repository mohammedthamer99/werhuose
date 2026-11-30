import uuid

from django.db import models
from django.db.models import F, Func, Q, TextField, Value
from django.db.models.functions import Cast, Coalesce, Concat, LPad, Lower, Now, Trim
from django.utils import timezone

from django.contrib.postgres.indexes import GinIndex


class PalletStatus(models.TextChoices):
    NORMAL = "normal", "عادي"
    HOLD = "hold", "معلق"
    RET = "ret", "مرتجع"


GEN_RANDOM_UUID = Func(function="gen_random_uuid", output_field=models.UUIDField())


class Company(models.Model):
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
        db_default=GEN_RANDOM_UUID,
    )
    name = models.TextField()
    created_at = models.DateTimeField(
        default=timezone.now,
        editable=False,
        db_default=Now(),
    )
    updated_at = models.DateTimeField(auto_now=True, db_default=Now())

    class Meta:
        db_table = "companies"
        verbose_name = "شركة"
        verbose_name_plural = "الشركات"
        constraints = [
            models.CheckConstraint(
                condition=Q(name__regex=r"[^ ]"),
                name="companies_name_check",
            ),
            models.UniqueConstraint(
                Lower(Trim(F("name"))),
                name="companies_name_unique",
            ),
        ]

    def __str__(self):
        return self.name


class Pallet(models.Model):
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
        db_default=GEN_RANDOM_UUID,
    )
    row_code = models.TextField()
    position_number = models.SmallIntegerField()
    level_number = models.SmallIntegerField()
    location_code = models.GeneratedField(
        expression=Concat(
            F("row_code"),
            Value("-", output_field=TextField()),
            LPad(
                Cast(F("position_number"), output_field=TextField()),
                2,
                Value("0", output_field=TextField()),
            ),
            Value("-", output_field=TextField()),
            LPad(
                Cast(F("level_number"), output_field=TextField()),
                2,
                Value("0", output_field=TextField()),
            ),
            output_field=TextField(),
        ),
        output_field=TextField(),
        db_persist=True,
        editable=False,
        null=True,
    )
    company = models.ForeignKey(
        Company,
        on_delete=models.RESTRICT,
        null=True,
        blank=True,
        related_name="pallets",
        db_index=False,
        db_column="company_id",
    )
    item_name = models.TextField()
    batch_code = models.TextField(null=True, blank=True)
    gtin = models.TextField(null=True, blank=True)
    quantity = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        null=True,
        blank=True,
    )
    status = models.CharField(
        max_length=10,
        choices=PalletStatus.choices,
        default=PalletStatus.NORMAL,
        db_default="normal",
    )
    expiry_date = models.DateField(null=True, blank=True)
    legacy_key = models.TextField(null=True, blank=True)
    metadata = models.JSONField(default=dict, db_default={})
    search_text = models.GeneratedField(
        expression=Func(
            Concat(
                Coalesce(F("item_name"), Value("", output_field=TextField())),
                Value(" ", output_field=TextField()),
                Coalesce(F("batch_code"), Value("", output_field=TextField())),
                output_field=TextField(),
            ),
            function="ar_normalize",
            output_field=TextField(),
        ),
        output_field=TextField(),
        db_persist=True,
        editable=False,
        null=True,
    )
    created_at = models.DateTimeField(
        default=timezone.now,
        editable=False,
        db_default=Now(),
    )
    updated_at = models.DateTimeField(auto_now=True, db_default=Now())
    created_by = models.ForeignKey(
        "accounts.Profile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_pallets",
        db_index=False,
        db_column="created_by",
    )
    updated_by = models.ForeignKey(
        "accounts.Profile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="updated_pallets",
        db_index=False,
        db_column="updated_by",
    )

    class Meta:
        db_table = "pallets"
        verbose_name = "باليت"
        verbose_name_plural = "الباليتات"
        constraints = [
            models.CheckConstraint(
                condition=Q(
                    row_code__in=["A", "B", "C", "D", "E", "F", "G", "H", "J", "K"]
                ),
                name="pallets_row_check",
            ),
            models.CheckConstraint(
                condition=Q(position_number__gte=1, position_number__lte=54),
                name="pallets_position_check",
            ),
            models.CheckConstraint(
                condition=(
                    Q(row_code__in=["A", "H"], level_number__gte=1, level_number__lte=4)
                    | (
                        ~Q(row_code__in=["A", "H"])
                        & Q(level_number__gte=1, level_number__lte=5)
                    )
                ),
                name="pallets_level_check",
            ),
            models.CheckConstraint(
                condition=Q(quantity__gte=0),
                name="pallets_quantity_check",
            ),
            models.CheckConstraint(
                condition=Q(item_name__regex=r"[^ ]"),
                name="pallets_item_name_check",
            ),
            models.UniqueConstraint(
                fields=["row_code", "position_number", "level_number"],
                name="pallets_location_unique",
            ),
            models.UniqueConstraint(
                fields=["location_code"],
                name="pallets_location_code_unique",
            ),
            models.UniqueConstraint(
                fields=["legacy_key"],
                name="pallets_legacy_key_key",
            ),
        ]
        indexes = [
            models.Index(fields=["company"], name="pallets_company_idx"),
            models.Index(fields=["status"], name="pallets_status_idx"),
            models.Index(fields=["gtin"], name="pallets_gtin_idx"),
            models.Index(fields=["expiry_date"], name="pallets_expiry_idx"),
            models.Index(
                fields=["row_code", "level_number"],
                name="pallets_row_level_idx",
            ),
            GinIndex(
                fields=["item_name"],
                name="pallets_item_trgm_idx",
                opclasses=["gin_trgm_ops"],
            ),
            GinIndex(
                fields=["batch_code"],
                name="pallets_batch_trgm_idx",
                opclasses=["gin_trgm_ops"],
            ),
            GinIndex(
                fields=["location_code"],
                name="pallets_location_trgm_idx",
                opclasses=["gin_trgm_ops"],
            ),
            GinIndex(
                fields=["search_text"],
                name="pallets_search_trgm_idx",
                opclasses=["gin_trgm_ops"],
            ),
        ]

    def __str__(self):
        return f"{self.location_code or ''} — {self.item_name}"


class Piece(models.Model):
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
        db_default=GEN_RANDOM_UUID,
    )
    company = models.ForeignKey(
        Company,
        on_delete=models.RESTRICT,
        null=True,
        blank=True,
        related_name="pieces",
        db_index=False,
        db_column="company_id",
    )
    item_name = models.TextField()
    batch_code = models.TextField(null=True, blank=True)
    gtin = models.TextField(null=True, blank=True)
    quantity = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        null=True,
        blank=True,
    )
    storage_location = models.TextField(null=True, blank=True)
    expiry_date = models.DateField(null=True, blank=True)
    legacy_key = models.TextField(null=True, blank=True)
    metadata = models.JSONField(default=dict, db_default={})
    search_text = models.GeneratedField(
        expression=Func(
            Concat(
                Coalesce(F("item_name"), Value("", output_field=TextField())),
                Value(" ", output_field=TextField()),
                Coalesce(F("batch_code"), Value("", output_field=TextField())),
                Value(" ", output_field=TextField()),
                Coalesce(
                    F("storage_location"),
                    Value("", output_field=TextField()),
                ),
                output_field=TextField(),
            ),
            function="ar_normalize",
            output_field=TextField(),
        ),
        output_field=TextField(),
        db_persist=True,
        editable=False,
        null=True,
    )
    created_at = models.DateTimeField(
        default=timezone.now,
        editable=False,
        db_default=Now(),
    )
    updated_at = models.DateTimeField(auto_now=True, db_default=Now())
    created_by = models.ForeignKey(
        "accounts.Profile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_pieces",
        db_index=False,
        db_column="created_by",
    )
    updated_by = models.ForeignKey(
        "accounts.Profile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="updated_pieces",
        db_index=False,
        db_column="updated_by",
    )

    class Meta:
        db_table = "pieces"
        verbose_name = "قطعة"
        verbose_name_plural = "القطع"
        constraints = [
            models.CheckConstraint(
                condition=Q(quantity__gte=0),
                name="pieces_quantity_check",
            ),
            models.CheckConstraint(
                condition=Q(item_name__regex=r"[^ ]"),
                name="pieces_item_name_check",
            ),
            models.UniqueConstraint(
                fields=["legacy_key"],
                name="pieces_legacy_key_key",
            ),
        ]
        indexes = [
            models.Index(fields=["company"], name="pieces_company_idx"),
            models.Index(fields=["gtin"], name="pieces_gtin_idx"),
            models.Index(fields=["expiry_date"], name="pieces_expiry_idx"),
            GinIndex(
                fields=["item_name"],
                name="pieces_item_trgm_idx",
                opclasses=["gin_trgm_ops"],
            ),
            GinIndex(
                fields=["batch_code"],
                name="pieces_batch_trgm_idx",
                opclasses=["gin_trgm_ops"],
            ),
            GinIndex(
                fields=["search_text"],
                name="pieces_search_trgm_idx",
                opclasses=["gin_trgm_ops"],
            ),
        ]

    def __str__(self):
        return self.item_name


class ActivityLog(models.Model):
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
        db_default=GEN_RANDOM_UUID,
    )
    action_type = models.TextField()
    item_name = models.TextField(null=True, blank=True)
    company = models.ForeignKey(
        Company,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="activity_logs",
        db_index=False,
        db_column="company_id",
    )
    batch_code = models.TextField(null=True, blank=True)
    quantity = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        null=True,
        blank=True,
    )
    remaining_quantity = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        null=True,
        blank=True,
    )
    source_location = models.TextField(null=True, blank=True)
    destination_location = models.TextField(null=True, blank=True)
    user = models.ForeignKey(
        "accounts.Profile",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="activity_logs",
        db_index=False,
        db_column="user_id",
    )
    metadata = models.JSONField(default=dict, db_default={})
    legacy_key = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField(
        default=timezone.now,
        editable=False,
        db_default=Now(),
    )

    class Meta:
        db_table = "activity_logs"
        verbose_name = "سجل حركة"
        verbose_name_plural = "سجلات الحركات"
        constraints = [
            models.UniqueConstraint(
                fields=["legacy_key"],
                name="activity_logs_legacy_key_key",
            ),
        ]
        indexes = [
            models.Index(fields=["-created_at"], name="activity_logs_created_idx"),
            models.Index(fields=["user"], name="activity_logs_user_idx"),
            models.Index(fields=["company"], name="activity_logs_company_idx"),
            models.Index(fields=["action_type"], name="activity_logs_action_idx"),
            GinIndex(
                fields=["item_name"],
                name="activity_logs_item_trgm_idx",
                opclasses=["gin_trgm_ops"],
            ),
        ]

    def __str__(self):
        return f"{self.action_type} — {self.item_name or ''}"
