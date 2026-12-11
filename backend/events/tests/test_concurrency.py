from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
import threading

import pytest
from django.contrib.auth import get_user_model
from django.db import close_old_connections, connections
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from accounts.services import generate_tokens_for_user
from events.models import Booking, Event

User = get_user_model()


@pytest.mark.django_db(transaction=True)
class TestHighLoadConcurrency:
    def test_concurrent_bookings_never_oversell_last_seats(self):
        event = Event.objects.create(
            event_code="RACE-BOOK-01",
            name="Flash Sale Concert",
            venue="National Arena",
            category="concert",
            date_time=timezone.now() + timedelta(days=7),
            ticket_price=Decimal("1000.00"),
            seats_available=3,
        )

        users = [
            User.objects.create_user(
                email=f"racer{i}@example.com",
                full_name=f"Racer {i}",
                password="StrongPassword!123",
            )
            for i in range(10)
        ]
        tokens = [generate_tokens_for_user(u)["access"] for u in users]
        barrier = threading.Barrier(len(users))

        def attempt_booking(access_token: str) -> int:
            close_old_connections()
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION=f"Bearer {access_token}")
                barrier.wait(timeout=10)
                resp = client.post(
                    f"/api/events/{event.id}/book",
                    {"tickets": 1},
                    format="json",
                )
                return resp.status_code
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=len(users)) as executor:
            statuses = list(executor.map(attempt_booking, tokens))

        event.refresh_from_db()
        assert statuses.count(status.HTTP_201_CREATED) == 3
        assert statuses.count(status.HTTP_400_BAD_REQUEST) == 7
        assert event.seats_available == 0
        assert Booking.objects.filter(event=event, status=Booking.Status.CONFIRMED).count() == 3

    def test_concurrent_cancellations_restore_seats_only_once(self):
        event = Event.objects.create(
            event_code="RACE-CANCEL-01",
            name="High Demand Tech Conf",
            venue="Convention Hall",
            category="conference",
            date_time=timezone.now() + timedelta(days=7),
            ticket_price=Decimal("1500.00"),
            seats_available=5,
        )
        user = User.objects.create_user(
            email="doublecancel@example.com",
            full_name="Double Cancel User",
            password="StrongPassword!123",
        )
        booking = Booking.objects.create(
            user=user,
            event=event,
            tickets=4,
            total_price=Decimal("6000.00"),
            status=Booking.Status.CONFIRMED,
        )
        access_token = generate_tokens_for_user(user)["access"]
        attempts = 5
        barrier = threading.Barrier(attempts)

        def attempt_cancel(_: int) -> int:
            close_old_connections()
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION=f"Bearer {access_token}")
                barrier.wait(timeout=10)
                resp = client.post(f"/api/bookings/{booking.id}/cancel")
                return resp.status_code
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=attempts) as executor:
            statuses = list(executor.map(attempt_cancel, range(attempts)))

        event.refresh_from_db()
        booking.refresh_from_db()
        assert statuses.count(status.HTTP_200_OK) == 1
        assert statuses.count(status.HTTP_400_BAD_REQUEST) == attempts - 1
        assert booking.status == Booking.Status.CANCELLED
        assert event.seats_available == 9  # 5 + 4 restored exactly once