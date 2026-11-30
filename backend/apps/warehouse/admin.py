from django.contrib import admin

from .models import ActivityLog, Company, Pallet, Piece


@admin.register(Company)
class CompanyAdmin(admin.ModelAdmin):
    list_display = ("name", "pallets_count", "pieces_count", "created_at", "updated_at")
    search_fields = ("name",)
    readonly_fields = ("created_at", "updated_at")
    ordering = ("name",)

    @admin.display(description="الباليتات")
    def pallets_count(self, obj):
        return obj.pallets.count()

    @admin.display(description="القطع")
    def pieces_count(self, obj):
        return obj.pieces.count()


@admin.register(Pallet)
class PalletAdmin(admin.ModelAdmin):
    list_display = (
        "location_code",
        "item_name",
        "company",
        "batch_code",
        "quantity",
        "status",
        "expiry_date",
        "updated_at",
    )
    list_filter = ("status", "company", "row_code", "level_number")
    search_fields = (
        "location_code",
        "item_name",
        "batch_code",
        "company__name",
        "legacy_key",
    )
    autocomplete_fields = ("company", "created_by", "updated_by")
    list_select_related = ("company", "created_by", "updated_by")
    readonly_fields = (
        "location_code",
        "search_text",
        "created_at",
        "updated_at",
    )
    date_hierarchy = "created_at"
    ordering = ("row_code", "position_number", "level_number")

    fieldsets = (
        (
            "الموقع",
            {
                "fields": (
                    "row_code",
                    "position_number",
                    "level_number",
                    "location_code",
                )
            },
        ),
        (
            "البيانات",
            {
                "fields": (
                    "company",
                    "item_name",
                    "batch_code",
                    "quantity",
                    "status",
                    "expiry_date",
                    "metadata",
                    "legacy_key",
                    "search_text",
                )
            },
        ),
        (
            "التتبع",
            {
                "fields": (
                    "created_by",
                    "updated_by",
                    "created_at",
                    "updated_at",
                )
            },
        ),
    )


@admin.register(Piece)
class PieceAdmin(admin.ModelAdmin):
    list_display = (
        "item_name",
        "company",
        "batch_code",
        "quantity",
        "storage_location",
        "expiry_date",
        "updated_at",
    )
    list_filter = ("company", "expiry_date")
    search_fields = (
        "item_name",
        "batch_code",
        "storage_location",
        "company__name",
        "legacy_key",
    )
    autocomplete_fields = ("company", "created_by", "updated_by")
    list_select_related = ("company", "created_by", "updated_by")
    readonly_fields = ("search_text", "created_at", "updated_at")
    date_hierarchy = "created_at"
    ordering = ("item_name",)


@admin.register(ActivityLog)
class ActivityLogAdmin(admin.ModelAdmin):
    list_display = (
        "created_at",
        "action_type",
        "item_name",
        "company",
        "quantity",
        "remaining_quantity",
        "user",
    )
    list_filter = ("action_type", "company")
    search_fields = (
        "action_type",
        "item_name",
        "batch_code",
        "source_location",
        "destination_location",
        "company__name",
        "user__full_name",
        "user__user__email",
        "legacy_key",
    )
    list_select_related = ("company", "user", "user__user")
    readonly_fields = (
        "action_type",
        "item_name",
        "company",
        "batch_code",
        "quantity",
        "remaining_quantity",
        "source_location",
        "destination_location",
        "user",
        "metadata",
        "legacy_key",
        "created_at",
    )
    date_hierarchy = "created_at"
    ordering = ("-created_at",)

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
