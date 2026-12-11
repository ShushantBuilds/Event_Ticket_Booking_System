from rest_framework.permissions import BasePermission


class IsAdminRole(BasePermission):
    message = "Admin privileges are required to perform this action."

    def has_permission(self, request, view) -> bool:
        return bool(request.user and request.user.is_authenticated and request.user.is_admin)