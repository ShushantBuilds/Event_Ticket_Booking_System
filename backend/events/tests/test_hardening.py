import pytest
from django.core.cache import cache
from django.test import override_settings
from rest_framework import status

from events.models import Event
from datetime import timedelta
from decimal import Decimal
from django.utils import timezone


@pytest.mark.django_db
class TestHardeningEndpoints:
    def test_health_check_reports_connected_database_without_auth(self, api_client):
        response = api_client.get("/api/health")

        assert response.status_code == status.HTTP_200_OK
        assert response.data == {"status": "ok", "database": "connected"}

    def test_auth_me_returns_current_user_profile(self, user_client, regular_user):
        response = user_client.get("/api/auth/me")

        assert response.status_code == status.HTTP_200_OK
        assert response.data["id"] == str(regular_user.id)
        assert response.data["email"] == regular_user.email
        assert response.data["full_name"] == regular_user.full_name
        assert response.data["role"] == regular_user.role

    def test_auth_me_requires_authentication(self, api_client):
        response = api_client.get("/api/auth/me")
        assert response.status_code == status.HTTP_401_UNAUTHORIZED

    def test_openapi_schema_and_swagger_docs_are_publicly_accessible(self, api_client):
        schema_resp = api_client.get("/api/schema")
        docs_resp = api_client.get("/api/docs")

        assert schema_resp.status_code == status.HTTP_200_OK
        assert docs_resp.status_code == status.HTTP_200_OK

    def test_booking_endpoint_enforces_rate_throttling(self, user_client):
        cache.clear()
        event = Event.objects.create(
            event_code="THROTTLE-01",
            name="Throttle Test Concert",
            venue="Test Arena",
            category="concert",
            date_time=timezone.now() + timedelta(days=10),
            ticket_price=Decimal("100.00"),
            seats_available=50,
        )

        tight_rates = {
            "DEFAULT_AUTHENTICATION_CLASSES": (
                "rest_framework_simplejwt.authentication.JWTAuthentication",
            ),
            "DEFAULT_PERMISSION_CLASSES": (
                "rest_framework.permissions.IsAuthenticated",
            ),
            "DEFAULT_THROTTLE_CLASSES": (
                "rest_framework.throttling.AnonRateThrottle",
                "rest_framework.throttling.UserRateThrottle",
                "events.throttles.DynamicScopedRateThrottle",
            ),
            "DEFAULT_THROTTLE_RATES": {
                "anon": "60/minute",
                "user": "120/minute",
                "auth": "20/minute",
                "booking": "2/minute",
            },
            "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
        }

        try:
            with override_settings(REST_FRAMEWORK=tight_rates):
                r1 = user_client.post(f"/api/events/{event.id}/book", {"tickets": 1}, format="json")
                r2 = user_client.post(f"/api/events/{event.id}/book", {"tickets": 1}, format="json")
                r3 = user_client.post(f"/api/events/{event.id}/book", {"tickets": 1}, format="json")
        finally:
            cache.clear()

        assert r1.status_code == status.HTTP_201_CREATED
        assert r2.status_code == status.HTTP_201_CREATED
        assert r3.status_code == status.HTTP_429_TOO_MANY_REQUESTS