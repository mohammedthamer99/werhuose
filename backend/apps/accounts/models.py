import uuid

from django.conf import settings
from django.contrib.auth.models import AbstractBaseUser, BaseUserManager, PermissionsMixin
from django.db import models
from django.db.models import Func, Q
from django.db.models.functions import Now
from django.utils import timezone


class UserRole(models.TextChoices):
    ADMIN = "admin", "مدير"
    EMPLOYEE = "employee", "موظف"


class UserManager(BaseUserManager):
    use_in_migrations = True

    def _create_user(self, email, password, **extra_fields):
        if not email:
            raise ValueError("البريد الإلكتروني مطلوب")
        email = self.normalize_email(email)
        user = self.model(email=email, **extra_fields)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_user(self, email, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", False)
        extra_fields.setdefault("is_superuser", False)
        return self._create_user(email, password, **extra_fields)

    def create_superuser(self, email, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        if extra_fields.get("is_staff") is not True:
            raise ValueError("Superuser must have is_staff=True.")
        if extra_fields.get("is_superuser") is not True:
            raise ValueError("Superuser must have is_superuser=True.")
        return self._create_user(email, password, **extra_fields)


class User(AbstractBaseUser, PermissionsMixin):
    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
        db_default=Func(function="gen_random_uuid", output_field=models.UUIDField()),
    )
    email = models.EmailField(unique=True)
    is_active = models.BooleanField(default=True, db_default=True)
    is_staff = models.BooleanField(default=False, db_default=False)
    created_at = models.DateTimeField(
        default=timezone.now,
        editable=False,
        db_default=Now(),
    )
    updated_at = models.DateTimeField(auto_now=True, db_default=Now())

    objects = UserManager()

    USERNAME_FIELD = "email"
    EMAIL_FIELD = "email"
    REQUIRED_FIELDS = []

    class Meta:
        verbose_name = "مستخدم"
        verbose_name_plural = "المستخدمون"

    def __str__(self):
        return self.email

    def check_password(self, raw_password):
        if not isinstance(raw_password, str):
            return False
        if self.password and self.password.startswith(("$2a$", "$2b$", "$2y$")):
            try:
                import bcrypt
            except ImportError:
                return False

            try:
                return bcrypt.checkpw(
                    raw_password.encode("utf-8"),
                    self.password.encode("ascii"),
                )
            except (ValueError, UnicodeError):
                return False
        return super().check_password(raw_password)

    @property
    def role(self):
        if self.is_superuser:
            return UserRole.ADMIN
        profile = getattr(self, "profile", None)
        return profile.role if profile is not None else UserRole.EMPLOYEE


class Profile(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        primary_key=True,
        related_name="profile",
        db_column="id",
    )
    full_name = models.TextField(default="", blank=True, db_default="")
    role = models.CharField(
        max_length=10,
        choices=UserRole.choices,
        default=UserRole.EMPLOYEE,
        db_default="employee",
    )
    created_at = models.DateTimeField(
        default=timezone.now,
        editable=False,
        db_default=Now(),
    )
    updated_at = models.DateTimeField(auto_now=True, db_default=Now())

    class Meta:
        db_table = "profiles"
        verbose_name = "ملف مستخدم"
        verbose_name_plural = "ملفات المستخدمين"
        constraints = [
            models.CheckConstraint(
                condition=Q(role__in=UserRole.values),
                name="profiles_role_check",
            ),
        ]

    def __str__(self):
        return self.full_name or self.user.email
