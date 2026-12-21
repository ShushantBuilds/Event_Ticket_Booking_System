from datetime import datetime, timedelta, timezone as dt_timezone
from decimal import Decimal
import uuid

import pytest
from django.utils import timezone
from rest_framework import status

from events.models import Booking, Event
from events.refunds import evaluate_cancellation


def book_url(event_id) -> str:
    return f"/api/events/{event_id}/book"


def add_seats_url(event_id) -> str:
    return f"/api/events/{event_id}/add-seats"


MY_BOOKINGS_URL = "/api/bookings/me"
ADMIN_CANCELLATIONS_URL = "/api/admin/cancellations"


def cancel_booking_url(booking_id) -> str:
    return f"/api/bookings/{booking_id}/cancel"


def release_refund_url(booking_id) -> str:
    return f"/api/admin/bookings/{booking_id}/release-refund"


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
        response = api_client.post(
            book_url(upcoming_event.id), {"tickets": 2}, format="json"
        )
        assert response.status_code == status.HTTP_401_UNAUTHORIZED

    def test_user_can_book_tickets_and_seats_decrement_with_price_snapshot(
        self, user_client, regular_user, upcoming_event
    ):
        response = user_client.post(
            book_url(upcoming_event.id), {"tickets": 3}, format="json"
        )

        assert response.status_code == status.HTTP_201_CREATED
        assert response.data["tickets"] == 3
        assert response.data["total_price"] == "7501.50"
        assert response.data["status"] == Booking.Status.CONFIRMED
        assert response.data["refund_status"] == Booking.RefundStatus.NONE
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
        response = user_client.post(
            book_url(upcoming_event.id), {"tickets": 11}, format="json"
        )

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert "tickets" in response.data
        upcoming_event.refresh_from_db()
        assert upcoming_event.seats_available == 10
        assert Booking.objects.count() == 0

    def test_booking_rejects_past_event(self, user_client, started_event):
        response = user_client.post(
            book_url(started_event.id), {"tickets": 1}, format="json"
        )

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
        item = response.data["results"][0]
        assert item["can_cancel"] is True
        assert item["cancellation_blocked_reason"] is None
        assert item["refund_preview"] is not None
        assert item["refund_preview"]["refund_amount"] == "5001.00"

    def test_my_bookings_rejects_invalid_tab_query_param(self, user_client):
        response = user_client.get(MY_BOOKINGS_URL, {"tab": "unknown"})
        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert "tab" in response.data

    def test_owner_can_cancel_confirmed_booking_restore_seats_and_queue_pending_refund(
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
        assert response.data["refund_preview"] is None
        assert response.data["refund_percentage"] == "100.00"
        assert response.data["refund_amount"] == "7501.50"
        assert response.data["cancellation_charge"] == "0.00"
        assert response.data["refund_status"] == Booking.RefundStatus.PENDING
        assert response.data["refund_reference"] == ""
        assert response.data["refunded_at"] is None
        assert response.data["cancelled_at"] is not None

        booking.refresh_from_db()
        upcoming_event.refresh_from_db()
        assert booking.status == Booking.Status.CANCELLED
        assert booking.refund_amount == Decimal("7501.50")
        assert booking.cancellation_charge == Decimal("0.00")
        assert booking.refund_status == Booking.RefundStatus.PENDING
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

        list_resp = user_client.get(MY_BOOKINGS_URL)
        item = list_resp.data["results"][0]
        assert item["can_cancel"] is False
        assert item["refund_preview"] is None
        assert "already started" in item["cancellation_blocked_reason"].lower()

        response = user_client.post(cancel_booking_url(booking.id))

        assert response.status_code == status.HTTP_400_BAD_REQUEST
        booking.refresh_from_db()
        started_event.refresh_from_db()
        assert booking.status == Booking.Status.CONFIRMED
        assert started_event.seats_available == 25

    @pytest.mark.parametrize(
        "hours_before,expected_pct,expected_refund,expected_charge,expected_status",
        [
            (200, "100.00", "1000.00", "0.00", Booking.RefundStatus.PENDING),       # >= 7 days -> 100%
            (72, "80.00", "800.00", "200.00", Booking.RefundStatus.PENDING),        # 48h–7d -> 80%
            (24, "50.00", "500.00", "500.00", Booking.RefundStatus.PENDING),        # 12h–48h -> 50%
            (6, "0.00", "0.00", "1000.00", Booking.RefundStatus.NOT_APPLICABLE),    # 2h–12h -> 0%
        ],
    )
    def test_cancel_applies_standard_refund_policy_after_grace_period(
        self,
        user_client,
        regular_user,
        hours_before,
        expected_pct,
        expected_refund,
        expected_charge,
        expected_status,
    ):
        event = Event.objects.create(
            event_code=f"POL-{hours_before}H",
            name="Policy Test Event",
            venue="Main Arena",
            category="concert",
            date_time=timezone.now() + timedelta(hours=hours_before),
            ticket_price=Decimal("500.00"),
            seats_available=8,
        )
        booking = Booking.objects.create(
            user=regular_user,
            event=event,
            tickets=2,
            total_price=Decimal("1000.00"),
            status=Booking.Status.CONFIRMED,
        )
        # Backdate booked_at past the 30-minute grace period
        Booking.objects.filter(id=booking.id).update(
            booked_at=timezone.now() - timedelta(hours=2)
        )

        # 1. Verify pre-cancellation preview matches policy
        list_resp = user_client.get(MY_BOOKINGS_URL)
        assert list_resp.status_code == status.HTTP_200_OK
        preview = list_resp.data["results"][0]["refund_preview"]
        assert preview["is_grace_period"] is False
        assert preview["refund_percentage"] == expected_pct
        assert preview["refund_amount"] == expected_refund
        assert preview["cancellation_charge"] == expected_charge

        # 2. Verify persisted refund after cancellation (awaiting admin release if > 0)
        cancel_resp = user_client.post(cancel_booking_url(booking.id))
        assert cancel_resp.status_code == status.HTTP_200_OK
        assert cancel_resp.data["status"] == Booking.Status.CANCELLED
        assert cancel_resp.data["refund_preview"] is None
        assert cancel_resp.data["refund_percentage"] == expected_pct
        assert cancel_resp.data["refund_amount"] == expected_refund
        assert cancel_resp.data["cancellation_charge"] == expected_charge
        assert cancel_resp.data["refund_status"] == expected_status
        assert cancel_resp.data["refund_reason"] != ""
        assert cancel_resp.data["refund_reference"] == ""

        event.refresh_from_db()
        assert event.seats_available == 10

    def test_cancel_within_30_minute_grace_period_overrides_non_refundable_window(
        self, user_client, regular_user
    ):
        # 10 hours before event would normally be 0%, but booking is brand-new (< 30 min)
        event = Event.objects.create(
            event_code="GRACE-01",
            name="Tomorrow Show",
            venue="City Theatre",
            category="theatre",
            date_time=timezone.now() + timedelta(hours=10),
            ticket_price=Decimal("800.00"),
            seats_available=10,
        )
        booking = Booking.objects.create(
            user=regular_user,
            event=event,
            tickets=1,
            total_price=Decimal("800.00"),
            status=Booking.Status.CONFIRMED,
        )

        list_resp = user_client.get(MY_BOOKINGS_URL)
        preview = list_resp.data["results"][0]["refund_preview"]
        assert preview["is_grace_period"] is True
        assert preview["refund_percentage"] == "100.00"
        assert preview["refund_amount"] == "800.00"
        assert preview["cancellation_charge"] == "0.00"

        cancel_resp = user_client.post(cancel_booking_url(booking.id))
        assert cancel_resp.status_code == status.HTTP_200_OK
        assert cancel_resp.data["refund_percentage"] == "100.00"
        assert cancel_resp.data["refund_amount"] == "800.00"
        assert cancel_resp.data["cancellation_charge"] == "0.00"
        assert cancel_resp.data["refund_status"] == Booking.RefundStatus.PENDING
        assert cancel_resp.data["refund_reference"] == ""
        assert "grace period" in cancel_resp.data["refund_reason"].lower()

        event.refresh_from_db()
        assert event.seats_available == 11

    def test_cancel_blocked_within_2_hour_cutoff_even_inside_grace_period(
        self, user_client, regular_user
    ):
        imminent_event = Event.objects.create(
            event_code="CUTOFF-01",
            name="Starting Soon Concert",
            venue="Metro Hall",
            category="concert",
            date_time=timezone.now() + timedelta(minutes=90),
            ticket_price=Decimal("600.00"),
            seats_available=15,
        )
        booking = Booking.objects.create(
            user=regular_user,
            event=imminent_event,
            tickets=2,
            total_price=Decimal("1200.00"),
            status=Booking.Status.CONFIRMED,
        )

        list_resp = user_client.get(MY_BOOKINGS_URL)
        item = list_resp.data["results"][0]
        assert item["can_cancel"] is False
        assert item["refund_preview"] is None
        assert "2 hours" in item["cancellation_blocked_reason"]

        cancel_resp = user_client.post(cancel_booking_url(booking.id))
        assert cancel_resp.status_code == status.HTTP_400_BAD_REQUEST
        booking.refresh_from_db()
        imminent_event.refresh_from_db()
        assert booking.status == Booking.Status.CONFIRMED
        assert imminent_event.seats_available == 15

    def test_cancel_rounding_preserves_total_price_invariant(
        self, user_client, regular_user
    ):
        event = Event.objects.create(
            event_code="ROUND-01",
            name="Odd Price Show",
            venue="Studio 4",
            category="theatre",
            date_time=timezone.now() + timedelta(hours=24),  # 50% tier
            ticket_price=Decimal("333.33"),
            seats_available=5,
        )
        booking = Booking.objects.create(
            user=regular_user,
            event=event,
            tickets=1,
            total_price=Decimal("333.33"),
            status=Booking.Status.CONFIRMED,
        )
        Booking.objects.filter(id=booking.id).update(
            booked_at=timezone.now() - timedelta(hours=1)
        )

        resp = user_client.post(cancel_booking_url(booking.id))
        assert resp.status_code == status.HTTP_200_OK
        refund = Decimal(resp.data["refund_amount"])
        charge = Decimal(resp.data["cancellation_charge"])
        assert refund == Decimal("166.67")
        assert charge == Decimal("166.66")
        assert refund + charge == Decimal("333.33")


@pytest.mark.django_db
class TestAdminRefundRelease:
    def test_admin_can_view_cancellations_and_release_refund_reflected_in_user_subtabs(
        self, user_client, admin_client, regular_user, admin_user, upcoming_event
    ):
        booking = Booking.objects.create(
            user=regular_user,
            event=upcoming_event,
            tickets=2,
            total_price=Decimal("5001.00"),
            status=Booking.Status.CONFIRMED,
        )

        # 1. User cancels -> refund enters PENDING
        cancel_resp = user_client.post(cancel_booking_url(booking.id))
        assert cancel_resp.status_code == status.HTTP_200_OK
        assert cancel_resp.data["refund_status"] == Booking.RefundStatus.PENDING
        assert cancel_resp.data["refund_reference"] == ""

        # 2. User subtabs reflect pending refund accurately
        assert (
            user_client.get(MY_BOOKINGS_URL, {"tab": "confirmed"}).data["results"]
            == []
        )
        cancelled_tab = user_client.get(
            MY_BOOKINGS_URL, {"tab": "cancelled"}
        ).data["results"]
        assert len(cancelled_tab) == 1
        assert cancelled_tab[0]["id"] == str(booking.id)
        assert cancelled_tab[0]["refund_status"] == Booking.RefundStatus.PENDING

        refunds_before = user_client.get(
            MY_BOOKINGS_URL, {"tab": "refunds"}
        ).data["results"]
        assert len(refunds_before) == 1
        assert refunds_before[0]["refund_status"] == Booking.RefundStatus.PENDING

        # 3. Admin views pending cancellations
        admin_list = admin_client.get(
            ADMIN_CANCELLATIONS_URL, {"refund_status": "pending"}
        )
        assert admin_list.status_code == status.HTTP_200_OK
        assert len(admin_list.data["results"]) == 1
        assert admin_list.data["results"][0]["customer"]["email"] == regular_user.email

        # 4. Admin releases the refund with a note
        release_resp = admin_client.post(
            release_refund_url(booking.id),
            {"note": "Credited via bank transfer"},
            format="json",
        )
        assert release_resp.status_code == status.HTTP_200_OK
        assert release_resp.data["refund_status"] == Booking.RefundStatus.PROCESSED
        assert release_resp.data["refund_reference"].startswith("RFND-")
        assert release_resp.data["refunded_at"] is not None
        assert release_resp.data["refunded_by_name"] == admin_user.full_name
        assert release_resp.data["refund_note"] == "Credited via bank transfer"

        # 5. User sees released refund in ?tab=refunds
        refunds_after = user_client.get(
            MY_BOOKINGS_URL, {"tab": "refunds"}
        ).data["results"]
        assert len(refunds_after) == 1
        assert refunds_after[0]["refund_status"] == Booking.RefundStatus.PROCESSED
        assert (
            refunds_after[0]["refund_reference"]
            == release_resp.data["refund_reference"]
        )
        assert refunds_after[0]["refunded_at"] is not None
        assert refunds_after[0]["refund_note"] == "Credited via bank transfer"

    def test_regular_user_cannot_view_cancellations_or_release_refunds(
        self, user_client, regular_user, upcoming_event
    ):
        booking = Booking.objects.create(
            user=regular_user,
            event=upcoming_event,
            tickets=1,
            total_price=Decimal("2500.50"),
            status=Booking.Status.CONFIRMED,
        )
        user_client.post(cancel_booking_url(booking.id))

        assert (
            user_client.get(ADMIN_CANCELLATIONS_URL).status_code
            == status.HTTP_403_FORBIDDEN
        )
        assert (
            user_client.post(release_refund_url(booking.id)).status_code
            == status.HTTP_403_FORBIDDEN
        )

    def test_admin_cancellations_rejects_invalid_refund_status_filter(
        self, admin_client
    ):
        resp = admin_client.get(ADMIN_CANCELLATIONS_URL, {"refund_status": "bogus"})
        assert resp.status_code == status.HTTP_400_BAD_REQUEST
        assert "refund_status" in resp.data

    def test_admin_cannot_release_confirmed_duplicate_or_non_refundable_bookings(
        self, user_client, admin_client, regular_user, upcoming_event
    ):
        # Cannot release a confirmed (non-cancelled) booking
        active_booking = Booking.objects.create(
            user=regular_user,
            event=upcoming_event,
            tickets=1,
            total_price=Decimal("2500.50"),
            status=Booking.Status.CONFIRMED,
        )
        assert (
            admin_client.post(release_refund_url(active_booking.id)).status_code
            == status.HTTP_400_BAD_REQUEST
        )

        # Cancel it, release once, then reject duplicate release
        user_client.post(cancel_booking_url(active_booking.id))
        first = admin_client.post(release_refund_url(active_booking.id))
        second = admin_client.post(release_refund_url(active_booking.id))
        assert first.status_code == status.HTTP_200_OK
        assert second.status_code == status.HTTP_400_BAD_REQUEST

        # Non-refundable (0% tier) booking is excluded from ?tab=refunds and cannot be released
        late_event = Event.objects.create(
            event_code="LATE-NORFD-01",
            name="Tonight Show",
            venue="City Hall",
            category="theatre",
            date_time=timezone.now() + timedelta(hours=6),
            ticket_price=Decimal("500.00"),
            seats_available=10,
        )
        late_booking = Booking.objects.create(
            user=regular_user,
            event=late_event,
            tickets=1,
            total_price=Decimal("500.00"),
            status=Booking.Status.CONFIRMED,
        )
        Booking.objects.filter(id=late_booking.id).update(
            booked_at=timezone.now() - timedelta(hours=2)
        )
        user_client.post(cancel_booking_url(late_booking.id))

        refund_ids = [
            item["id"]
            for item in user_client.get(MY_BOOKINGS_URL, {"tab": "refunds"}).data[
                "results"
            ]
        ]
        assert str(late_booking.id) not in refund_ids
        assert (
            admin_client.post(release_refund_url(late_booking.id)).status_code
            == status.HTTP_400_BAD_REQUEST
        )

    def test_release_refund_for_nonexistent_booking_returns_404(self, admin_client):
        resp = admin_client.post(release_refund_url(uuid.uuid4()))
        assert resp.status_code == status.HTTP_404_NOT_FOUND


class TestRefundPolicyBoundaries:
    """Deterministic unit tests for exact threshold boundaries (no DB needed)."""

    NOW = datetime(2027, 6, 15, 12, 0, 0, tzinfo=dt_timezone.utc)

    @pytest.mark.parametrize(
        "time_until_event,minutes_since_booking,expected_cancellable,expected_pct,expected_grace",
        [
            # Cutoff & started boundaries
            (timedelta(seconds=0), 5, False, Decimal("0.00"), False),
            (timedelta(hours=1, minutes=59, seconds=59), 5, False, Decimal("0.00"), False),
            # Exact 2h cutoff + inside vs outside 30-min grace period
            (timedelta(hours=2), 30, True, Decimal("100.00"), True),
            (timedelta(hours=2), 31, True, Decimal("0.00"), False),
            # Exact 12h boundary (outside grace period)
            (timedelta(hours=11, minutes=59, seconds=59), 60, True, Decimal("0.00"), False),
            (timedelta(hours=12), 60, True, Decimal("50.00"), False),
            # Exact 48h boundary
            (timedelta(hours=47, minutes=59, seconds=59), 60, True, Decimal("50.00"), False),
            (timedelta(hours=48), 60, True, Decimal("80.00"), False),
            # Exact 7-day boundary
            (timedelta(days=6, hours=23, minutes=59, seconds=59), 60, True, Decimal("80.00"), False),
            (timedelta(days=7), 60, True, Decimal("100.00"), False),
        ],
    )
    def test_exact_policy_boundaries(
        self,
        time_until_event,
        minutes_since_booking,
        expected_cancellable,
        expected_pct,
        expected_grace,
    ):
        quote = evaluate_cancellation(
            total_price=Decimal("1000.00"),
            event_start=self.NOW + time_until_event,
            booked_at=self.NOW - timedelta(minutes=minutes_since_booking),
            now=self.NOW,
        )

        assert quote.is_cancellable is expected_cancellable
        assert quote.refund_percentage == expected_pct
        assert quote.is_grace_period is expected_grace
        assert quote.refund_amount + quote.cancellation_charge == Decimal("1000.00")