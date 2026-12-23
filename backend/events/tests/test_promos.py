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
from events.models import Booking, Event, PromoCode

User = get_user_model()

ADMIN_PROMOS_URL = "/api/admin/promos"


def promo_detail_url(promo_id) -> str:
    return f"/api/admin/promos/{promo_id}"


def promo_preview_url(event_id) -> str:
    return f"/api/events/{event_id}/promo-preview"


def book_url(event_id) -> str:
    return f"/api/events/{event_id}/book"


@pytest.fixture
def promo_event(db):
    return Event.objects.create(
        event_code="PROMO-EV-01",
        name="Indie Music Fest",
        venue="JLN Stadium",
        category="concert",
        date_time=timezone.now() + timedelta(days=10),
        ticket_price=Decimal("1000.00"),
        seats_available=50,
    )


@pytest.mark.django_db
class TestPromoCodes:
    def test_percentage_promo_with_cap_preview_booking_and_discounted_refund(
        self, user_client, regular_user, promo_event
    ):
        promo = PromoCode.objects.create(
            code="EARLY25",
            description="25% off up to 400",
            discount_type=PromoCode.DiscountType.PERCENTAGE,
            discount_value=Decimal("25.00"),
            max_discount_amount=Decimal("400.00"),
            min_tickets=2,
            max_redemptions=10,
            per_user_limit=1,
        )

        # 2 tickets = ₹2000; 25% = ₹500 -> capped at ₹400 -> final ₹1600
        preview_resp = user_client.post(
            promo_preview_url(promo_event.id),
            {"tickets": 2, "promo_code": "early25"},
            format="json",
        )
        assert preview_resp.status_code == status.HTTP_200_OK
        assert preview_resp.data["subtotal_price"] == "2000.00"
        assert preview_resp.data["discount_amount"] == "400.00"
        assert preview_resp.data["total_price"] == "1600.00"

        # Confirm booking with promo code
        book_resp = user_client.post(
            book_url(promo_event.id),
            {"tickets": 2, "promo_code": "early25"},
            format="json",
        )
        assert book_resp.status_code == status.HTTP_201_CREATED
        assert book_resp.data["subtotal_price"] == "2000.00"
        assert book_resp.data["discount_amount"] == "400.00"
        assert book_resp.data["total_price"] == "1600.00"
        assert book_resp.data["promo_code_snapshot"] == "EARLY25"

        promo.refresh_from_db()
        assert promo.redemptions_count == 1

        # Per-user limit blocks second booking by the same user
        second_resp = user_client.post(
            book_url(promo_event.id),
            {"tickets": 2, "promo_code": "EARLY25"},
            format="json",
        )
        assert second_resp.status_code == status.HTTP_400_BAD_REQUEST
        assert "promo_code" in second_resp.data

        # Cancelling refunds net total_price (₹1600), NEVER pre-discount subtotal (₹2000)
        cancel_resp = user_client.post(f"/api/bookings/{book_resp.data['id']}/cancel")
        assert cancel_resp.status_code == status.HTTP_200_OK
        assert cancel_resp.data["refund_amount"] == "1600.00"

    def test_fixed_promo_clamps_to_zero_and_enforces_event_scope_and_expiry(
        self, user_client, promo_event
    ):
        other_event = Event.objects.create(
            event_code="PROMO-EV-02",
            name="Other Show",
            venue="Town Hall",
            category="theatre",
            date_time=timezone.now() + timedelta(days=5),
            ticket_price=Decimal("300.00"),
            seats_available=20,
        )
        PromoCode.objects.create(
            code="FREE500",
            discount_type=PromoCode.DiscountType.FIXED,
            discount_value=Decimal("500.00"),
            event=other_event,
        )
        PromoCode.objects.create(
            code="EXPIRED10",
            discount_type=PromoCode.DiscountType.PERCENTAGE,
            discount_value=Decimal("10.00"),
            valid_until=timezone.now() - timedelta(minutes=5),
        )

        # Event-scoped promo rejected on wrong event
        wrong_ev = user_client.post(
            book_url(promo_event.id),
            {"tickets": 1, "promo_code": "FREE500"},
            format="json",
        )
        assert wrong_ev.status_code == status.HTTP_400_BAD_REQUEST

        # Expired promo rejected
        expired = user_client.post(
            book_url(promo_event.id),
            {"tickets": 1, "promo_code": "EXPIRED10"},
            format="json",
        )
        assert expired.status_code == status.HTTP_400_BAD_REQUEST

        # Fixed ₹500 off ₹300 clamps to ₹0.00 total
        free_resp = user_client.post(
            book_url(other_event.id),
            {"tickets": 1, "promo_code": "FREE500"},
            format="json",
        )
        assert free_resp.status_code == status.HTTP_201_CREATED
        assert free_resp.data["subtotal_price"] == "300.00"
        assert free_resp.data["discount_amount"] == "300.00"
        assert free_resp.data["total_price"] == "0.00"

    def test_admin_promo_crud_rbac_and_delete_guard_after_redemption(
        self, admin_client, user_client, promo_event
    ):
        # Regular user blocked
        assert (
            user_client.get(ADMIN_PROMOS_URL).status_code == status.HTTP_403_FORBIDDEN
        )

        create_resp = admin_client.post(
            ADMIN_PROMOS_URL,
            {
                "code": "flash15",
                "discount_type": "percentage",
                "discount_value": "15.00",
                "max_redemptions": 5,
            },
            format="json",
        )
        assert create_resp.status_code == status.HTTP_201_CREATED
        assert create_resp.data["code"] == "FLASH15"
        promo_id = create_resp.data["id"]

        # Redeem once
        book_resp = user_client.post(
            book_url(promo_event.id),
            {"tickets": 1, "promo_code": "FLASH15"},
            format="json",
        )
        assert book_resp.status_code == status.HTTP_201_CREATED

        # Hard delete blocked once redeemed
        del_resp = admin_client.delete(promo_detail_url(promo_id))
        assert del_resp.status_code == status.HTTP_400_BAD_REQUEST

        # Pausing via PATCH works and blocks future redemptions
        patch_resp = admin_client.patch(
            promo_detail_url(promo_id), {"is_active": False}, format="json"
        )
        assert patch_resp.status_code == status.HTTP_200_OK
        assert patch_resp.data["is_active"] is False


