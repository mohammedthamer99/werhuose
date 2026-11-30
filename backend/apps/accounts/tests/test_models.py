import uuid

import bcrypt
from django.db import IntegrityError, connection, transaction
from django.test import TestCase

from apps.accounts.models import Profile, User, UserRole


class UserModelTests(TestCase):
    def test_create_user_assigns_uuid_and_creates_profile(self):
        user = User.objects.create_user(
            email="employee@example.com",
            password="secret123",
        )

        self.assertIsInstance(user.id, uuid.UUID)
        self.assertTrue(user.check_password("secret123"))
        self.assertEqual(user.profile.pk, user.pk)
        self.assertEqual(user.profile.full_name, "")
        self.assertEqual(user.profile.role, UserRole.EMPLOYEE)

    def test_create_superuser_creates_admin_profile(self):
        user = User.objects.create_superuser(
            email="admin@example.com",
            password="secret123",
        )

        self.assertEqual(user.profile.role, UserRole.ADMIN)
        self.assertEqual(user.role, UserRole.ADMIN)
        self.assertTrue(user.is_staff)
        self.assertTrue(user.is_superuser)

    def test_role_property_follows_profile_role(self):
        user = User.objects.create_user(
            email="role@example.com",
            password="secret123",
        )

        self.assertEqual(user.role, UserRole.EMPLOYEE)

        user.profile.role = UserRole.ADMIN
        user.profile.save()

        self.assertEqual(user.role, UserRole.ADMIN)

    def test_role_property_defaults_without_profile(self):
        user = User(email="unsaved@example.com")

        self.assertEqual(user.role, UserRole.EMPLOYEE)

    def test_check_password_supports_raw_supabase_bcrypt_hashes(self):
        raw_password = "supabase-test-password"
        encoded = bcrypt.hashpw(
            raw_password.encode("utf-8"),
            bcrypt.gensalt(rounds=10),
        ).decode("ascii")

        for index, prefix in enumerate(("$2a$", "$2b$", "$2y$")):
            with self.subTest(prefix=prefix):
                user = User(
                    email=f"bcrypt{index}@example.com",
                    password=prefix + encoded[4:],
                )
                self.assertTrue(user.check_password(raw_password))
                self.assertFalse(user.check_password("wrong-password"))
                self.assertFalse(user.check_password(None))

    def test_profile_uses_user_uuid_as_primary_key_column(self):
        user = User.objects.create_user(
            email="profile@example.com",
            password="secret123",
        )

        self.assertEqual(Profile.objects.get(pk=user.pk).pk, user.pk)

        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT column_name, data_type "
                "FROM information_schema.columns "
                "WHERE table_schema = 'public' "
                "AND table_name = 'profiles' "
                "AND column_name = 'id'"
            )
            self.assertEqual(cursor.fetchone(), ("id", "uuid"))

    def test_user_id_has_database_default(self):
        with connection.cursor() as cursor:
            cursor.execute(
                "SELECT column_default "
                "FROM information_schema.columns "
                "WHERE table_schema = 'public' "
                "AND table_name = 'accounts_user' "
                "AND column_name = 'id'"
            )
            self.assertIn("gen_random_uuid", cursor.fetchone()[0])

    def test_profile_role_constraint_rejects_invalid_role(self):
        user = User.objects.create_user(
            email="invalid-role@example.com",
            password="secret123",
        )

        with self.assertRaises(IntegrityError):
            with transaction.atomic():
                with connection.cursor() as cursor:
                    cursor.execute(
                        "UPDATE profiles SET role = %s WHERE id = %s",
                        ["owner", user.pk],
                    )
