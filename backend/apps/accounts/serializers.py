from urllib.parse import urlencode

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.mail import send_mail
from django.db import transaction
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from rest_framework import serializers
from rest_framework.exceptions import AuthenticationFailed, ValidationError
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.serializers import (
    TokenObtainPairSerializer,
    TokenRefreshSerializer,
)
from rest_framework_simplejwt.tokens import RefreshToken

from .models import UserRole

User = get_user_model()


class UserSerializer(serializers.ModelSerializer):
    full_name = serializers.SerializerMethodField()
    role = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            "id",
            "email",
            "full_name",
            "role",
            "is_active",
            "is_staff",
            "is_superuser",
            "last_login",
        )
        read_only_fields = fields

    def get_full_name(self, user):
        profile = getattr(user, "profile", None)
        return profile.full_name if profile is not None else ""

    def get_role(self, user):
        return user.role


class LoginSerializer(TokenObtainPairSerializer):
    default_error_messages = {
        "no_active_account": "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
    }

    def validate(self, attrs):
        try:
            data = super().validate(attrs)
        except AuthenticationFailed as exc:
            raise AuthenticationFailed(
                "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
                code="invalid_credentials",
            ) from exc

        data["user"] = UserSerializer(self.user).data
        return data


class RefreshSerializer(TokenRefreshSerializer):
    def validate(self, attrs):
        try:
            return super().validate(attrs)
        except User.DoesNotExist as exc:
            raise AuthenticationFailed(
                "هذا الحساب غير موجود. تواصل مع المدير.",
                code="inactive_account",
            ) from exc
        except TokenError as exc:
            raise InvalidToken("انتهت الجلسة، أعد تسجيل الدخول.") from exc
        except AuthenticationFailed as exc:
            raise AuthenticationFailed(
                "هذا الحساب غير مفعّل. تواصل مع المدير.",
                code="inactive_account",
            ) from exc


class LogoutSerializer(serializers.Serializer):
    refresh = serializers.CharField()

    def validate(self, attrs):
        try:
            token = RefreshToken(attrs["refresh"])
        except TokenError as exc:
            raise InvalidToken("الجلسة منتهية أو غير صالحة.") from exc

        user_id = token.payload.get("user_id")
        if user_id is not None and str(user_id) != str(self.context["request"].user.pk):
            raise ValidationError(
                {"refresh": "الجلسة لا تنتمي إلى هذا المستخدم."}
            )

        try:
            token.blacklist()
        except AttributeError as exc:
            raise ValidationError(
                {"refresh": "إلغاء الجلسات غير مفعّل على الخادم."}
            ) from exc

        return {}


