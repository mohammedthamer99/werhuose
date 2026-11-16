from django.test import SimpleTestCase
from rest_framework.test import APIRequestFactory

from common.permissions import IsAdmin


class FakeUser:
    def __init__(self, role=None, authenticated=True, superuser=False):
        self.role = role
        self.is_authenticated = authenticated
        self.is_superuser = superuser


class IsAdminTests(SimpleTestCase):
    def setUp(self):
        self.factory = APIRequestFactory()
        self.permission = IsAdmin()

    def request_for(self, user):
        request = self.factory.get("/")
        request.user = user
        return request

    def test_admin_allowed(self):
        request = self.request_for(FakeUser(role="admin"))
        self.assertTrue(self.permission.has_permission(request, None))

    def test_superuser_allowed(self):
        request = self.request_for(FakeUser(superuser=True))
        self.assertTrue(self.permission.has_permission(request, None))

    def test_employee_denied(self):
        request = self.request_for(FakeUser(role="employee"))
        self.assertFalse(self.permission.has_permission(request, None))

    def test_user_without_role_denied(self):
        request = self.request_for(FakeUser())
        self.assertFalse(self.permission.has_permission(request, None))

    def test_anonymous_denied(self):
        request = self.request_for(FakeUser(authenticated=False))
        self.assertFalse(self.permission.has_permission(request, None))
