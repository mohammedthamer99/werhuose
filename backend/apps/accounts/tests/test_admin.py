from django.contrib.admin.models import CHANGE, LogEntry
from django.test import TestCase
from django.urls import reverse

from apps.accounts.models import Profile, User, UserRole
from apps.warehouse.models import ActivityLog, Company, Pallet, Piece


class DjangoAdminTests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser(
            email="admin@example.com",
            password="AdminPassword!2026",
        )
        self.employee = User.objects.create_user(
            email="employee@example.com",
            password="EmployeePassword!2026",
        )

    def test_admin_requires_staff_access(self):
        self.client.force_login(self.employee)

        response = self.client.get(reverse("admin:index"))

        self.assertEqual(response.status_code, 302)
        self.assertIn("/admin/login/", response["Location"])

    def test_admin_role_without_staff_flag_is_denied(self):
        self.employee.profile.role = UserRole.ADMIN
        self.employee.profile.save(update_fields=["role"])
        self.client.force_login(self.employee)

        response = self.client.get(reverse("admin:index"))

        self.assertEqual(response.status_code, 302)
        self.assertIn("/admin/login/", response["Location"])

    def test_staff_admin_can_open_all_model_pages(self):
        self.client.force_login(self.admin)

        urls = (
            reverse("admin:index"),
            reverse("admin:accounts_user_changelist"),
            reverse("admin:accounts_user_add"),
            reverse("admin:accounts_profile_changelist"),
            reverse("admin:warehouse_company_changelist"),
            reverse("admin:warehouse_pallet_changelist"),
            reverse("admin:warehouse_piece_changelist"),
            reverse("admin:warehouse_activitylog_changelist"),
        )

        for url in urls:
            with self.subTest(url=url):
                self.assertEqual(self.client.get(url).status_code, 200)

    def test_admin_change_creates_log_entry(self):
        company = Company.objects.create(name="شركة قبل التعديل")
        self.client.force_login(self.admin)

        response = self.client.post(
            reverse("admin:warehouse_company_change", args=[company.pk]),
            {"name": "شركة بعد التعديل"},
        )

        self.assertEqual(response.status_code, 302)
        company.refresh_from_db()
        self.assertEqual(company.name, "شركة بعد التعديل")
        entry = LogEntry.objects.get(
            content_type__app_label="warehouse",
            object_id=str(company.pk),
        )
        self.assertEqual(entry.action_flag, CHANGE)
        self.assertEqual(entry.user_id, self.admin.pk)

    def test_admin_search_filters_are_available(self):
        Company.objects.create(name="شركة النور")
        self.client.force_login(self.admin)

        response = self.client.get(
            reverse("admin:warehouse_company_changelist"),
            {"q": "النور"},
        )

        self.assertEqual(response.status_code, 200)
        self.assertContains(response, "شركة النور")

    def test_activity_log_admin_is_read_only(self):
        company = Company.objects.create(name="شركة السجل")
        ActivityLog.objects.create(
            action_type="company_add",
            company=company,
            user=self.admin.profile,
        )
        self.client.force_login(self.admin)

        changelist = self.client.get(
            reverse("admin:warehouse_activitylog_changelist")
        )
        add_page = self.client.get(
            reverse("admin:warehouse_activitylog_add")
        )

        self.assertEqual(changelist.status_code, 200)
        self.assertEqual(add_page.status_code, 403)

    def test_admin_cannot_delete_own_account(self):
        self.client.force_login(self.admin)

        response = self.client.get(
            reverse("admin:accounts_user_delete", args=[self.admin.pk])
        )

        self.assertEqual(response.status_code, 403)
        self.assertTrue(User.objects.filter(pk=self.admin.pk).exists())

    def test_registered_models_include_phase_four_models(self):
        from django.contrib import admin

        for model in (User, Profile, Company, Pallet, Piece, ActivityLog):
            with self.subTest(model=model.__name__):
                self.assertIn(model, admin.site._registry)
