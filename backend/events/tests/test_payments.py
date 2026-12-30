from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
import threading

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.db import close_old_connections, connections
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from accounts.services import generate_tokens_for_user
from events.models import Booking, Event, PaymentTransaction, PromoCode

User = get_user_model()


def hold_url(event_id) -> str:
    return f"/api/events/{event_id}/checkout/hold"


def confirm_payment_url(booking_id) -> str:
    return f"/api/payments/{booking_id}/confirm"


def release_hold_url(booking_id) -> str:
    return f"/api/payments/{booking_id}/release-hold"


@pytest.fixture
def concert_event(db):
    return Event.objects.create(
        event_code="PAY-2027-01",
        name="Arijit Singh Live",
        venue="DY Patil Stadium",
        category="concert",
        date_time=timezone.now() + timedelta(days=8),
        ticket_price=Decimal("1000.00"),
        seats_available=10,
    )


@pytest.mark.django_db
class TestSeatHoldAndDummyPaymentGateway:
    def test_two_phase_checkout_hold_decline_retry_and_upi_capture(
        self, user_client, concert_event
    ):
        # 1. Create 10-minute seat hold
        hold_resp = user_client.post(
            hold_url(concert_event.id),
            {"tickets": 2},
            format="json",
            HTTP_IDEMPOTENCY_KEY="hold-key-1",
        )
        assert hold_resp.status_code == status.HTTP_201_CREATED
        assert hold_resp["X-Idempotency-Replayed"] == "false"

        booking_data = hold_resp.data["booking"]
        payment_data = hold_resp.data["payment"]
        booking_id = booking_data["id"]

        assert booking_data["status"] == Booking.Status.PENDING_PAYMENT
        assert booking_data["hold_expires_at"] is not None
        assert booking_data["qr_payload"] is None  # no e-ticket until paid!
        assert payment_data["gateway_order_id"].startswith("ORD-")
        assert payment_data["status"] == PaymentTransaction.Status.INITIATED

        concert_event.refresh_from_db()
        assert concert_event.seats_available == 8

        # 2. Simulated bank decline -> 402, hold stays alive for retry
        decline_resp = user_client.post(
            confirm_payment_url(booking_id),
            {"method": "card", "outcome": "decline", "card_last4": "4242"},
            format="json",
            HTTP_IDEMPOTENCY_KEY="pay-attempt-1",
        )
        assert decline_resp.status_code == status.HTTP_402_PAYMENT_REQUIRED
        assert decline_resp.data["succeeded"] is False
        assert decline_resp.data["payment"]["status"] == PaymentTransaction.Status.FAILED
        assert decline_resp.data["booking"]["status"] == Booking.Status.PENDING_PAYMENT

        # 3. Retry with UPI success -> 200, confirmed + PAY ref + QR payload issued
        pay_resp = user_client.post(
            confirm_payment_url(booking_id),
            {"method": "upi", "outcome": "success", "upi_id": "shushant@okaxis"},
            format="json",
            HTTP_IDEMPOTENCY_KEY="pay-attempt-2",
        )
        assert pay_resp.status_code == status.HTTP_200_OK
        assert pay_resp.data["succeeded"] is True
        assert pay_resp.data["booking"]["status"] == Booking.Status.CONFIRMED
        assert pay_resp.data["booking"]["hold_expires_at"] is None
        assert pay_resp.data["booking"]["qr_payload"].startswith("EPQR:")
        assert pay_resp.data["payment"]["status"] == PaymentTransaction.Status.CAPTURED
        assert pay_resp.data["payment"]["gateway_payment_id"].startswith("PAY-")
        assert "shushant@okaxis" in pay_resp.data["payment"]["payment_details"]

    def test_expired_hold_reclaims_seats_and_promo_redemption_for_next_buyer(
        self, user_client, other_user_client, concert_event
    ):
        concert_event.seats_available = 2
        concert_event.save()
        promo = PromoCode.objects.create(
            code="SOLO50",
            discount_type=PromoCode.DiscountType.PERCENTAGE,
            discount_value=Decimal("50.00"),
            max_redemptions=1,
            per_user_limit=1,
        )

        hold_resp = user_client.post(
            hold_url(concert_event.id),
            {"tickets": 2, "promo_code": "SOLO50"},
            format="json",
        )
        assert hold_resp.status_code == status.HTTP_201_CREATED
        booking_id = hold_resp.data["booking"]["id"]

        concert_event.refresh_from_db()
        promo.refresh_from_db()
        assert concert_event.seats_available == 0
        assert promo.redemptions_count == 1

        # Simulate 10-minute timer elapsing
        Booking.objects.filter(id=booking_id).update(
            hold_expires_at=timezone.now() - timedelta(seconds=5)
        )

        # Second buyer automatically reclaims the expired hold & promo slot
        other_hold = other_user_client.post(
            hold_url(concert_event.id),
            {"tickets": 2, "promo_code": "SOLO50"},
            format="json",
        )
        assert other_hold.status_code == status.HTTP_201_CREATED
        assert other_hold.data["booking"]["total_price"] == "1000.00"

        first_booking = Booking.objects.get(id=booking_id)
        assert first_booking.status == Booking.Status.EXPIRED

        # First buyer trying to pay late is rejected cleanly
        late_pay = user_client.post(
            confirm_payment_url(booking_id),
            {"method": "upi", "outcome": "success"},
            format="json",
        )
        assert late_pay.status_code == status.HTTP_400_BAD_REQUEST

    def test_manual_release_hold_and_management_command_restore_inventory(
        self, user_client, concert_event
    ):
        h1 = user_client.post(hold_url(concert_event.id), {"tickets": 3}, format="json")
        h2 = user_client.post(hold_url(concert_event.id), {"tickets": 2}, format="json")
        assert h1.status_code == status.HTTP_201_CREATED
        assert h2.status_code == status.HTTP_201_CREATED

        concert_event.refresh_from_db()
        assert concert_event.seats_available == 5

        # Manual release of hold 1
        rel_resp = user_client.post(release_hold_url(h1.data["booking"]["id"]))
        assert rel_resp.status_code == status.HTTP_200_OK
        assert rel_resp.data["status"] == Booking.Status.EXPIRED

        concert_event.refresh_from_db()
        assert concert_event.seats_available == 8

        # Expire hold 2 via management command
        Booking.objects.filter(id=h2.data["booking"]["id"]).update(
            hold_expires_at=timezone.now() - timedelta(minutes=1)
        )
        call_command("release_expired_holds")

        concert_event.refresh_from_db()
        assert concert_event.seats_available == 10

    def test_hundred_percent_promo_skips_payment_and_confirms_immediately(
        self, user_client, concert_event
    ):
        PromoCode.objects.create(
            code="FREE100",
            discount_type=PromoCode.DiscountType.PERCENTAGE,
            discount_value=Decimal("100.00"),
        )

        resp = user_client.post(
            hold_url(concert_event.id),
            {"tickets": 2, "promo_code": "FREE100"},
            format="json",
        )
        assert resp.status_code == status.HTTP_201_CREATED
        assert resp.data["booking"]["status"] == Booking.Status.CONFIRMED
        assert resp.data["booking"]["total_price"] == "0.00"
        assert resp.data["booking"]["qr_payload"].startswith("EPQR:")
        assert resp.data["payment"]["method"] == PaymentTransaction.Method.FREE
        assert resp.data["payment"]["status"] == PaymentTransaction.Status.CAPTURED

    def test_idempotency_key_replays_exact_response_and_rejects_mismatched_payload(
        self, user_client, concert_event
    ):
        first = user_client.post(
            hold_url(concert_event.id),
            {"tickets": 2},
            format="json",
            HTTP_IDEMPOTENCY_KEY="idem-replay-001",
        )
        second = user_client.post(
            hold_url(concert_event.id),
            {"tickets": 2},
            format="json",
            HTTP_IDEMPOTENCY_KEY="idem-replay-001",
        )
        assert first.status_code == status.HTTP_201_CREATED
        assert first["X-Idempotency-Replayed"] == "false"
        assert second.status_code == status.HTTP_201_CREATED
        assert second["X-Idempotency-Replayed"] == "true"
        assert second.data["booking"]["id"] == first.data["booking"]["id"]

        # Seats decremented only ONCE
        concert_event.refresh_from_db()
        assert concert_event.seats_available == 8

        # Same key with different ticket count -> 409 Conflict
        conflict = user_client.post(
            hold_url(concert_event.id),
            {"tickets": 4},
            format="json",
            HTTP_IDEMPOTENCY_KEY="idem-replay-001",
        )
        assert conflict.status_code == status.HTTP_409_CONFLICT


