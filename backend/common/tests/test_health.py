from django.test import TestCase


class HealthViewTests(TestCase):
    def test_health_returns_ok_when_database_is_reachable(self):
        response = self.client.get("/api/health/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "ok")
        self.assertEqual(response.json()["database"], "ok")
