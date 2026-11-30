from decimal import Decimal

from rest_framework import serializers

from .models import ActivityLog, Company, Pallet, PalletStatus, Piece

WAREHOUSE_ROWS = ["A", "B", "C", "D", "E", "F", "G", "H", "J", "K"]


def level_count(row: str) -> int:
    return 4 if row in {"A", "H"} else 5


def as_float(value):
    return float(value) if value is not None else None


class CompanySerializer(serializers.ModelSerializer):
    class Meta:
        model = Company
        fields = ("id", "name", "created_at", "updated_at")
        read_only_fields = fields


class PalletSerializer(serializers.ModelSerializer):
    company_id = serializers.SerializerMethodField()
    company_name = serializers.SerializerMethodField()
    quantity = serializers.SerializerMethodField()
    created_by = serializers.SerializerMethodField()
    updated_by = serializers.SerializerMethodField()
    location_code = serializers.CharField(read_only=True)
    search_text = serializers.CharField(read_only=True)

    class Meta:
        model = Pallet
        fields = (
            "id",
            "row_code",
            "position_number",
            "level_number",
            "location_code",
            "company_id",
            "company_name",
            "item_name",
            "batch_code",
            "gtin",
            "quantity",
            "status",
            "expiry_date",
            "legacy_key",
            "metadata",
            "search_text",
            "created_at",
            "updated_at",
            "created_by",
            "updated_by",
        )

    def get_company_id(self, obj):
        return str(obj.company_id) if obj.company_id else None

    def get_company_name(self, obj):
        return obj.company.name if obj.company_id and obj.company else None

    def get_quantity(self, obj):
        return as_float(obj.quantity)

    def get_created_by(self, obj):
        return str(obj.created_by_id) if obj.created_by_id else None

    def get_updated_by(self, obj):
        return str(obj.updated_by_id) if obj.updated_by_id else None


class PalletIndexSerializer(serializers.ModelSerializer):
    company_id = serializers.SerializerMethodField()

    class Meta:
        model = Pallet
        fields = (
            "id",
            "location_code",
            "company_id",
            "item_name",
            "batch_code",
            "quantity",
            "status",
        )

    def get_company_id(self, obj):
        return str(obj.company_id) if obj.company_id else None


class PieceSerializer(serializers.ModelSerializer):
    company_id = serializers.SerializerMethodField()
    company_name = serializers.SerializerMethodField()
    quantity = serializers.SerializerMethodField()
    created_by = serializers.SerializerMethodField()
    updated_by = serializers.SerializerMethodField()
    search_text = serializers.CharField(read_only=True)

    class Meta:
        model = Piece
        fields = (
            "id",
            "company_id",
            "company_name",
            "item_name",
            "batch_code",
            "gtin",
            "quantity",
            "storage_location",
            "expiry_date",
            "legacy_key",
            "metadata",
            "search_text",
            "created_at",
            "updated_at",
            "created_by",
            "updated_by",
        )

    def get_company_id(self, obj):
        return str(obj.company_id) if obj.company_id else None

    def get_company_name(self, obj):
        return obj.company.name if obj.company_id and obj.company else None

    def get_quantity(self, obj):
        return as_float(obj.quantity)

    def get_created_by(self, obj):
        return str(obj.created_by_id) if obj.created_by_id else None

    def get_updated_by(self, obj):
        return str(obj.updated_by_id) if obj.updated_by_id else None


class ActivityLogSerializer(serializers.ModelSerializer):
    company_id = serializers.SerializerMethodField()
    company_name = serializers.SerializerMethodField()
    user_id = serializers.SerializerMethodField()
    user_name = serializers.SerializerMethodField()
    quantity = serializers.SerializerMethodField()
    remaining_quantity = serializers.SerializerMethodField()

    class Meta:
        model = ActivityLog
        fields = (
            "id",
            "action_type",
            "item_name",
            "company_id",
            "company_name",
            "batch_code",
            "quantity",
            "remaining_quantity",
            "source_location",
            "destination_location",
            "user_id",
            "user_name",
            "metadata",
            "legacy_key",
            "created_at",
        )

    def get_company_id(self, obj):
        return str(obj.company_id) if obj.company_id else None

    def get_company_name(self, obj):
        return obj.company.name if obj.company_id and obj.company else None

    def get_user_id(self, obj):
        return str(obj.user_id) if obj.user_id else None

    def get_user_name(self, obj):
        return obj.user.full_name if obj.user_id and obj.user else None

    def get_quantity(self, obj):
        return as_float(obj.quantity)

    def get_remaining_quantity(self, obj):
        return as_float(obj.remaining_quantity)


