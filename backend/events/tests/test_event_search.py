from datetime import timedelta
from decimal import Decimal

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from accounts.services import generate_tokens_for_user
from events.models import Event

User = get_user_model()

SEARCH_URL = "/api/events/search"


@pytest.fixture
def search_api_client():
    return APIClient()


@pytest.fixture
def search_user_client(db):
    user = User.objects.create_user(
        email="searcher@example.com",
        full_name="Search User",
        password="StrongPassword!123",
        role=User.Role.USER,
    )
    client = APIClient()
    tokens = generate_tokens_for_user(user)
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")
    return client


@pytest.fixture
def seeded_events(db):
    now = timezone.now()
    concert = Event.objects.create(
        event_code="SRCH-CONC-01",
        name="Indie Rock Night",
        venue="Indore Arena",
        category="concert",
        date_time=now + timedelta(days=5),
        ticket_price=Decimal("500.00"),
        seats_available=120,
    )
    conference = Event.objects.create(
        event_code="SRCH-CONF-01",
        name="Django Summit India",
        venue="Bengaluru Tech Park",
        category="conference",
        date_time=now + timedelta(days=15),
        ticket_price=Decimal("2500.00"),
        seats_available=300,
    )
    sports = Event.objects.create(
        event_code="SRCH-SPRT-01",
        name="Cricket Champions Cup",
        venue="Indore Holkar Stadium",
        category="sports",
        date_time=now + timedelta(days=25),
        ticket_price=Decimal("1200.00"),
        seats_available=500,
    )
    past = Event.objects.create(
        event_code="SRCH-PAST-01",
        name="Old Indie Rock Show",
        venue="Indore Arena",
        category="concert",
        date_time=now - timedelta(days=3),
        ticket_price=Decimal("300.00"),
        seats_available=40,
    )
    return {
        "concert": concert,
        "conference": conference,
        "sports": sports,
        "past": past,
    }


@pytest.mark.django_db
class TestEventSearch:
    def test_search_requires_authentication(self, search_api_client):
        response = search_api_client.get(SEARCH_URL, {"name": "Rock"})
        assert response.status_code == status.HTTP_401_UNAUTHORIZED

    def test_search_by_name_is_case_insensitive_and_excludes_past_events(
        self, search_user_client, seeded_events
    ):
        response = search_user_client.get(SEARCH_URL, {"name": "rock"})

        assert response.status_code == status.HTTP_200_OK
        returned_ids = [item["id"] for item in response.data["results"]]
        assert returned_ids == [str(seeded_events["concert"].id)]

    def test_search_by_venue_partial_match(self, search_user_client, seeded_events):
        response = search_user_client.get(SEARCH_URL, {"venue": "indore"})

        assert response.status_code == status.HTTP_200_OK
        returned_ids = [item["id"] for item in response.data["results"]]
        assert returned_ids == [
            str(seeded_events["concert"].id),
            str(seeded_events["sports"].id),
        ]

    def test_search_by_category_case_insensitive(self, search_user_client, seeded_events):
        response = search_user_client.get(SEARCH_URL, {"category": "CONFERENCE"})

        assert response.status_code == status.HTTP_200_OK
        returned_ids = [item["id"] for item in response.data["results"]]
        assert returned_ids == [str(seeded_events["conference"].id)]

    def test_search_by_price_range(self, search_user_client, seeded_events):
        response = search_user_client.get(
            SEARCH_URL, {"min_price": "1000", "max_price": "2000"}
        )

        assert response.status_code == status.HTTP_200_OK
        returned_ids = [item["id"] for item in response.data["results"]]
        assert returned_ids == [str(seeded_events["sports"].id)]

    def test_search_by_iso_datetime_range(self, search_user_client, seeded_events):
        now = timezone.now()
        response = search_user_client.get(
            SEARCH_URL,
            {
                "start_date": (now + timedelta(days=10)).isoformat(),
                "end_date": (now + timedelta(days=20)).isoformat(),
            },
        )

        assert response.status_code == status.HTTP_200_OK
        returned_ids = [item["id"] for item in response.data["results"]]
        assert returned_ids == [str(seeded_events["conference"].id)]

    def test_search_by_plain_date_includes_entire_end_day(
        self, search_user_client, seeded_events
    ):
        concert_date = seeded_events["concert"].date_time.date().isoformat()
        response = search_user_client.get(
            SEARCH_URL,
            {"start_date": concert_date, "end_date": concert_date},
        )

        assert response.status_code == status.HTTP_200_OK
        returned_ids = [item["id"] for item in response.data["results"]]
        assert returned_ids == [str(seeded_events["concert"].id)]

    def test_search_with_combined_filters(self, search_user_client, seeded_events):
        response = search_user_client.get(
            SEARCH_URL,
            {"venue": "indore", "category": "concert", "max_price": "800"},
        )

        assert response.status_code == status.HTTP_200_OK
        returned_ids = [item["id"] for item in response.data["results"]]
        assert returned_ids == [str(seeded_events["concert"].id)]

    def test_search_rejects_inverted_price_range(self, search_user_client):
        response = search_user_client.get(
            SEARCH_URL, {"min_price": "2000", "max_price": "500"}
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert "min_price" in response.data

    def test_search_rejects_inverted_date_range(self, search_user_client):
        now = timezone.now()
        response = search_user_client.get(
            SEARCH_URL,
            {
                "start_date": (now + timedelta(days=20)).isoformat(),
                "end_date": (now + timedelta(days=5)).isoformat(),
            },
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert "start_date" in response.data

    def test_search_rejects_invalid_param_formats(self, search_user_client):
        response = search_user_client.get(
            SEARCH_URL, {"min_price": "not-a-number", "start_date": "invalid-date"}
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert "min_price" in response.data
        assert "start_date" in response.data