from django.contrib import admin
from django.urls import path

from common.views import health

admin.site.site_header = "مستودعي — الإدارة"
admin.site.site_title = "مستودعي"
admin.site.index_title = "لوحة الإدارة"

urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health/", health, name="health"),
]
