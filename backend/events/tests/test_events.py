from datetime import timedelta
from decimal import Decimal
import uuid

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from accounts.services import generate_tokens_for_user
from events.models import Event

User = get_user_model()

EVENTS_URL = "/api/events"


def event_detail_url(event_id) -> str:
    return f"/api/events/{event_id}"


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
def admin_user(db):
    return User.objects.create_user(
        email="admin@example.com",
        full_name="Admin User",
        password="StrongPassword!123",
        role=User.Role.ADMIN,
    )


@pytest.fixture
def user_client(regular_user):
    client = APIClient()
    tokens = generate_tokens_for_user(regular_user)
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")
    return client


@pytest.fixture
def admin_client(admin_user):
    client = APIClient()
    tokens = generate_tokens_for_user(admin_user)
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")
    return client


@pytest.fixture
def future_event(db):
    return Event.objects.create(
        event_code="CONF-2027-01",
        name="PyCon India 2027",
        venue="Bengaluru Convention Centre",
        category="conference",
        date_time=timezone.now() + timedelta(days=30),
        ticket_price=Decimal("1499.50"),
        seats_available=200,
    )


@pytest.fixture
def past_event(db):
    return Event.objects.create(
        event_code="PAST-2025-01",
        name="Retro Rock Night",
        venue="Mumbai Arena",
        category="concert",
        date_time=timezone.now() - timedelta(days=5),
        ticket_price=Decimal("799.00"),
        seats_available=50,
    )


@pytest.mark.django_db
class TestEventCreation:
    def test_unauthenticated_request_is_rejected(self, api_client):
        response = api_client.get(EVENTS_URL)
        assert response.status_code == status.HTTP_401_UNAUTHORIZED

    def test_admin_can_create_event(self, admin_client):
        payload = {
            "event_code": " rock-2027-01 ",
            "name": "Indore Indie Fest",
            "venue": "Brilliant Convention Centre",
            "category": "Concert",
            "date_time": (timezone.now() + timedelta(days=15)).isoformat(),
            "ticket_price": "999.00",
            "seats_available": 150,
        }

        response = admin_client.post(EVENTS_URL, payload, format="json")

        assert response.status_code == status.HTTP_201_CREATED
        assert response.data["event_code"] == "ROCK-2027-01"
        assert response.data["category"] == "concert"
        assert response.data["ticket_price"] == "999.00"
        assert response.data["seats_available"] == 150
        assert Event.objects.filter(event_code="ROCK-2027-01").exists()

    def test_regular_user_cannot_create_event(self, user_client):
        payload = {
            "event_code": "USER-001",
            "name": "Unauthorized Event",
            "venue": "Local Hall",
            "category": "theatre",
            "date_time": (timezone.now() + timedelta(days=10)).isoformat(),
            "ticket_price": "500.00",
            "seats_available": 20,
        }

        response = user_client.post(EVENTS_URL, payload, format="json")

        assert response.status_code == status.HTTP_403_FORBIDDEN
        assert Event.objects.count() == 0

    def test_create_event_rejects_duplicate_event_code_case_insensitive(self, admin_client, future_event):
        payload = {
            "event_code": future_event.event_code.lower(),
            "name": "Duplicate Code Event",
            "venue": "Delhi Stadium",
            "category": "sports",
            "date_time": (timezone.now() + timedelta(days=20)).isoformat(),
            "ticket_price": "1200.00",
            "seats_available": 100,
        }

        response = admin_client.post(EVENTS_URL, payload, format="json")

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert "event_code" in response.data

    def test_create_event_rejects_negative_price_or_seats(self, admin_client):
        payload = {
            "event_code": "BAD-VAL-01",
            "name": "Invalid Event",
            "venue": "Hall A",
            "category": "concert",
            "date_time": (timezone.now() + timedelta(days=5)).isoformat(),
            "ticket_price": "-10.00",
            "seats_available": -5,
        }

        response = admin_client.post(EVENTS_URL, payload, format="json")

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert "ticket_price" in response.data
        assert "seats_available" in response.data


@pytest.mark.django_db
class TestEventListing:
    def test_list_events_returns_only_upcoming_events_ordered_by_date(
        self, user_client, future_event, past_event
    ):
        sooner_event = Event.objects.create(
            event_code="SOON-2027-01",
            name="Jazz Evening",
            venue="Pune Courtyard",
            category="concert",
            date_time=timezone.now() + timedelta(days=3),
            ticket_price=Decimal("499.00"),
            seats_available=80,
        )

        response = user_client.get(EVENTS_URL)

        assert response.status_code == status.HTTP_200_OK
        returned_ids = [item["id"] for item in response.data["results"]]
        assert returned_ids == [str(sooner_event.id), str(future_event.id)]
        assert str(past_event.id) not in returned_ids


@pytest.mark.django_db
class TestEventUpdateAndDelete:
    def test_admin_can_update_event_and_keep_same_event_code(self, admin_client, future_event):
        payload = {
            "event_code": future_event.event_code,
            "name": "PyCon India 2027 - Updated",
            "venue": "Hyderabad HITEX",
            "category": "conference",
            "date_time": (timezone.now() + timedelta(days=45)).isoformat(),
            "ticket_price": "1999.00",
            "seats_available": 250,
        }

        response = admin_client.put(event_detail_url(future_event.id), payload, format="json")

        assert response.status_code == status.HTTP_200_OK
        future_event.refresh_from_db()
        assert future_event.name == "PyCon India 2027 - Updated"
        assert future_event.ticket_price == Decimal("1999.00")
        assert future_event.seats_available == 250

    def test_update_event_rejects_duplicate_code_of_another_event(self, admin_client, future_event):
        other_event = Event.objects.create(
            event_code="OTHER-2027-01",
            name="Standup Special",
            venue="Habitat Mumbai",
            category="theatre",
            date_time=timezone.now() + timedelta(days=12),
            ticket_price=Decimal("600.00"),
            seats_available=100,
        )
        payload = {
            "event_code": other_event.event_code.lower(),
            "name": future_event.name,
            "venue": future_event.venue,
            "category": future_event.category,
            "date_time": future_event.date_time.isoformat(),
            "ticket_price": str(future_event.ticket_price),
            "seats_available": future_event.seats_available,
        }

        response = admin_client.put(event_detail_url(future_event.id), payload, format="json")

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert "event_code" in response.data

    def test_regular_user_cannot_update_or_delete_event(self, user_client, future_event):
        payload = {
            "event_code": future_event.event_code,
            "name": "Hacked Name",
            "venue": future_event.venue,
            "category": future_event.category,
            "date_time": future_event.date_time.isoformat(),
            "ticket_price": str(future_event.ticket_price),
            "seats_available": future_event.seats_available,
        }

        put_resp = user_client.put(event_detail_url(future_event.id), payload, format="json")
        del_resp = user_client.delete(event_detail_url(future_event.id))

        assert put_resp.status_code == status.HTTP_403_FORBIDDEN
        assert del_resp.status_code == status.HTTP_403_FORBIDDEN
        assert Event.objects.filter(id=future_event.id).exists()

    def test_admin_can_delete_event(self, admin_client, future_event):
        response = admin_client.delete(event_detail_url(future_event.id))

        assert response.status_code == status.HTTP_204_NO_CONTENT
        assert not Event.objects.filter(id=future_event.id).exists()

    def test_updating_nonexistent_event_returns_404(self, admin_client):
        response = admin_client.put(event_detail_url(uuid.uuid4()), {}, format="json")
        assert response.status_code == status.HTTP_404_NOT_FOUND