class PalletWriteSerializer(serializers.Serializer):
    row_code = serializers.ChoiceField(choices=WAREHOUSE_ROWS)
    position_number = serializers.IntegerField(min_value=1, max_value=54)
    level_number = serializers.IntegerField(min_value=1, max_value=5)
    company_name = serializers.CharField(
        required=False,
        allow_blank=True,
        allow_null=True,
        max_length=160,
    )
    item_name = serializers.CharField(max_length=200)
    batch_code = serializers.CharField(
        required=False,
        allow_blank=True,
        allow_null=True,
        max_length=100,
    )
    gtin = serializers.RegexField(
        r"^\d{8,14}$",
        required=False,
        allow_blank=True,
        allow_null=True,
        max_length=14,
        error_messages={"invalid": "قيمة GTIN غير صحيحة"},
    )
    quantity = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        required=False,
        allow_null=True,
        min_value=Decimal("0"),
    )
    status = serializers.ChoiceField(
        choices=PalletStatus.values,
        default=PalletStatus.NORMAL,
    )
    expiry_date = serializers.DateField(required=False, allow_null=True)

    def validate(self, attrs):
        row = attrs.get("row_code", "A")
        level = attrs.get("level_number", 1)
        max_level = level_count(row)
        if level > max_level:
            raise serializers.ValidationError(
                {"level_number": f"الصف {row} يحتوي على {max_level} أدوار فقط"}
            )
        return attrs


class PalletUpdateSerializer(serializers.Serializer):
    company_name = serializers.CharField(
        required=False,
        allow_blank=True,
        allow_null=True,
        max_length=160,
    )
    item_name = serializers.CharField(required=False, max_length=200)
    batch_code = serializers.CharField(
        required=False,
        allow_blank=True,
        allow_null=True,
        max_length=100,
    )
    gtin = serializers.RegexField(
        r"^\d{8,14}$",
        required=False,
        allow_blank=True,
        allow_null=True,
        max_length=14,
        error_messages={"invalid": "قيمة GTIN غير صحيحة"},
    )
    quantity = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        required=False,
        allow_null=True,
        min_value=Decimal("0"),
    )
    status = serializers.ChoiceField(
        choices=PalletStatus.values,
        required=False,
    )
    expiry_date = serializers.DateField(required=False, allow_null=True)

    def validate(self, attrs):
        if not attrs:
            raise serializers.ValidationError(
                {"detail": "لا توجد بيانات للتحديث."}
            )
        return attrs


class PieceWriteSerializer(serializers.Serializer):
    company_name = serializers.CharField(
        required=False,
        allow_blank=True,
        allow_null=True,
        max_length=160,
    )
    item_name = serializers.CharField(max_length=200)
    batch_code = serializers.CharField(
        required=False,
        allow_blank=True,
        allow_null=True,
        max_length=100,
    )
    gtin = serializers.RegexField(
        r"^\d{8,14}$",
        required=False,
        allow_blank=True,
        allow_null=True,
        max_length=14,
        error_messages={"invalid": "قيمة GTIN غير صحيحة"},
    )
    quantity = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        required=False,
        allow_null=True,
        min_value=Decimal("0"),
    )
    storage_location = serializers.CharField(
        required=False,
        allow_blank=True,
        allow_null=True,
        max_length=160,
    )
    expiry_date = serializers.DateField(required=False, allow_null=True)


class PieceUpdateSerializer(serializers.Serializer):
    company_name = serializers.CharField(
        required=False,
        allow_blank=True,
        allow_null=True,
        max_length=160,
    )
    item_name = serializers.CharField(required=False, max_length=200)
    batch_code = serializers.CharField(
        required=False,
        allow_blank=True,
        allow_null=True,
        max_length=100,
    )
    gtin = serializers.RegexField(
        r"^\d{8,14}$",
        required=False,
        allow_blank=True,
        allow_null=True,
        max_length=14,
        error_messages={"invalid": "قيمة GTIN غير صحيحة"},
    )
    quantity = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        required=False,
        allow_null=True,
        min_value=Decimal("0"),
    )
    storage_location = serializers.CharField(
        required=False,
        allow_blank=True,
        allow_null=True,
        max_length=160,
    )
    expiry_date = serializers.DateField(required=False, allow_null=True)

    def validate(self, attrs):
        if not attrs:
            raise serializers.ValidationError(
                {"detail": "لا توجد بيانات للتحديث."}
            )
        return attrs


class WithdrawSerializer(serializers.Serializer):
    location = serializers.CharField()
    quantity = serializers.DecimalField(
        max_digits=14,
        decimal_places=2,
        min_value=Decimal("0.01"),
    )


class MoveSerializer(serializers.Serializer):
    source = serializers.CharField()
    row_code = serializers.ChoiceField(choices=WAREHOUSE_ROWS)
    position_number = serializers.IntegerField(min_value=1, max_value=54)
    level_number = serializers.IntegerField(min_value=1, max_value=5)

    def validate(self, attrs):
        max_level = level_count(attrs["row_code"])
        if attrs["level_number"] > max_level:
            raise serializers.ValidationError(
                {
                    "level_number": (
                        f"الصف {attrs['row_code']} يحتوي على "
                        f"{max_level} أدوار فقط"
                    )
                }
            )
        return attrs


class CompanyWriteSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=160, allow_blank=False)
