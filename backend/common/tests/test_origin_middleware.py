from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import User


class TrustedOriginMiddlewareTests(TestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(
            email="origin@example.com",
            password="OriginPassword!2026",
        )

    def login(self, origin):
        return APIClient().post(
            "/api/auth/login/",
            {
                "email": self.user.email,
                "password": "OriginPassword!2026",
            },
            content_type="application/json",
            HTTP_ORIGIN=origin,
        )

    def test_untrusted_origin_is_rejected_for_unsafe_requests(self):
        response = self.login("https://evil.example")

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["detail"], "طلب غير موثوق المصدر.")

    def test_trusted_origin_is_allowed(self):
        response = self.login("http://localhost:3000")

        self.assertEqual(response.status_code, 200)

    def test_missing_origin_is_allowed_for_server_to_server_calls(self):
        response = self.login("")

        self.assertEqual(response.status_code, 200)
