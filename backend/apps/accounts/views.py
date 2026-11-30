from django.db import transaction
from rest_framework import status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from common.permissions import IsAdmin

from .models import User
from .serializers import (
    AdminUserCreateSerializer,
    AdminUserSerializer,
    AdminUserUpdateSerializer,
    LoginSerializer,
    LogoutSerializer,
    PasswordChangeSerializer,
    PasswordResetConfirmSerializer,
    PasswordResetRequestSerializer,
    RefreshSerializer,
    UserSerializer,
)
from .tokens import revoke_user_tokens


class LoginView(TokenObtainPairView):
    serializer_class = LoginSerializer
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"


class RefreshView(TokenRefreshView):
    serializer_class = RefreshSerializer
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "refresh"


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "logout"

    def post(self, request):
        serializer = LogoutSerializer(
            data=request.data,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)
        return Response(
            {"detail": "تم تسجيل الخروج بنجاح."},
            status=status.HTTP_200_OK,
        )


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(UserSerializer(request.user).data)


class PasswordChangeView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password_change"

    def post(self, request):
        serializer = PasswordChangeSerializer(
            data=request.data,
            context={"request": request},
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        revoke_user_tokens(request.user)
        return Response(
            {"detail": "تم تغيير كلمة المرور بنجاح."},
            status=status.HTTP_200_OK,
        )


class PasswordResetRequestView(APIView):
    permission_classes = []
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password_reset"

    def post(self, request):
        serializer = PasswordResetRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(
            {
                "detail": (
                    "إذا كان البريد الإلكتروني مسجلاً فسيصلك رابط إعادة تعيين "
                    "كلمة المرور."
                )
            },
            status=status.HTTP_200_OK,
        )


class PasswordResetConfirmView(APIView):
    permission_classes = []
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "password_reset_confirm"

    def post(self, request):
        serializer = PasswordResetConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        revoke_user_tokens(user)
        return Response(
            {"detail": "تم تعيين كلمة المرور بنجاح."},
            status=status.HTTP_200_OK,
        )


class LogoutAllView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "logout_all"

    def post(self, request):
        revoked = revoke_user_tokens(request.user)
        return Response(
            {
                "detail": "تم إنهاء جميع الجلسات بنجاح.",
                "revoked": revoked,
            },
            status=status.HTTP_200_OK,
        )


class AdminUserListCreateView(APIView):
    permission_classes = [IsAuthenticated, IsAdmin]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "admin_users"

    def get(self, request):
        users = User.objects.select_related("profile").order_by("email")
        return Response(AdminUserSerializer(users, many=True).data)

    def post(self, request):
        serializer = AdminUserCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        return Response(
            AdminUserSerializer(user).data,
            status=status.HTTP_201_CREATED,
        )


class AdminUserDetailView(APIView):
    permission_classes = [IsAuthenticated, IsAdmin]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "admin_users"

    def get_object(self, pk):
        try:
            return User.objects.select_related("profile").get(pk=pk)
        except User.DoesNotExist as exc:
            raise NotFound("المستخدم غير موجود.") from exc

    def patch(self, request, pk):
        target = self.get_object(pk)
        serializer = AdminUserUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        if target.pk == request.user.pk:
            if "role" in data and data["role"] != request.user.role:
                raise ValidationError(
                    {"role": "لا يمكنك تغيير دور حسابك الحالي."}
                )
            if data.get("is_active") is False:
                raise ValidationError(
                    {"is_active": "لا يمكنك تعطيل حسابك الحالي."}
                )

        with transaction.atomic():
            profile = target.profile
            profile_fields = []
            if "full_name" in data:
                profile.full_name = data["full_name"].strip()
                profile_fields.append("full_name")
            if "role" in data:
                profile.role = data["role"]
                profile_fields.append("role")
            if profile_fields:
                profile.save(update_fields=[*profile_fields, "updated_at"])

            if "is_active" in data:
                target.is_active = data["is_active"]
                target.save(update_fields=["is_active", "updated_at"])

        if data.get("is_active") is False:
            revoke_user_tokens(target)

        return Response(AdminUserSerializer(target).data)

    def delete(self, request, pk):
        target = self.get_object(pk)
        if target.pk == request.user.pk:
            raise ValidationError({"detail": "لا يمكنك حذف حسابك الحالي."})

        revoke_user_tokens(target)
        target.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
