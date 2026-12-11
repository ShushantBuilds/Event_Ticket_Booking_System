from datetime import timedelta
from decimal import Decimal
import uuid

import pytest
from django.utils import timezone
from rest_framework import status

from events.models import Booking, Event


def book_url(event_id) -> str:
    return f"/api/events/{event_id}/book"


def add_seats_url(event_id) -> str:
    return f"/api/events/{event_id}/add-seats"


MY_BOOKINGS_URL = "/api/bookings/me"


def cancel_booking_url(booking_id) -> str:
    return f"/api/bookings/{booking_id}/cancel"


@pytest.fixture
def upcoming_event(db):
    return Event.objects.create(
        event_code="BOOK-2027-01",
        name="Coldplay Live India",
        venue="DY Patil Stadium",
        category="concert",
        date_time=timezone.now() + timedelta(days=10),
        ticket_price=Decimal("2500.50"),
        seats_available=10,
    )


@pytest.fixture
def started_event(db):
    return Event.objects.create(
        event_code="PAST-BOOK-01",
        name="Yesterday Comedy Night",
        venue="Mumbai Club",
        category="theatre",
        date_time=timezone.now() - timedelta(hours=2),
        ticket_price=Decimal("400.00"),
        seats_available=25,
    )


@pytest.mark.django_db
class TestBookTickets:
    def test_booking_requires_authentication(self, api_client, upcoming_event):
        response = api_client.post(book_url(upcoming_event.id), {"tickets": 2}, format="json")
        assert response.status_code == status.HTTP_401_UNAUTHORIZED

    def test_user_can_book_tickets_and_seats_decrement_with_price_snapshot(
        self, user_client, regular_user, upcoming_event
    ):
        response = user_client.post(book_url(upcoming_event.id), {"tickets": 3}, format="json")

        assert response.status_code == status.HTTP_201_CREATED
        assert response.data["tickets"] == 3
        assert response.data["total_price"] == "7501.50"
        assert response.data["status"] == Booking.Status.CONFIRMED
        assert response.data["user"] == str(regular_user.id)
        assert response.data["event"]["id"] == str(upcoming_event.id)
        assert response.data["booked_at"] is not None

        upcoming_event.refresh_from_db()
        assert upcoming_event.seats_available == 7

        # Changing event price later must NOT alter existing booking total_price
        upcoming_event.ticket_price = Decimal("9999.00")
        upcoming_event.save()
        booking = Booking.objects.get(id=response.data["id"])
        assert booking.total_price == Decimal("7501.50")

    @pytest.mark.parametrize("bad_tickets", [0, -2, 2.5, "abc", True, False, None])
    def test_booking_rejects_invalid_ticket_counts_without_changing_seats(
        self, user_client, upcoming_event, bad_tickets
    ):
        response = user_client.post(
            book_url(upcoming_event.id), {"tickets": bad_tickets}, format="json"
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        upcoming_event.refresh_from_db()
        assert upcoming_event.seats_available == 10
        assert Booking.objects.count() == 0

    def test_booking_rejects_request_exceeding_available_seats(
        self, user_client, upcoming_event
    ):
        response = user_client.post(book_url(upcoming_event.id), {"tickets": 11}, format="json")

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert "tickets" in response.data
        upcoming_event.refresh_from_db()
        assert upcoming_event.seats_available == 10
        assert Booking.objects.count() == 0

    def test_booking_rejects_past_event(self, user_client, started_event):
        response = user_client.post(book_url(started_event.id), {"tickets": 1}, format="json")

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        started_event.refresh_from_db()
        assert started_event.seats_available == 25
        assert Booking.objects.count() == 0

    def test_booking_nonexistent_event_returns_404(self, user_client):
        response = user_client.post(book_url(uuid.uuid4()), {"tickets": 1}, format="json")
        assert response.status_code == status.HTTP_404_NOT_FOUND


@pytest.mark.django_db
class TestAddSeats:
    def test_admin_can_add_seats_to_event(self, admin_client, upcoming_event):
        response = admin_client.post(
            add_seats_url(upcoming_event.id), {"seats": 50}, format="json"
        )

        assert response.status_code == status.HTTP_200_OK
        assert response.data["seats_available"] == 60
        upcoming_event.refresh_from_db()
        assert upcoming_event.seats_available == 60

    def test_regular_user_cannot_add_seats(self, user_client, upcoming_event):
        response = user_client.post(
            add_seats_url(upcoming_event.id), {"seats": 50}, format="json"
        )

        assert response.status_code == status.HTTP_403_FORBIDDEN
        upcoming_event.refresh_from_db()
        assert upcoming_event.seats_available == 10

    @pytest.mark.parametrize("bad_seats", [0, -10, 5.5, True, "fifty"])
    def test_add_seats_rejects_invalid_seat_counts(
        self, admin_client, upcoming_event, bad_seats
    ):
        response = admin_client.post(
            add_seats_url(upcoming_event.id), {"seats": bad_seats}, format="json"
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        upcoming_event.refresh_from_db()
        assert upcoming_event.seats_available == 10


@pytest.mark.django_db
class TestMyBookingsAndCancellation:
    def test_my_bookings_returns_only_logged_in_users_bookings(
        self, user_client, regular_user, other_user, upcoming_event
    ):
        own_booking = Booking.objects.create(
            user=regular_user,
            event=upcoming_event,
            tickets=2,
            total_price=Decimal("5001.00"),
            status=Booking.Status.CONFIRMED,
        )
        Booking.objects.create(
            user=other_user,
            event=upcoming_event,
            tickets=1,
            total_price=Decimal("2500.50"),
            status=Booking.Status.CONFIRMED,
        )

        response = user_client.get(MY_BOOKINGS_URL)

        assert response.status_code == status.HTTP_200_OK
        returned_ids = [item["id"] for item in response.data["results"]]
        assert returned_ids == [str(own_booking.id)]
        assert response.data["results"][0]["can_cancel"] is True

    def test_owner_can_cancel_confirmed_booking_and_restore_seats(
        self, user_client, regular_user, upcoming_event
    ):
        upcoming_event.seats_available = 7
        upcoming_event.save()
        booking = Booking.objects.create(
            user=regular_user,
            event=upcoming_event,
            tickets=3,
            total_price=Decimal("7501.50"),
            status=Booking.Status.CONFIRMED,
        )

        response = user_client.post(cancel_booking_url(booking.id))

        assert response.status_code == status.HTTP_200_OK
        assert response.data["status"] == Booking.Status.CANCELLED
        assert response.data["can_cancel"] is False
        booking.refresh_from_db()
        upcoming_event.refresh_from_db()
        assert booking.status == Booking.Status.CANCELLED
        assert upcoming_event.seats_available == 10

    def test_other_user_cannot_cancel_someone_elses_booking(
        self, other_user_client, regular_user, upcoming_event
    ):
        booking = Booking.objects.create(
            user=regular_user,
            event=upcoming_event,
            tickets=2,
            total_price=Decimal("5001.00"),
            status=Booking.Status.CONFIRMED,
        )

        response = other_user_client.post(cancel_booking_url(booking.id))

        assert response.status_code == status.HTTP_403_FORBIDDEN
        booking.refresh_from_db()
        upcoming_event.refresh_from_db()
        assert booking.status == Booking.Status.CONFIRMED
        assert upcoming_event.seats_available == 10

    def test_booking_cannot_be_cancelled_twice(
        self, user_client, regular_user, upcoming_event
    ):
        booking = Booking.objects.create(
            user=regular_user,
            event=upcoming_event,
            tickets=2,
            total_price=Decimal("5001.00"),
            status=Booking.Status.CANCELLED,
        )

        response = user_client.post(cancel_booking_url(booking.id))

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        upcoming_event.refresh_from_db()
        assert upcoming_event.seats_available == 10

    def test_booking_cannot_be_cancelled_after_event_starts(
        self, user_client, regular_user, started_event
    ):
        booking = Booking.objects.create(
            user=regular_user,
            event=started_event,
            tickets=2,
            total_price=Decimal("800.00"),
            status=Booking.Status.CONFIRMED,
        )

        response = user_client.post(cancel_booking_url(booking.id))

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        booking.refresh_from_db()
        started_event.refresh_from_db()
        assert booking.status == Booking.Status.CONFIRMED
        assert started_event.seats_available == 25