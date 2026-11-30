from django.urls import path

from .views import (
    AdminUserDetailView,
    AdminUserListCreateView,
    LoginView,
    LogoutAllView,
    LogoutView,
    MeView,
    PasswordChangeView,
    PasswordResetConfirmView,
    PasswordResetRequestView,
    RefreshView,
)

urlpatterns = [
    path("login/", LoginView.as_view(), name="auth-login"),
    path("refresh/", RefreshView.as_view(), name="auth-refresh"),
    path("logout/", LogoutView.as_view(), name="auth-logout"),
    path("logout-all/", LogoutAllView.as_view(), name="auth-logout-all"),
    path("me/", MeView.as_view(), name="auth-me"),
    path("users/", AdminUserListCreateView.as_view(), name="admin-users"),
    path(
        "users/<uuid:pk>/",
        AdminUserDetailView.as_view(),
        name="admin-user-detail",
    ),
    path("password/change/", PasswordChangeView.as_view(), name="auth-password-change"),
    path(
        "password/reset/",
        PasswordResetRequestView.as_view(),
        name="auth-password-reset",
    ),
    path(
        "password/reset/confirm/",
        PasswordResetConfirmView.as_view(),
        name="auth-password-reset-confirm",
    ),
]