@pytest.mark.django_db(transaction=True)
class TestConcurrentPromoRedemption:
    def test_simultaneous_bookings_never_exceed_promo_max_redemptions(self):
        event = Event.objects.create(
            event_code="RACE-PROMO-01",
            name="Flash Sale Concert",
            venue="Main Arena",
            category="concert",
            date_time=timezone.now() + timedelta(days=5),
            ticket_price=Decimal("1000.00"),
            seats_available=50,
        )
        promo = PromoCode.objects.create(
            code="FLASH3",
            discount_type=PromoCode.DiscountType.PERCENTAGE,
            discount_value=Decimal("50.00"),
            max_redemptions=3,
            per_user_limit=1,
        )

        racers = 8
        tokens = []
        for idx in range(racers):
            u = User.objects.create_user(
                email=f"promo_racer_{idx}@example.com",
                full_name=f"Racer {idx}",
                password="StrongPassword!123",
                role=User.Role.USER,
            )
            tokens.append(generate_tokens_for_user(u)["access"])

        barrier = threading.Barrier(racers)

        def attempt_booking(token: str) -> int:
            close_old_connections()
            try:
                client = APIClient()
                client.credentials(HTTP_AUTHORIZATION=f"Bearer {token}")
                barrier.wait(timeout=10)
                resp = client.post(
                    book_url(event.id),
                    {"tickets": 1, "promo_code": "FLASH3"},
                    format="json",
                )
                return resp.status_code
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=racers) as executor:
            statuses = list(executor.map(attempt_booking, tokens))

        promo.refresh_from_db()
        event.refresh_from_db()
        assert statuses.count(status.HTTP_201_CREATED) == 3
        assert statuses.count(status.HTTP_400_BAD_REQUEST) == racers - 3
        assert promo.redemptions_count == 3
        assert Booking.objects.filter(promo_code=promo).count() == 3
        assert event.seats_available == 47