import pytest
from django.contrib.auth import get_user_model
from rest_framework import status
from rest_framework.test import APIClient

User = get_user_model()

REGISTER_URL = "/api/auth/register"
LOGIN_URL = "/api/auth/login"


@pytest.fixture
def api_client():
    return APIClient()


@pytest.mark.django_db
class TestUserRegistration:
    def test_register_creates_user_and_returns_jwt_tokens(self, api_client):
        payload = {
            "full_name": "Priya Sharma",
            "email": "Priya.Sharma@Example.com",
            "password": "StrongPassword!123",
        }

        response = api_client.post(REGISTER_URL, payload, format="json")

        assert response.status_code == status.HTTP_201_CREATED
        assert response.data["user"]["email"] == "priya.sharma@example.com"
        assert response.data["user"]["full_name"] == "Priya Sharma"
        assert response.data["user"]["role"] == User.Role.USER
        assert "password" not in response.data["user"]
        assert "access" in response.data["tokens"]
        assert "refresh" in response.data["tokens"]

        user = User.objects.get(email="priya.sharma@example.com")
        assert user.check_password("StrongPassword!123") is True

    def test_register_ignores_client_supplied_admin_role(self, api_client):
        payload = {
            "full_name": "Sneaky User",
            "email": "sneaky@example.com",
            "password": "StrongPassword!123",
            "role": "admin",
        }

        response = api_client.post(REGISTER_URL, payload, format="json")

        assert response.status_code == status.HTTP_201_CREATED
        assert response.data["user"]["role"] == User.Role.USER
        assert User.objects.get(email="sneaky@example.com").is_admin is False

    def test_register_rejects_duplicate_email_case_insensitive(self, api_client):
        User.objects.create_user(
            email="existing@example.com",
            full_name="Existing User",
            password="StrongPassword!123",
        )
        payload = {
            "full_name": "Duplicate User",
            "email": "EXISTING@example.com",
            "password": "AnotherPassword!123",
        }

        response = api_client.post(REGISTER_URL, payload, format="json")

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert "email" in response.data

    def test_register_rejects_weak_password(self, api_client):
        payload = {
            "full_name": "Weak Pass",
            "email": "weak@example.com",
            "password": "123",
        }

        response = api_client.post(REGISTER_URL, payload, format="json")

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert "password" in response.data


@pytest.mark.django_db
class TestUserLogin:
    def test_login_with_valid_credentials_returns_jwt_tokens(self, api_client):
        User.objects.create_user(
            email="rahul@example.com",
            full_name="Rahul Verma",
            password="StrongPassword!123",
        )
        payload = {
            "email": "RAHUL@example.com",
            "password": "StrongPassword!123",
        }

        response = api_client.post(LOGIN_URL, payload, format="json")

        assert response.status_code == status.HTTP_200_OK
        assert response.data["user"]["email"] == "rahul@example.com"
        assert response.data["user"]["role"] == User.Role.USER
        assert "access" in response.data["tokens"]
        assert "refresh" in response.data["tokens"]

    def test_login_with_wrong_password_returns_401(self, api_client):
        User.objects.create_user(
            email="rahul@example.com",
            full_name="Rahul Verma",
            password="StrongPassword!123",
        )

        response = api_client.post(
            LOGIN_URL,
            {"email": "rahul@example.com", "password": "WrongPassword!999"},
            format="json",
        )

        assert response.status_code == status.HTTP_401_UNAUTHORIZED

    def test_login_with_nonexistent_email_returns_401(self, api_client):
        response = api_client.post(
            LOGIN_URL,
            {"email": "ghost@example.com", "password": "StrongPassword!123"},
            format="json",
        )

        assert response.status_code == status.HTTP_401_UNAUTHORIZED