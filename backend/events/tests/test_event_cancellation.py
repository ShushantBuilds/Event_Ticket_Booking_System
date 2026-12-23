from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework import status

from events.models import Booking, Event


def cancel_event_url(event_id) -> str:
    return f"/api/events/{event_id}/cancel"


@pytest.fixture
def active_event(db):
    return Event.objects.create(
        event_code="ORG-CAN-01",
        name="Outdoor Jazz Festival",
        venue="Central Park",
        category="concert",
        date_time=timezone.now() + timedelta(hours=1),  # inside user 2h cutoff!
        ticket_price=Decimal("1000.00"),
        seats_available=20,
    )


@pytest.mark.django_db
class TestSafeEventCancellation:
    def test_hard_delete_blocked_when_event_has_bookings(
        self, admin_client, regular_user, active_event
    ):
        Booking.objects.create(
            user=regular_user,
            event=active_event,
            tickets=2,
            total_price=Decimal("2000.00"),
            status=Booking.Status.CONFIRMED,
        )

        resp = admin_client.delete(f"/api/events/{active_event.id}")

        assert resp.status_code == status.HTTP_400_BAD_REQUEST
        assert "cancel" in resp.data["detail"].lower()
        assert Event.objects.filter(id=active_event.id).exists()
        assert Booking.objects.filter(event=active_event).count() == 1

    def test_cancel_event_queues_100_percent_refunds_for_all_confirmed_bookings(
        self, admin_client, user_client, regular_user, other_user, active_event
    ):
        b1 = Booking.objects.create(
            user=regular_user,
            event=active_event,
            tickets=2,
            total_price=Decimal("2000.00"),
            status=Booking.Status.CONFIRMED,
        )
        b2 = Booking.objects.create(
            user=other_user,
            event=active_event,
            tickets=1,
            total_price=Decimal("1000.00"),
            status=Booking.Status.CONFIRMED,
        )
        # Already-cancelled booking with prior partial refund must NOT be overwritten
        already_cancelled = Booking.objects.create(
            user=regular_user,
            event=active_event,
            tickets=1,
            total_price=Decimal("1000.00"),
            status=Booking.Status.CANCELLED,
            refund_percentage=Decimal("50.00"),
            refund_amount=Decimal("500.00"),
            cancellation_charge=Decimal("500.00"),
            refund_status=Booking.RefundStatus.PROCESSED,
            refund_reference="RFND-EXISTING01",
        )

        resp = admin_client.post(
            cancel_event_url(active_event.id),
            {"reason": "Heavy monsoon storm warning"},
            format="json",
        )

        assert resp.status_code == status.HTTP_200_OK
        assert resp.data["event"]["status"] == Event.Status.CANCELLED
        assert resp.data["event"]["seats_available"] == 0
        assert resp.data["affected_bookings"] == 2
        assert resp.data["refunds_queued"] == 2
        assert resp.data["refunds_released"] == 0
        assert resp.data["total_refund_amount"] == "3000.00"

        for b in (b1, b2):
            b.refresh_from_db()
            assert b.status == Booking.Status.CANCELLED
            assert b.refund_percentage == Decimal("100.00")
            assert b.refund_amount == b.total_price
            assert b.cancellation_charge == Decimal("0.00")
            assert b.refund_status == Booking.RefundStatus.PENDING
            assert "Heavy monsoon storm warning" in b.refund_reason

        already_cancelled.refresh_from_db()
        assert already_cancelled.refund_reference == "RFND-EXISTING01"
        assert already_cancelled.refund_amount == Decimal("500.00")

        # Event disappears from public catalog and blocks new bookings, edits, seat additions, check-in
        public_ids = [item["id"] for item in user_client.get("/api/events").data["results"]]
        assert str(active_event.id) not in public_ids

        admin_ids = [
            item["id"]
            for item in admin_client.get("/api/events", {"include_cancelled": "true"}).data["results"]
        ]
        assert str(active_event.id) in admin_ids

        assert (
            user_client.post(f"/api/events/{active_event.id}/book", {"tickets": 1}, format="json").status_code
            == status.HTTP_400_BAD_REQUEST
        )
        assert (
            admin_client.post(f"/api/events/{active_event.id}/add-seats", {"seats": 5}, format="json").status_code
            == status.HTTP_400_BAD_REQUEST
        )
        assert (
            admin_client.post("/api/admin/check-in", {"code": b1.pass_code}, format="json").status_code
            == status.HTTP_400_BAD_REQUEST
        )

    def test_cancel_event_with_auto_release_refunds_marks_all_processed_with_refs(
        self, admin_client, admin_user, regular_user, active_event
    ):
        booking = Booking.objects.create(
            user=regular_user,
            event=active_event,
            tickets=3,
            total_price=Decimal("3000.00"),
            status=Booking.Status.CONFIRMED,
        )

        resp = admin_client.post(
            cancel_event_url(active_event.id),
            {"reason": "Artist illness", "auto_release_refunds": True},
            format="json",
        )

        assert resp.status_code == status.HTTP_200_OK
        assert resp.data["refunds_queued"] == 0
        assert resp.data["refunds_released"] == 1
        assert resp.data["total_refund_amount"] == "3000.00"

        booking.refresh_from_db()
        assert booking.refund_status == Booking.RefundStatus.PROCESSED
        assert booking.refund_reference.startswith("RFND-")
        assert booking.refunded_by_id == admin_user.id
        assert booking.refunded_at is not None

    def test_regular_user_cannot_cancel_event_and_cannot_cancel_twice(
        self, user_client, admin_client, active_event
    ):
        assert (
            user_client.post(
                cancel_event_url(active_event.id), {"reason": "Not allowed"}, format="json"
            ).status_code
            == status.HTTP_403_FORBIDDEN
        )

        first = admin_client.post(
            cancel_event_url(active_event.id), {"reason": "Venue issue"}, format="json"
        )
        second = admin_client.post(
            cancel_event_url(active_event.id), {"reason": "Duplicate"}, format="json"
        )
        assert first.status_code == status.HTTP_200_OK
        assert second.status_code == status.HTTP_400_BAD_REQUEST