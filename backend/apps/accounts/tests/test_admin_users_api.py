from django.core.cache import cache
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import User, UserRole


class AdminUsersApiTests(TestCase):
    def setUp(self):
        cache.clear()
        self.admin = User.objects.create_superuser(
            email="admin@example.com",
            password="AdminPassword!2026",
        )
        self.employee = User.objects.create_user(
            email="employee@example.com",
            password="EmployeePassword!2026",
        )

    def authenticated_client(self, user, password):
        client = APIClient()
        response = client.post(
            "/api/auth/login/",
            {"email": user.email, "password": password},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {response.json()['access']}"
        )
        return client

    def test_list_requires_admin(self):
        anonymous = APIClient().get("/api/auth/users/")
        self.assertEqual(anonymous.status_code, 401)

        employee = self.authenticated_client(
            self.employee, "EmployeePassword!2026"
        )
        self.assertEqual(employee.get("/api/auth/users/").status_code, 403)

        admin = self.authenticated_client(self.admin, "AdminPassword!2026")
        response = admin.get("/api/auth/users/")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()), 2)

    def test_create_user_and_login(self):
        admin = self.authenticated_client(self.admin, "AdminPassword!2026")

        response = admin.post(
            "/api/auth/users/",
            {
                "full_name": "محمد الموظف",
                "email": "new-user@example.com",
                "password": "CreatedPassword!2026",
                "role": "employee",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.json()["full_name"], "محمد الموظف")
        self.assertEqual(response.json()["role"], "employee")

        login = APIClient().post(
            "/api/auth/login/",
            {
                "email": "new-user@example.com",
                "password": "CreatedPassword!2026",
            },
            content_type="application/json",
        )
        self.assertEqual(login.status_code, 200)

    def test_create_user_rejects_duplicate_email(self):
        admin = self.authenticated_client(self.admin, "AdminPassword!2026")

        response = admin.post(
            "/api/auth/users/",
            {
                "full_name": "مكرر",
                "email": "employee@example.com",
                "password": "CreatedPassword!2026",
                "role": "employee",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("email", response.json())

    def test_create_user_rejects_weak_password(self):
        admin = self.authenticated_client(self.admin, "AdminPassword!2026")

        response = admin.post(
            "/api/auth/users/",
            {
                "full_name": "ضعيف",
                "email": "weak@example.com",
                "password": "12345678",
                "role": "employee",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("password", response.json())

    def test_employee_cannot_create_user(self):
        employee = self.authenticated_client(
            self.employee, "EmployeePassword!2026"
        )

        response = employee.post(
            "/api/auth/users/",
            {
                "full_name": "غير مصرح",
                "email": "forbidden@example.com",
                "password": "CreatedPassword!2026",
                "role": "admin",
            },
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 403)
        self.assertFalse(
            User.objects.filter(email="forbidden@example.com").exists()
        )

    def test_admin_can_update_role(self):
        admin = self.authenticated_client(self.admin, "AdminPassword!2026")

        response = admin.patch(
            f"/api/auth/users/{self.employee.pk}/",
            {"role": "admin"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 200)
        self.employee.refresh_from_db()
        self.assertEqual(self.employee.profile.role, UserRole.ADMIN)

    def test_admin_cannot_change_own_role(self):
        admin = self.authenticated_client(self.admin, "AdminPassword!2026")

        response = admin.patch(
            f"/api/auth/users/{self.admin.pk}/",
            {"role": "employee"},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("role", response.json())

    def test_admin_cannot_deactivate_self(self):
        admin = self.authenticated_client(self.admin, "AdminPassword!2026")

        response = admin.patch(
            f"/api/auth/users/{self.admin.pk}/",
            {"is_active": False},
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertIn("is_active", response.json())

    def test_deactivating_user_revokes_their_tokens(self):
        employee_client = self.authenticated_client(
            self.employee, "EmployeePassword!2026"
        )
        employee_refresh = APIClient().post(
            "/api/auth/login/",
            {
                "email": self.employee.email,
                "password": "EmployeePassword!2026",
            },
            content_type="application/json",
        ).json()["refresh"]

        admin = self.authenticated_client(self.admin, "AdminPassword!2026")
        response = admin.patch(
            f"/api/auth/users/{self.employee.pk}/",
            {"is_active": False},
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)

        refresh_response = APIClient().post(
            "/api/auth/refresh/",
            {"refresh": employee_refresh},
            content_type="application/json",
        )
        self.assertEqual(refresh_response.status_code, 401)
        self.assertEqual(
            employee_client.get("/api/auth/me/").status_code,
            401,
        )

    def test_admin_can_delete_user_but_not_self(self):
        admin = self.authenticated_client(self.admin, "AdminPassword!2026")

        self_response = admin.delete(
            f"/api/auth/users/{self.admin.pk}/",
        )
        self.assertEqual(self_response.status_code, 400)

        response = admin.delete(f"/api/auth/users/{self.employee.pk}/")
        self.assertEqual(response.status_code, 204)
        self.assertFalse(User.objects.filter(pk=self.employee.pk).exists())

    def test_employee_cannot_delete_user(self):
        employee = self.authenticated_client(
            self.employee, "EmployeePassword!2026"
        )

        response = employee.delete(f"/api/auth/users/{self.admin.pk}/")

        self.assertEqual(response.status_code, 403)
        self.assertTrue(User.objects.filter(pk=self.admin.pk).exists())

    def test_superuser_me_reports_admin_role(self):
        admin = self.authenticated_client(self.admin, "AdminPassword!2026")

        response = admin.get("/api/auth/me/")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["role"], "admin")