@pytest.mark.django_db(transaction=True)
class TestConcurrentHoldAndIdempotency:
    def test_simultaneous_retries_with_same_idempotency_key_create_only_one_hold(self):
        event = Event.objects.create(
            event_code="RACE-IDEM-01",
            name="Retry Storm Show",
            venue="Main Arena",
            category="concert",
            date_time=timezone.now() + timedelta(days=5),
            ticket_price=Decimal("500.00"),
            seats_available=20,
        )
        buyer = User.objects.create_user(
            email="retry_buyer@example.com",
            full_name="Retry Buyer",
            password="StrongPassword!123",
            role=User.Role.USER,
        )
        token = generate_tokens_for_user(buyer)["access"]
        workers = 6
        barrier = threading.Barrier(workers)

        def send_retry(_: int):
            close_old_connections()
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
                barrier.wait(timeout=10)
                resp = client.post(
                    hold_url(event.id),
                    {"tickets": 2},
                    format="json",
                    HTTP_IDEMPOTENCY_KEY="same-network-retry-key",
                )
                return resp.status_code, resp.data["booking"]["id"]
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=workers) as executor:
            results = list(executor.map(send_retry, range(workers)))

        event.refresh_from_db()
        statuses = [code for code, _ in results]
        booking_ids = {bid for _, bid in results}

        assert all(code == status.HTTP_201_CREATED for code in statuses)
        assert len(booking_ids) == 1  # Every retry received the EXACT same booking
        assert Booking.objects.filter(event=event).count() == 1
        assert event.seats_available == 18