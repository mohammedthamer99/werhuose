import math
import re
from datetime import timedelta
from decimal import Decimal

import cv2
import numpy as np
from django.conf import settings
from django.db.models import Count, F, Q, Sum
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.renderers import JSONRenderer
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import Profile
from common.normalization import ar_normalize
from common.permissions import IsAdmin

from . import services
from .backup import import_backup
from .excel_export import build_inventory_workbook
from .models import ActivityLog, Company, Pallet, Piece
from .scanner.pipeline import analyze_image
from .serializers import (
    ActivityLogSerializer,
    CompanySerializer,
    CompanyWriteSerializer,
    MoveSerializer,
    PalletIndexSerializer,
    PalletSerializer,
    PalletUpdateSerializer,
    PalletWriteSerializer,
    PieceSerializer,
    PieceUpdateSerializer,
    PieceWriteSerializer,
    WithdrawSerializer,
)

TOTAL_LOCATIONS = 2592
SEARCH_CLEANUP = re.compile(r"[%,()\"'\\]")


def is_admin(user) -> bool:
    if getattr(user, "is_superuser", False):
        return True
    return getattr(user, "role", None) == "admin"


def ensure_admin(user):
    if not is_admin(user):
        raise PermissionDenied("هذا الإجراء متاح للمدير فقط.")


def clean_term(value: str | None) -> str:
    return SEARCH_CLEANUP.sub(" ", value or "").strip()[:60]


def page_params(request, default_size=20):
    try:
        page = int(request.query_params.get("page", 1))
    except (TypeError, ValueError):
        page = 1
    try:
        page_size = int(request.query_params.get("page_size", default_size))
    except (TypeError, ValueError):
        page_size = default_size
    page = max(1, page)
    page_size = min(200, max(1, page_size))
    return page, page_size


def paginated_response(request, queryset, serializer_class, default_size=20):
    page, page_size = page_params(request, default_size)
    total = queryset.count()
    page_count = max(1, math.ceil(total / page_size)) if total else 1
    page = min(page, page_count)
    start = (page - 1) * page_size
    rows = queryset[start : start + page_size]
    return Response(
        {
            "rows": serializer_class(rows, many=True).data,
            "total": total,
            "page": page,
            "pageSize": page_size,
            "pageCount": page_count,
        }
    )


class PalletFilterMixin:
    def filtered_queryset(self, request):
        queryset = Pallet.objects.select_related("company")
        params = request.query_params

        raw_term = (params.get("q") or "").strip()
        if raw_term:
            safe = clean_term(raw_term)
            normalized = ar_normalize(safe)
            conditions = (
                Q(search_text__contains=normalized)
                | Q(location_code__icontains=safe.upper())
                | Q(company__name__icontains=safe)
            )
            queryset = queryset.filter(conditions)

        status_value = params.get("status")
        if status_value and status_value != "all":
            queryset = queryset.filter(status=status_value)

        company_value = params.get("company") or params.get("companyId")
        if company_value and company_value != "all":
            queryset = queryset.filter(company_id=company_value)

        today = timezone.localdate()
        expiry = params.get("expiry") or "all"
        if expiry == "expired":
            queryset = queryset.filter(expiry_date__lt=today)
        elif expiry == "soon30":
            queryset = queryset.filter(
                expiry_date__gte=today,
                expiry_date__lte=today + timedelta(days=30),
            )
        elif expiry == "soon7":
            queryset = queryset.filter(
                expiry_date__gte=today,
                expiry_date__lte=today + timedelta(days=7),
            )
        elif expiry == "none":
            queryset = queryset.filter(expiry_date__isnull=True)

        sort = params.get("sort") or "location_asc"
        if sort == "location_desc":
            queryset = queryset.order_by(
                "-row_code", "-position_number", "-level_number"
            )
        elif sort == "expiry_asc":
            queryset = queryset.order_by(
                F("expiry_date").asc(nulls_last=True), "location_code"
            )
        elif sort == "expiry_desc":
            queryset = queryset.order_by(
                F("expiry_date").desc(nulls_last=True), "location_code"
            )
        elif sort == "updated_desc":
            queryset = queryset.order_by("-updated_at")
        elif sort == "item_asc":
            queryset = queryset.order_by("item_name", "location_code")
        else:
            queryset = queryset.order_by(
                "row_code", "position_number", "level_number"
            )

        return queryset


class CompanyListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        companies = Company.objects.order_by("name")
        return Response(CompanySerializer(companies, many=True).data)

    def post(self, request):
        serializer = CompanyWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        company = services.create_company(
            name=serializer.validated_data["name"],
            user=request.user,
        )
        return Response(
            CompanySerializer(company).data,
            status=status.HTTP_201_CREATED,
        )


class CompanyWithUsageView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        companies = list(Company.objects.order_by("name"))
        pallets = {
            str(row["company_id"]): (row["count"], row["quantity"] or Decimal(0))
            for row in Pallet.objects.values("company_id").annotate(
                count=Count("id"), quantity=Sum("quantity")
            )
        }
        pieces = {
            str(row["company_id"]): (row["count"], row["quantity"] or Decimal(0))
            for row in Piece.objects.values("company_id").annotate(
                count=Count("id"), quantity=Sum("quantity")
            )
        }

        rows = []
        for company in companies:
            key = str(company.pk)
            pallet_count, pallet_quantity = pallets.get(key, (0, Decimal(0)))
            piece_count, piece_quantity = pieces.get(key, (0, Decimal(0)))
            rows.append(
                {
                    "id": str(company.pk),
                    "name": company.name,
                    "created_at": company.created_at,
                    "updated_at": company.updated_at,
                    "pallets_count": pallet_count,
                    "pieces_count": piece_count,
                    "materials_count": pallet_count + piece_count,
                    "total_quantity": float(pallet_quantity + piece_quantity),
                }
            )

        return Response(rows)


class CompanyResolveView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = CompanyWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        company = services.resolve_company(
            serializer.validated_data["name"],
            user=request.user,
        )
        return Response({"id": str(company.pk) if company else None})


