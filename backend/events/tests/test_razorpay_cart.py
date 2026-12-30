from datetime import timedelta
from decimal import Decimal
import hashlib
import hmac
import json
from unittest.mock import MagicMock, patch

import pytest
from django.utils import timezone
from rest_framework import status

from events.models import Booking, CartItem, CheckoutOrder, Event, PromoCode, RazorpayWebhookEvent


@pytest.fixture
def two_events(db):
    e1 = Event.objects.create(
        event_code="RZP-EV-01",
        name="Indie Rock Night",
        venue="Mumbai",
        category="concert",
        date_time=timezone.now() + timedelta(days=5),
        ticket_price=Decimal("1000.00"),
        seats_available=20,
    )
    e2 = Event.objects.create(
        event_code="RZP-EV-02",
        name="Standup Special",
        venue="Pune",
        category="theatre",
        date_time=timezone.now() + timedelta(days=6),
        ticket_price=Decimal("500.00"),
        seats_available=15,
    )
    return e1, e2


def _sign_payment(order_id: str, payment_id: str, secret: str) -> str:
    msg = f"{order_id}|{payment_id}".encode("utf-8")
    return hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()


def _sign_webhook(raw_body: bytes, secret: str) -> str:
    return hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()


@pytest.mark.django_db
class TestCartAndRazorpayWebhookFlow:
    def test_cart_crud_checkout_order_and_signature_verification(
        self, settings, user_client, two_events
    ):
        settings.RAZORPAY_KEY_ID = "rzp_test_demo123"
        settings.RAZORPAY_KEY_SECRET = "test_secret_abc"
        e1, e2 = two_events

        PromoCode.objects.create(
            code="CART10",
            discount_type=PromoCode.DiscountType.PERCENTAGE,
            discount_value=Decimal("10.00"),
        )

        # 1. Add two events to persistent cart
        r1 = user_client.post("/api/cart/items", {"event_id": str(e1.id), "tickets": 2}, format="json")
        r2 = user_client.post("/api/cart/items", {"event_id": str(e2.id), "tickets": 1}, format="json")
        assert r1.status_code == status.HTTP_201_CREATED
        assert r2.status_code == status.HTTP_201_CREATED
        assert r2.data["item_count"] == 2
        assert r2.data["total_tickets"] == 3
        assert r2.data["subtotal_price"] == "2500.00"

        # 2. Preview cart promo (10% off ₹2500 = ₹250 -> ₹2250)
        prev = user_client.post("/api/cart/promo-preview", {"promo_code": "CART10"}, format="json")
        assert prev.status_code == status.HTTP_200_OK
        assert prev.data["total_price"] == "2250.00"

        # 3. Create Razorpay Checkout Order (mock Razorpay Orders API)
        mock_client = MagicMock()
        mock_client.order.create.return_value = {"id": "order_RzpTest001"}
        with patch("events.razorpay_service.get_razorpay_client", return_value=mock_client):
            order_resp = user_client.post(
                "/api/checkout/orders",
                {"promo_code": "CART10"},
                format="json",
                HTTP_IDEMPOTENCY_KEY="cart-order-key-1",
            )

        assert order_resp.status_code == status.HTTP_201_CREATED
        order_id = order_resp.data["order"]["id"]
        assert order_resp.data["order"]["status"] == CheckoutOrder.Status.PENDING_PAYMENT
        assert order_resp.data["razorpay"]["order_id"] == "order_RzpTest001"
        assert order_resp.data["razorpay"]["amount"] == 225000  # paise

        # Both events decremented atomically
        e1.refresh_from_db()
        e2.refresh_from_db()
        assert e1.seats_available == 18
        assert e2.seats_available == 14

        # 4. Reject tampered signature
        bad_verify = user_client.post(
            f"/api/checkout/orders/{order_id}/verify",
            {
                "razorpay_order_id": "order_RzpTest001",
                "razorpay_payment_id": "pay_RzpTest001",
                "razorpay_signature": "tampered_sig",
            },
            format="json",
        )
        assert bad_verify.status_code == status.HTTP_400_BAD_REQUEST

        # 5. Valid signature confirms all child bookings and clears cart
        good_sig = _sign_payment("order_RzpTest001", "pay_RzpTest001", "test_secret_abc")
        ok_verify = user_client.post(
            f"/api/checkout/orders/{order_id}/verify",
            {
                "razorpay_order_id": "order_RzpTest001",
                "razorpay_payment_id": "pay_RzpTest001",
                "razorpay_signature": good_sig,
            },
            format="json",
        )
        assert ok_verify.status_code == status.HTTP_200_OK
        assert ok_verify.data["status"] == CheckoutOrder.Status.PAID
        assert len(ok_verify.data["bookings"]) == 2
        assert all(b["status"] == Booking.Status.CONFIRMED for b in ok_verify.data["bookings"])
        assert all(b["qr_payload"].startswith("EPQR:") for b in ok_verify.data["bookings"])
        assert CartItem.objects.count() == 0

    def test_webhook_confirms_order_idempotently_and_rejects_bad_signature(
        self, settings, user_client, api_client, two_events
    ):
        settings.RAZORPAY_KEY_ID = "rzp_test_demo123"
        settings.RAZORPAY_KEY_SECRET = "test_secret_abc"
        settings.RAZORPAY_WEBHOOK_SECRET = "whsec_test_999"
        e1, _ = two_events

        user_client.post("/api/cart/items", {"event_id": str(e1.id), "tickets": 2}, format="json")

        mock_client = MagicMock()
        mock_client.order.create.return_value = {"id": "order_Webhook01"}
        with patch("events.razorpay_service.get_razorpay_client", return_value=mock_client):
            order_resp = user_client.post("/api/checkout/orders", {}, format="json")
        order_id = order_resp.data["order"]["id"]

        webhook_payload = {
            "event": "payment.captured",
            "payload": {
                "payment": {
                    "entity": {
                        "id": "pay_Webhook01",
                        "order_id": "order_Webhook01",
                        "method": "upi",
                        "vpa": "success@razorpay",
                        "status": "captured",
                    }
                }
            },
        }
        raw_body = json.dumps(webhook_payload).encode("utf-8")

        # Invalid signature -> 403
        bad = api_client.post(
            "/api/webhooks/razorpay",
            data=raw_body,
            content_type="application/json",
            HTTP_X_RAZORPAY_SIGNATURE="wrong_sig",
            HTTP_X_RAZORPAY_EVENT_ID="evt_001",
        )
        assert bad.status_code == status.HTTP_403_FORBIDDEN

        # Valid signature -> confirms order & clears cart even without frontend /verify
        valid_sig = _sign_webhook(raw_body, "whsec_test_999")
        ok = api_client.post(
            "/api/webhooks/razorpay",
            data=raw_body,
            content_type="application/json",
            HTTP_X_RAZORPAY_SIGNATURE=valid_sig,
            HTTP_X_RAZORPAY_EVENT_ID="evt_001",
        )
        assert ok.status_code == status.HTTP_200_OK
        assert ok.data["status"] == "confirmed"

        order = CheckoutOrder.objects.get(id=order_id)
        assert order.status == CheckoutOrder.Status.PAID
        assert order.razorpay_payment_id == "pay_Webhook01"
        assert Booking.objects.filter(checkout_order=order, status=Booking.Status.CONFIRMED).count() == 1
        assert CartItem.objects.count() == 0

        # Duplicate webhook delivery with same X-Razorpay-Event-Id -> safely ignored
        dup = api_client.post(
            "/api/webhooks/razorpay",
            data=raw_body,
            content_type="application/json",
            HTTP_X_RAZORPAY_SIGNATURE=valid_sig,
            HTTP_X_RAZORPAY_EVENT_ID="evt_001",
        )
        assert dup.status_code == status.HTTP_200_OK
        assert dup.data["status"] == "duplicate_ignored"
        assert RazorpayWebhookEvent.objects.count() == 1