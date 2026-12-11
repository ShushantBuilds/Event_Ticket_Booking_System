import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from accounts.services import generate_tokens_for_user

User = get_user_model()


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def regular_user(db):
    return User.objects.create_user(
        email="user@example.com",
        full_name="Regular User",
        password="StrongPassword!123",
        role=User.Role.USER,
    )


@pytest.fixture
def other_user(db):
    return User.objects.create_user(
        email="other@example.com",
        full_name="Other User",
        password="StrongPassword!123",
        role=User.Role.USER,
    )


@pytest.fixture
def admin_user(db):
    return User.objects.create_user(
        email="admin@example.com",
        full_name="Admin User",
        password="StrongPassword!123",
        role=User.Role.ADMIN,
    )


def _authenticated_client(user) -> APIClient:
    client = APIClient()
    tokens = generate_tokens_for_user(user)
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")
    return client


@pytest.fixture
def user_client(regular_user):
    return _authenticated_client(regular_user)


@pytest.fixture
def other_user_client(other_user):
    return _authenticated_client(other_user)


@pytest.fixture
def admin_client(admin_user):
    return _authenticated_client(admin_user)