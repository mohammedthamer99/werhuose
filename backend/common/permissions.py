from rest_framework.permissions import BasePermission


class IsAdmin(BasePermission):
    message = "هذا الإجراء متاح للمدير فقط."

    def has_permission(self, request, view):
        user = getattr(request, "user", None)
        if not user or not getattr(user, "is_authenticated", False):
            return False
        if getattr(user, "is_superuser", False):
            return True
        return getattr(user, "role", None) == "admin"
