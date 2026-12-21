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

VERIFY_URL = "/api/admin/check-in/verify"
CHECK_IN_URL = "/api/admin/check-in"
CHECK_INS_LOG_URL = "/api/admin/check-ins"


@pytest.fixture
def concert_event(db):
    return Event.objects.create(
        event_code="PASS-2027-01",
        name="Sunburn Arena",
        venue="Jio World Garden",
        category="concert",
        date_time=timezone.now() + timedelta(days=5),
        ticket_price=Decimal("1500.00"),
        seats_available=20,
    )


@pytest.mark.django_db
class TestETicketAndGateCheckIn:
    def test_booking_generates_pass_code_and_signed_qr_payload(
        self, user_client, concert_event
    ):
        resp = user_client.post(
            f"/api/events/{concert_event.id}/book", {"tickets": 2}, format="json"
        )

        assert resp.status_code == status.HTTP_201_CREATED
        assert resp.data["pass_code"].startswith("EP-")
        assert resp.data["qr_payload"].startswith("EPQR:")
        assert resp.data["is_checked_in"] is False
        assert resp.data["checked_in_at"] is None

    def test_admin_can_verify_and_check_in_via_signed_qr_and_blocks_reentry_and_cancel(
        self, user_client, admin_client, admin_user, concert_event
    ):
        book_resp = user_client.post(
            f"/api/events/{concert_event.id}/book", {"tickets": 2}, format="json"
        )
        booking_id = book_resp.data["id"]
        qr_payload = book_resp.data["qr_payload"]
        pass_code = book_resp.data["pass_code"]

        # 1. Dry-run verify reports valid
        verify_resp = admin_client.get(VERIFY_URL, {"code": qr_payload})
        assert verify_resp.status_code == status.HTTP_200_OK
        assert verify_resp.data["validity"] == "valid"
        assert verify_resp.data["can_check_in"] is True

        # 2. Check in using the signed QR payload
        check_in_resp = admin_client.post(
            CHECK_IN_URL, {"code": qr_payload}, format="json"
        )
        assert check_in_resp.status_code == status.HTTP_200_OK
        assert check_in_resp.data["is_checked_in"] is True
        assert check_in_resp.data["checked_in_at"] is not None
        assert check_in_resp.data["checked_in_by_name"] == admin_user.full_name

        # 3. Second scan (even with manual pass_code) is rejected
        dup_resp = admin_client.post(
            CHECK_IN_URL, {"code": pass_code}, format="json"
        )
        assert dup_resp.status_code == status.HTTP_400_BAD_REQUEST

        # 4. Appears in recent check-ins log
        log_resp = admin_client.get(
            CHECK_INS_LOG_URL, {"event_id": str(concert_event.id)}
        )
        assert log_resp.status_code == status.HTTP_200_OK
        assert [item["id"] for item in log_resp.data["results"]] == [booking_id]

        # 5. User can no longer cancel after check-in (anti-fraud guard)
        my_resp = user_client.get("/api/bookings/me", {"tab": "confirmed"})
        item = my_resp.data["results"][0]
        assert item["is_checked_in"] is True
        assert item["can_cancel"] is False
        assert "checked-in" in item["cancellation_blocked_reason"].lower()

        cancel_resp = user_client.post(f"/api/bookings/{booking_id}/cancel")
        assert cancel_resp.status_code == status.HTTP_400_BAD_REQUEST

    def test_tampered_qr_signature_is_rejected(
        self, user_client, admin_client, concert_event
    ):
        book_resp = user_client.post(
            f"/api/events/{concert_event.id}/book", {"tickets": 1}, format="json"
        )
        tampered = book_resp.data["qr_payload"][:-4] + "ZZZZ"

        verify_resp = admin_client.get(VERIFY_URL, {"code": tampered})
        check_in_resp = admin_client.post(
            CHECK_IN_URL, {"code": tampered}, format="json"
        )

        assert verify_resp.status_code == status.HTTP_400_BAD_REQUEST
        assert check_in_resp.status_code == status.HTTP_400_BAD_REQUEST

    def test_cancelled_booking_cannot_be_checked_in_and_hides_qr_payload(
        self, user_client, admin_client, concert_event
    ):
        book_resp = user_client.post(
            f"/api/events/{concert_event.id}/book", {"tickets": 1}, format="json"
        )
        booking_id = book_resp.data["id"]
        pass_code = book_resp.data["pass_code"]

        cancel_resp = user_client.post(f"/api/bookings/{booking_id}/cancel")
        assert cancel_resp.status_code == status.HTTP_200_OK
        assert cancel_resp.data["qr_payload"] is None

        verify_resp = admin_client.get(VERIFY_URL, {"code": pass_code})
        assert verify_resp.status_code == status.HTTP_200_OK
        assert verify_resp.data["validity"] == "cancelled"
        assert verify_resp.data["can_check_in"] is False

        check_in_resp = admin_client.post(
            CHECK_IN_URL, {"code": pass_code}, format="json"
        )
        assert check_in_resp.status_code == status.HTTP_400_BAD_REQUEST

    def test_regular_user_cannot_access_check_in_endpoints(
        self, user_client, concert_event
    ):
        book_resp = user_client.post(
            f"/api/events/{concert_event.id}/book", {"tickets": 1}, format="json"
        )
        pass_code = book_resp.data["pass_code"]

        assert (
            user_client.get(VERIFY_URL, {"code": pass_code}).status_code
            == status.HTTP_403_FORBIDDEN
        )
        assert (
            user_client.post(
                CHECK_IN_URL, {"code": pass_code}, format="json"
            ).status_code
            == status.HTTP_403_FORBIDDEN
        )
        assert (
            user_client.get(CHECK_INS_LOG_URL).status_code
            == status.HTTP_403_FORBIDDEN
        )


@pytest.mark.django_db(transaction=True)
class TestConcurrentCheckIn:
    def test_simultaneous_gate_scans_admit_only_once(self):
        event = Event.objects.create(
            event_code="RACE-GATE-01",
            name="Gate Contention Concert",
            venue="Main Arena",
            category="concert",
            date_time=timezone.now() + timedelta(days=3),
            ticket_price=Decimal("1000.00"),
            seats_available=10,
        )
        attendee = User.objects.create_user(
            email="attendee@example.com",
            full_name="Attendee One",
            password="StrongPassword!123",
            role=User.Role.USER,
        )
        admin = User.objects.create_user(
            email="gateadmin@example.com",
            full_name="Gate Admin",
            password="StrongPassword!123",
            role=User.Role.ADMIN,
        )
        booking = Booking.objects.create(
            user=attendee,
            event=event,
            tickets=2,
            total_price=Decimal("2000.00"),
            status=Booking.Status.CONFIRMED,
        )
        admin_token = generate_tokens_for_user(admin)["access"]
        scanners = 5
        barrier = threading.Barrier(scanners)

        def scan(_: int) -> int:
            close_old_connections()
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION=f"Bearer {admin_token}")
                barrier.wait(timeout=10)
                resp = client.post(
                    CHECK_IN_URL, {"code": booking.pass_code}, format="json"
                )
                return resp.status_code
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=scanners) as executor:
            statuses = list(executor.map(scan, range(scanners)))

        booking.refresh_from_db()
        assert statuses.count(status.HTTP_200_OK) == 1
        assert statuses.count(status.HTTP_400_BAD_REQUEST) == scanners - 1
        assert booking.checked_in_at is not None