class PasswordChangeSerializer(serializers.Serializer):
    current_password = serializers.CharField(
        write_only=True,
        trim_whitespace=False,
        error_messages={"required": "كلمة المرور الحالية مطلوبة."},
    )
    new_password = serializers.CharField(
        write_only=True,
        trim_whitespace=False,
        error_messages={"required": "كلمة المرور الجديدة مطلوبة."},
    )

    def validate_current_password(self, value):
        if not self.context["request"].user.check_password(value):
            raise serializers.ValidationError("كلمة المرور الحالية غير صحيحة.")
        return value

    def validate_new_password(self, value):
        try:
            validate_password(value, self.context["request"].user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(list(exc.messages)) from exc
        return value

    def validate(self, attrs):
        if attrs["current_password"] == attrs["new_password"]:
            raise serializers.ValidationError(
                {"new_password": "كلمة المرور الجديدة يجب أن تختلف عن الحالية."}
            )
        return attrs

    def save(self):
        user = self.context["request"].user
        user.set_password(self.validated_data["new_password"])
        user.save(update_fields=["password", "updated_at"])
        return user


class PasswordResetRequestSerializer(serializers.Serializer):
    email = serializers.EmailField(
        error_messages={
            "required": "البريد الإلكتروني مطلوب.",
            "invalid": "أدخل بريداً إلكترونياً صحيحاً.",
        }
    )

    def save(self):
        email = self.validated_data["email"]
        user = User.objects.filter(email__iexact=email, is_active=True).first()
        if user is None:
            return None

        uid = urlsafe_base64_encode(force_bytes(user.pk))
        token = default_token_generator.make_token(user)
        query = urlencode({"uid": uid, "token": token})
        reset_url = f"{settings.FRONTEND_URL.rstrip('/')}/reset-password?{query}"
        send_mail(
            subject="إعادة تعيين كلمة المرور — مستودعي",
            message=(
                "مرحباً،\n\n"
                "وصلنا طلب لإعادة تعيين كلمة المرور لحسابك.\n"
                f"افتح الرابط التالي لإعادة التعيين:\n{reset_url}\n\n"
                "الرابط صالح لمدة محدودة. إذا لم تطلب إعادة التعيين فتجاهل هذه الرسالة."
            ),
            from_email=settings.DEFAULT_FROM_EMAIL,
            recipient_list=[user.email],
            fail_silently=False,
        )
        return user


class PasswordResetConfirmSerializer(serializers.Serializer):
    uid = serializers.CharField()
    token = serializers.CharField()
    new_password = serializers.CharField(
        write_only=True,
        trim_whitespace=False,
        error_messages={"required": "كلمة المرور الجديدة مطلوبة."},
    )

    def validate(self, attrs):
        try:
            user_id = force_str(urlsafe_base64_decode(attrs["uid"]))
            user = User.objects.get(pk=user_id, is_active=True)
        except (TypeError, ValueError, OverflowError, User.DoesNotExist):
            raise serializers.ValidationError(
                {"token": "رابط إعادة التعيين غير صالح أو منتهي."}
            ) from None

        if not default_token_generator.check_token(user, attrs["token"]):
            raise serializers.ValidationError(
                {"token": "رابط إعادة التعيين غير صالح أو منتهي."}
            )

        try:
            validate_password(attrs["new_password"], user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(
                {"new_password": list(exc.messages)}
            ) from exc

        attrs["user"] = user
        return attrs

    def save(self):
        user = self.validated_data["user"]
        user.set_password(self.validated_data["new_password"])
        user.save(update_fields=["password", "updated_at"])
        return user


class AdminUserSerializer(serializers.ModelSerializer):
    full_name = serializers.SerializerMethodField()
    role = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = (
            "id",
            "email",
            "full_name",
            "role",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_full_name(self, user):
        profile = getattr(user, "profile", None)
        return profile.full_name if profile is not None else ""

    def get_role(self, user):
        return user.role


class AdminUserCreateSerializer(serializers.Serializer):
    full_name = serializers.CharField(
        min_length=2,
        max_length=120,
        error_messages={
            "required": "الاسم الكامل مطلوب.",
            "min_length": "الاسم قصير جداً.",
            "max_length": "الاسم طويل جداً.",
        },
    )
    email = serializers.EmailField(
        error_messages={
            "required": "البريد الإلكتروني مطلوب.",
            "invalid": "أدخل بريداً إلكترونياً صحيحاً.",
        }
    )
    password = serializers.CharField(
        write_only=True,
        trim_whitespace=False,
        error_messages={"required": "كلمة المرور مطلوبة."},
    )
    role = serializers.ChoiceField(
        choices=UserRole.choices,
        default=UserRole.EMPLOYEE,
        error_messages={"invalid_choice": "الدور غير صحيح."},
    )

    def validate_email(self, value):
        email = value.strip().lower()
        if User.objects.filter(email__iexact=email).exists():
            raise serializers.ValidationError("البريد الإلكتروني مستخدم مسبقاً.")
        return email

    def validate_password(self, value):
        try:
            validate_password(value)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(list(exc.messages)) from exc
        return value

    def create(self, validated_data):
        with transaction.atomic():
            user = User.objects.create_user(
                email=validated_data["email"],
                password=validated_data["password"],
                is_active=True,
            )
            profile = user.profile
            profile.full_name = validated_data["full_name"].strip()
            profile.role = validated_data["role"]
            profile.save(update_fields=["full_name", "role", "updated_at"])
        return user


class AdminUserUpdateSerializer(serializers.Serializer):
    full_name = serializers.CharField(
        min_length=2,
        max_length=120,
        required=False,
        error_messages={
            "min_length": "الاسم قصير جداً.",
            "max_length": "الاسم طويل جداً.",
        },
    )
    role = serializers.ChoiceField(
        choices=UserRole.choices,
        required=False,
        error_messages={"invalid_choice": "الدور غير صحيح."},
    )
    is_active = serializers.BooleanField(required=False)

    def validate(self, attrs):
        if not attrs:
            raise serializers.ValidationError("لا توجد بيانات للتحديث.")
        return attrs