class CompanyDetailView(APIView):
    permission_classes = [IsAuthenticated, IsAdmin]

    def get_object(self, pk):
        try:
            return Company.objects.get(pk=pk)
        except (Company.DoesNotExist, ValueError):
            raise NotFound("الشركة غير موجودة.") from None

    def patch(self, request, pk):
        company = self.get_object(pk)
        serializer = CompanyWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        company = services.update_company(
            company=company,
            name=serializer.validated_data["name"],
            user=request.user,
        )
        return Response(CompanySerializer(company).data)

    def delete(self, request, pk):
        company = self.get_object(pk)
        services.delete_company(company=company, user=request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PalletListCreateView(APIView, PalletFilterMixin):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        queryset = self.filtered_queryset(request)
        return paginated_response(request, queryset, PalletSerializer)

    def post(self, request):
        serializer = PalletWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        pallet, warning = services.save_pallet(
            serializer.validated_data,
            user=request.user,
        )
        return Response(
            {"id": str(pallet.pk), "warning": warning},
            status=status.HTTP_201_CREATED,
        )


class PalletAllView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        queryset = Pallet.objects.select_related("company").order_by(
            "row_code", "position_number", "level_number"
        )
        return Response(PalletSerializer(queryset, many=True).data)


class PalletDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get_object(self, pk):
        try:
            return Pallet.objects.select_related("company").get(pk=pk)
        except (Pallet.DoesNotExist, ValueError):
            raise NotFound("الباليت غير موجود.") from None

    def patch(self, request, pk):
        pallet = self.get_object(pk)
        serializer = PalletUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        pallet, warning = services.save_pallet(
            serializer.validated_data,
            user=request.user,
            pallet=pallet,
        )
        return Response({"id": str(pallet.pk), "warning": warning})

    def delete(self, request, pk):
        pallet = self.get_object(pk)
        services.clear_pallet(pallet=pallet, user=request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PalletByLocationView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, code):
        pallet = (
            Pallet.objects.select_related("company")
            .filter(location_code=code)
            .first()
        )
        if pallet is None:
            return Response(status=status.HTTP_204_NO_CONTENT)
        return Response(PalletSerializer(pallet).data)


class PalletExpiringView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        try:
            limit = int(request.query_params.get("limit", 8))
        except (TypeError, ValueError):
            limit = 8
        limit = min(200, max(1, limit))
        today = timezone.localdate()
        queryset = (
            Pallet.objects.select_related("company")
            .filter(
                expiry_date__isnull=False,
                expiry_date__lte=today + timedelta(days=30),
            )
            .order_by("expiry_date")[:limit]
        )
        return Response(PalletSerializer(queryset, many=True).data)


class PalletIndexView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        queryset = Pallet.objects.order_by("location_code")
        return Response(PalletIndexSerializer(queryset, many=True).data)


class PalletMatchesView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        item = (request.query_params.get("item") or "").strip()
        batch = (request.query_params.get("batch") or "").strip()
        company_name = (request.query_params.get("company") or "").strip()
        if not item and not batch:
            return Response([])

        queryset = Pallet.objects.select_related("company")
        if batch:
            queryset = queryset.filter(batch_code__iexact=batch)
        else:
            queryset = queryset.filter(item_name__iexact=item)
        if company_name:
            company = Company.objects.filter(name__iexact=company_name).first()
            if company is not None:
                queryset = queryset.filter(company=company)

        return Response(PalletIndexSerializer(queryset[:20], many=True).data)


class WithdrawView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = WithdrawSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        result = services.withdraw_quantity(
            location=serializer.validated_data["location"],
            quantity=serializer.validated_data["quantity"],
            user=request.user,
        )
        return Response(result)


class MoveView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = MoveSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        result = services.move_pallet(
            source=data["source"],
            row_code=data["row_code"],
            position_number=data["position_number"],
            level_number=data["level_number"],
            user=request.user,
        )
        return Response(result)


class PieceListCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        queryset = Piece.objects.select_related("company")
        params = request.query_params

        raw_term = (params.get("q") or "").strip()
        if raw_term:
            safe = clean_term(raw_term)
            normalized = ar_normalize(safe)
            queryset = queryset.filter(
                Q(search_text__contains=normalized)
                | Q(storage_location__icontains=safe)
            )

        company_value = params.get("company") or params.get("companyId")
        if company_value and company_value != "all":
            queryset = queryset.filter(company_id=company_value)

        queryset = queryset.order_by("-updated_at")
        return paginated_response(request, queryset, PieceSerializer)

    def post(self, request):
        serializer = PieceWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        piece = services.save_piece(
            serializer.validated_data,
            user=request.user,
        )
        warning = services.pallet_warning_for_piece(
            piece.item_name,
            piece.batch_code,
            piece.company.name if piece.company else None,
        )
        return Response(
            {"id": str(piece.pk), "warning": warning},
            status=status.HTTP_201_CREATED,
        )


class PieceAllView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        queryset = Piece.objects.select_related("company").order_by("item_name")
        return Response(PieceSerializer(queryset, many=True).data)


class PieceDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get_object(self, pk):
        try:
            return Piece.objects.select_related("company").get(pk=pk)
        except (Piece.DoesNotExist, ValueError):
            raise NotFound("القطعة غير موجودة.") from None

    def patch(self, request, pk):
        piece = self.get_object(pk)
        serializer = PieceUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        piece = services.save_piece(
            serializer.validated_data,
            user=request.user,
            piece=piece,
        )
        warning = services.pallet_warning_for_piece(
            piece.item_name,
            piece.batch_code,
            piece.company.name if piece.company else None,
        )
        return Response({"id": str(piece.pk), "warning": warning})

    def delete(self, request, pk):
        ensure_admin(request.user)
        piece = self.get_object(pk)
        services.delete_piece(piece=piece, user=request.user)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PieceExpiringView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        try:
            limit = int(request.query_params.get("limit", 5))
        except (TypeError, ValueError):
            limit = 5
        limit = min(200, max(1, limit))
        today = timezone.localdate()
        queryset = (
            Piece.objects.select_related("company")
            .filter(
                expiry_date__isnull=False,
                expiry_date__lte=today + timedelta(days=30),
            )
            .order_by("expiry_date")[:limit]
        )
        return Response(PieceSerializer(queryset, many=True).data)


class ActivityFilterMixin:
    def filtered_queryset(self, request):
        queryset = ActivityLog.objects.select_related("company", "user")
        params = request.query_params

        raw_term = (params.get("q") or "").strip()
        if raw_term:
            safe = clean_term(raw_term)
            normalized = ar_normalize(safe)
            conditions = (
                Q(item_name__icontains=safe)
                | Q(batch_code__icontains=safe)
                | Q(source_location__icontains=safe)
                | Q(destination_location__icontains=safe)
                | Q(company__name__icontains=safe)
            )
            if normalized != safe:
                conditions |= Q(item_name__icontains=normalized)
            queryset = queryset.filter(conditions)

        action = params.get("action")
        if action and action != "all":
            queryset = queryset.filter(action_type=action)

        user_value = params.get("user") or params.get("userId")
        if user_value and user_value != "all":
            queryset = queryset.filter(user_id=user_value)

        company_value = params.get("company") or params.get("companyId")
        if company_value and company_value != "all":
            queryset = queryset.filter(company_id=company_value)

        date_from = (params.get("date_from") or params.get("dateFrom") or "").strip()
        if date_from:
            queryset = queryset.filter(created_at__date__gte=date_from)
        date_to = (params.get("date_to") or params.get("dateTo") or "").strip()
        if date_to:
            queryset = queryset.filter(created_at__date__lte=date_to)

        return queryset.order_by("-created_at")


class ActivityListView(APIView, ActivityFilterMixin):
    permission_classes = [IsAuthenticated, IsAdmin]

    def get(self, request):
        queryset = self.filtered_queryset(request)
        return paginated_response(request, queryset, ActivityLogSerializer)


class ActivityRecentView(APIView):
    permission_classes = [IsAuthenticated, IsAdmin]

    def get(self, request):
        try:
            limit = int(request.query_params.get("limit", 6))
        except (TypeError, ValueError):
            limit = 6
        limit = min(200, max(1, limit))
        queryset = ActivityLog.objects.select_related("company", "user").order_by(
            "-created_at"
        )[:limit]
        return Response(ActivityLogSerializer(queryset, many=True).data)


class ActivityAllView(APIView, ActivityFilterMixin):
    permission_classes = [IsAuthenticated, IsAdmin]

    def get(self, request):
        queryset = self.filtered_queryset(request)[:10000]
        return Response(ActivityLogSerializer(queryset, many=True).data)


class DashboardStatsView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        today = timezone.localdate()
        soon = today + timedelta(days=30)

        pallet_stats = Pallet.objects.aggregate(
            count=Count("id"),
            quantity=Sum("quantity"),
            hold=Count("id", filter=Q(status="hold")),
            ret=Count("id", filter=Q(status="ret")),
            expired=Count("id", filter=Q(expiry_date__lt=today)),
            expiring=Count(
                "id",
                filter=Q(expiry_date__gte=today, expiry_date__lte=soon),
            ),
        )
        piece_stats = Piece.objects.aggregate(
            count=Count("id"),
            quantity=Sum("quantity"),
            expired=Count("id", filter=Q(expiry_date__lt=today)),
            expiring=Count(
                "id",
                filter=Q(expiry_date__gte=today, expiry_date__lte=soon),
            ),
        )

        pallets_count = pallet_stats["count"] or 0
        pieces_count = piece_stats["count"] or 0
        pallets_quantity = pallet_stats["quantity"] or Decimal(0)
        pieces_quantity = piece_stats["quantity"] or Decimal(0)

        return Response(
            {
                "occupied": pallets_count,
                "empty": TOTAL_LOCATIONS - pallets_count,
                "pallets_count": pallets_count,
                "materials_count": pallets_count + pieces_count,
                "pieces_count": pieces_count,
                "pallets_quantity": float(pallets_quantity),
                "pieces_quantity": float(pieces_quantity),
                "total_quantity": float(pallets_quantity + pieces_quantity),
                "hold_count": pallet_stats["hold"] or 0,
                "ret_count": pallet_stats["ret"] or 0,
                "expiring_count": (pallet_stats["expiring"] or 0)
                + (piece_stats["expiring"] or 0),
                "expired_count": (pallet_stats["expired"] or 0)
                + (piece_stats["expired"] or 0),
            }
        )


class BackupExportView(APIView):
    permission_classes = [IsAuthenticated, IsAdmin]

    def get(self, request):
        companies = [
            {
                "id": str(company.pk),
                "name": company.name,
                "created_at": company.created_at,
                "updated_at": company.updated_at,
            }
            for company in Company.objects.order_by("name")
        ]
        pallets = PalletSerializer(
            Pallet.objects.order_by(
                "row_code", "position_number", "level_number"
            ),
            many=True,
        ).data
        pieces = PieceSerializer(
            Piece.objects.order_by("item_name"),
            many=True,
        ).data
        activity = ActivityLogSerializer(
            ActivityLog.objects.order_by("-created_at")[:50000],
            many=True,
        ).data
        profiles = [
            {
                "id": str(profile.pk),
                "full_name": profile.full_name,
                "role": profile.role,
                "created_at": profile.created_at,
            }
            for profile in Profile.objects.select_related("user").order_by(
                "user_id"
            )
        ]

        return Response(
            {
                "version": 2,
                "source": "mustawadi",
                "exported_at": timezone.now(),
                "companies": companies,
                "pallets": pallets,
                "pieces": pieces,
                "activity_logs": activity,
                "profiles": profiles,
            }
        )


class BackupImportView(APIView):
    permission_classes = [IsAuthenticated, IsAdmin]

    def post(self, request):
        if not isinstance(request.data, dict):
            raise ValidationError({"detail": "بيانات النسخة غير صحيحة."})
        report = import_backup(request.data)
        return Response(report)


class ScannerAnalyzeView(APIView):
    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        upload = request.FILES.get("image")
        if upload is None:
            raise ValidationError({"detail": "أرسل صورة الدواء في الحقل image."})

        max_bytes = getattr(
            settings, "SCANNER_MAX_IMAGE_BYTES", 8 * 1024 * 1024
        )
        if upload.size > max_bytes:
            raise ValidationError(
                {"detail": "حجم الصورة أكبر من الحد المسموح."}
            )

        content_type = (upload.content_type or "").lower()
        if content_type and not content_type.startswith("image/"):
            raise ValidationError({"detail": "الملف المرسل ليس صورة."})

        buffer = np.frombuffer(upload.read(), dtype=np.uint8)
        image = cv2.imdecode(buffer, cv2.IMREAD_COLOR)
        if image is None:
            raise ValidationError({"detail": "تعذر قراءة الصورة."})

        hint = request.data.get("hint")
        if hint not in {"name", "batch", "expiry"}:
            hint = None

        return Response(analyze_image(image, hint=hint))


class InventoryExcelView(APIView):
    permission_classes = [IsAuthenticated, IsAdmin]

    def perform_content_negotiation(self, request, force=False):
        return JSONRenderer(), "application/json"

    def get(self, request):
        content = build_inventory_workbook()
        filename = f"inventory-{timezone.localdate():%Y-%m-%d}.xlsx"
        response = HttpResponse(
            content,
            content_type=(
                "application/vnd.openxmlformats-officedocument."
                "spreadsheetml.sheet"
            ),
        )
        response["Content-Disposition"] = (
            f'attachment; filename="{filename}"'
        )
        return response
