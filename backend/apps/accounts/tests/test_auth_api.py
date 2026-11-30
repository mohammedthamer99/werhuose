from urllib.parse import parse_qs, urlparse

import bcrypt
from django.core import mail
from django.core.cache import cache
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from apps.accounts.models import User


@override_settings(
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
)
class AuthApiTests(TestCase):
    def setUp(self):
        cache.clear()
        self.client = APIClient()
        self.user = User.objects.create_user(
            email="employee@example.com",
            password="CorrectPassword!2026",
        )
        self.user.profile.full_name = "سارة الموظفة"
        self.user.profile.save(update_fields=["full_name"])

    def login(self, email=None, password=None):
        return self.client.post(
            "/api/auth/login/",
            {
                "email": email or self.user.email,
                "password": password or "CorrectPassword!2026",
            },
            content_type="application/json",
        )

    def test_login_returns_tokens_and_user(self):
        response = self.login()

        self.assertEqual(response.status_code, 200)
        self.assertIn("access", response.json())
        self.assertIn("refresh", response.json())
        self.assertEqual(response.json()["user"]["email"], self.user.email)
        self.assertEqual(response.json()["user"]["full_name"], "سارة الموظفة")
        self.assertEqual(response.json()["user"]["role"], "employee")

        self.user.refresh_from_db()
        self.assertIsNotNone(self.user.last_login)

    def test_login_rejects_invalid_credentials_with_arabic_message(self):
        response = self.login(password="wrong-password")

        self.assertEqual(response.status_code, 401)
        self.assertEqual(
            response.json()["detail"],
            "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
        )

    def test_login_rejects_unknown_email_with_same_message(self):
        response = self.login(email="missing@example.com")

        self.assertEqual(response.status_code, 401)
        self.assertEqual(
            response.json()["detail"],
            "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
        )

    def test_login_rejects_inactive_user_with_arabic_message(self):
        self.user.is_active = False
        self.user.save(update_fields=["is_active"])

        response = self.login()

        self.assertEqual(response.status_code, 401)
        self.assertEqual(
            response.json()["detail"],
            "البريد الإلكتروني أو كلمة المرور غير صحيحة.",
        )

    def test_login_supports_supabase_bcrypt_hash(self):
        raw_password = "ImportedPassword!2026"
        password_hash = bcrypt.hashpw(
            raw_password.encode("utf-8"),
            bcrypt.gensalt(rounds=10),
        ).decode("ascii")
        User.objects.filter(pk=self.user.pk).update(password=password_hash)
        self.user.refresh_from_db()

        response = self.login(password=raw_password)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["user"]["id"], str(self.user.pk))

    def test_refresh_rotates_and_blacklists_old_token(self):
        login_response = self.login()
        refresh_token = login_response.json()["refresh"]

        response = self.client.post(
            "/api/auth/refresh/",
            {"refresh": refresh_token},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertIn("access", response.json())
        self.assertIn("refresh", response.json())
        self.assertNotEqual(response.json()["refresh"], refresh_token)

        old_token_response = self.client.post(
            "/api/auth/refresh/",
            {"refresh": refresh_token},
            content_type="application/json",
        )
        self.assertEqual(old_token_response.status_code, 401)
        self.assertEqual(
            old_token_response.json()["detail"],
            "انتهت الجلسة، أعد تسجيل الدخول.",
        )

    def test_logout_blacklists_refresh_token(self):
        login_response = self.login()
        access_token = login_response.json()["access"]
        refresh_token = login_response.json()["refresh"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access_token}")

        response = self.client.post(
            "/api/auth/logout/",
            {"refresh": refresh_token},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200)
        self.client.credentials()
        refresh_response = self.client.post(
            "/api/auth/refresh/",
            {"refresh": refresh_token},
            content_type="application/json",
        )
        self.assertEqual(refresh_response.status_code, 401)

    def test_logout_requires_authentication(self):
        response = self.client.post(
            "/api/auth/logout/",
            {"refresh": "irrelevant"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 401)

    def test_logout_rejects_refresh_token_for_another_user(self):
        other = User.objects.create_user(
            email="other@example.com",
            password="OtherPassword!2026",
        )
        other_login = self.client.post(
            "/api/auth/login/",
            {"email": other.email, "password": "OtherPassword!2026"},
            content_type="application/json",
        )
        login_response = self.login()
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {login_response.json()['access']}"
        )

        response = self.client.post(
            "/api/auth/logout/",
            {"refresh": other_login.json()["refresh"]},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("refresh", response.json())

    def test_me_returns_current_user_and_rejects_anonymous(self):
        login_response = self.login()
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {login_response.json()['access']}"
        )

        response = self.client.get("/api/auth/me/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["id"], str(self.user.pk))
        self.assertEqual(response.json()["role"], "employee")

        self.client.credentials()
        anonymous_response = self.client.get("/api/auth/me/")
        self.assertEqual(anonymous_response.status_code, 401)
        self.assertEqual(
            anonymous_response.json()["detail"],
            "يجب تسجيل الدخول أولاً.",
        )

    def test_me_is_read_only(self):
        login_response = self.login()
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {login_response.json()['access']}"
        )

        response = self.client.patch(
            "/api/auth/me/",
            {"role": "admin"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 405)
        self.user.refresh_from_db()
        self.assertEqual(self.user.role, "employee")

    def test_password_change_rejects_wrong_current_password(self):
        login_response = self.login()
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {login_response.json()['access']}"
        )

        response = self.client.post(
            "/api/auth/password/change/",
            {
                "current_password": "wrong-password",
                "new_password": "NewPassword!2026",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            response.json()["current_password"],
            ["كلمة المرور الحالية غير صحيحة."],
        )

    def test_password_change_updates_password(self):
        login_response = self.login()
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {login_response.json()['access']}"
        )

        response = self.client.post(
            "/api/auth/password/change/",
            {
                "current_password": "CorrectPassword!2026",
                "new_password": "NewPassword!2026",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("NewPassword!2026"))
        self.assertFalse(self.user.check_password("CorrectPassword!2026"))

    def test_password_change_rejects_same_password(self):
        login_response = self.login()
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {login_response.json()['access']}"
        )

        response = self.client.post(
            "/api/auth/password/change/",
            {
                "current_password": "CorrectPassword!2026",
                "new_password": "CorrectPassword!2026",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("new_password", response.json())

    def test_password_reset_request_is_generic_and_sends_email(self):
        mail.outbox.clear()

        response = self.client.post(
            "/api/auth/password/reset/",
            {"email": self.user.email},
            content_type="application/json",
        )
        unknown_response = self.client.post(
            "/api/auth/password/reset/",
            {"email": "unknown@example.com"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(unknown_response.status_code, 200)
        self.assertEqual(response.json(), unknown_response.json())
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("إعادة تعيين كلمة المرور", mail.outbox[0].subject)
        self.assertIn("/reset-password?", mail.outbox[0].body)

    def test_password_reset_confirm_sets_password_and_invalidates_token(self):
        mail.outbox.clear()
        self.client.post(
            "/api/auth/password/reset/",
            {"email": self.user.email},
            content_type="application/json",
        )
        reset_url = next(
            line
            for line in mail.outbox[0].body.splitlines()
            if "/reset-password?" in line
        )
        query = parse_qs(urlparse(reset_url).query)
        payload = {
            "uid": query["uid"][0],
            "token": query["token"][0],
            "new_password": "ResetPassword!2026",
        }

        response = self.client.post(
            "/api/auth/password/reset/confirm/",
            payload,
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password("ResetPassword!2026"))

        repeated_response = self.client.post(
            "/api/auth/password/reset/confirm/",
            payload,
            content_type="application/json",
        )
        self.assertEqual(repeated_response.status_code, 400)
        self.assertIn("token", repeated_response.json())

    def test_password_reset_confirm_rejects_invalid_token(self):
        response = self.client.post(
            "/api/auth/password/reset/confirm/",
            {
                "uid": "invalid",
                "token": "invalid",
                "new_password": "ResetPassword!2026",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("token", response.json())

    def test_login_is_rate_limited(self):
        for _ in range(10):
            response = self.login(password="wrong-password")
            self.assertEqual(response.status_code, 401)

        response = self.login(password="wrong-password")

        self.assertEqual(response.status_code, 429)

    def test_refresh_rejects_deleted_user(self):
        refresh_token = self.login().json()["refresh"]
        self.user.delete()

        response = self.client.post(
            "/api/auth/refresh/",
            {"refresh": refresh_token},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(
            response.json()["detail"],
            "هذا الحساب غير موجود. تواصل مع المدير.",
        )

    def test_refresh_rejects_deactivated_user(self):
        refresh_token = self.login().json()["refresh"]
        User.objects.filter(pk=self.user.pk).update(is_active=False)

        response = self.client.post(
            "/api/auth/refresh/",
            {"refresh": refresh_token},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(
            response.json()["detail"],
            "هذا الحساب غير مفعّل. تواصل مع المدير.",
        )

    def test_deactivation_revokes_existing_refresh_tokens(self):
        refresh_token = self.login().json()["refresh"]
        self.user.is_active = False
        self.user.save(update_fields=["is_active"])

        response = self.client.post(
            "/api/auth/refresh/",
            {"refresh": refresh_token},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 401)
        self.assertEqual(
            response.json()["detail"],
            "انتهت الجلسة، أعد تسجيل الدخول.",
        )

    def test_me_rejects_deactivated_user(self):
        access_token = self.login().json()["access"]
        User.objects.filter(pk=self.user.pk).update(is_active=False)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access_token}")

        response = self.client.get("/api/auth/me/")

        self.assertEqual(response.status_code, 401)

    def test_password_change_revokes_all_refresh_tokens(self):
        first = self.login().json()
        second = self.login().json()
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {first['access']}")

        response = self.client.post(
            "/api/auth/password/change/",
            {
                "current_password": "CorrectPassword!2026",
                "new_password": "NewPassword!2026",
            },
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)

        self.client.credentials()
        for token in (first["refresh"], second["refresh"]):
            refresh_response = self.client.post(
                "/api/auth/refresh/",
                {"refresh": token},
                content_type="application/json",
            )
            self.assertEqual(refresh_response.status_code, 401)

    def test_logout_all_revokes_all_refresh_tokens(self):
        first = self.login().json()
        second = self.login().json()
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {first['access']}")

        response = self.client.post(
            "/api/auth/logout-all/",
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertGreaterEqual(response.json()["revoked"], 2)

        self.client.credentials()
        for token in (first["refresh"], second["refresh"]):
            refresh_response = self.client.post(
                "/api/auth/refresh/",
                {"refresh": token},
                content_type="application/json",
            )
            self.assertEqual(refresh_response.status_code, 401)

    def test_logout_all_requires_authentication(self):
        response = self.client.post(
            "/api/auth/logout-all/",
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 401)
