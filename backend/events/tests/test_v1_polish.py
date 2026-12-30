from datetime import timedelta
from decimal import Decimal

import pytest
from django.utils import timezone
from rest_framework import status

from accounts.services import generate_tokens_for_user
from events.models import AuditLog, Event, Notification, SavedEvent


@pytest.mark.django_db
class TestV1PolishFeatures:
    def test_profile_update_password_change_and_server_side_logout_blacklist(
        self, user_client, regular_user, api_client
    ):
        # 1. Update display name
        patch_resp = user_client.patch(
            "/api/auth/me", {"full_name": "Shushant Updated"}, format="json"
        )
        assert patch_resp.status_code == status.HTTP_200_OK
        assert patch_resp.data["full_name"] == "Shushant Updated"

        # 2. Wrong current password rejected
        bad_pw = user_client.post(
            "/api/auth/change-password",
            {"current_password": "WrongPassword!1", "new_password": "NewStrongPassword!99"},
            format="json",
        )
        assert bad_pw.status_code == status.HTTP_400_BAD_REQUEST

        # 3. Valid password change succeeds
        ok_pw = user_client.post(
            "/api/auth/change-password",
            {"current_password": "StrongPassword!123", "new_password": "NewStrongPassword!99"},
            format="json",
        )
        assert ok_pw.status_code == status.HTTP_200_OK
        regular_user.refresh_from_db()
        assert regular_user.check_password("NewStrongPassword!99")

        # 4. Logout blacklists refresh token so it can no longer be refreshed
        tokens = generate_tokens_for_user(regular_user)
        logout_resp = user_client.post(
            "/api/auth/logout", {"refresh": tokens["refresh"]}, format="json"
        )
        assert logout_resp.status_code == status.HTTP_200_OK

        refresh_resp = api_client.post(
            "/api/auth/refresh", {"refresh": tokens["refresh"]}, format="json"
        )
        assert refresh_resp.status_code == status.HTTP_401_UNAUTHORIZED

    def test_notifications_and_audit_log_fire_on_booking_refund_and_event_cancel(
        self, user_client, admin_client, regular_user
    ):
        event = Event.objects.create(
            event_code="NOTIF-2027-01",
            name="Symphony Night",
            venue="NCPA Mumbai",
            category="concert",
            date_time=timezone.now() + timedelta(days=10),
            ticket_price=Decimal("1000.00"),
            seats_available=20,
        )

        # Booking creates a confirmation notification
        b1 = user_client.post(f"/api/events/{event.id}/book", {"tickets": 1}, format="json")
        assert b1.status_code == status.HTTP_201_CREATED

        # Cancel booking + admin release refund creates refund notification + audit log
        user_client.post(f"/api/bookings/{b1.data['id']}/cancel")
        rel = admin_client.post(
            f"/api/admin/bookings/{b1.data['id']}/release-refund",
            {"note": "Instant payout"},
            format="json",
        )
        assert rel.status_code == status.HTTP_200_OK

        # Book again, then organizer cancels event -> creates cancellation notification + audit log
        b2 = user_client.post(f"/api/events/{event.id}/book", {"tickets": 1}, format="json")
        assert b2.status_code == status.HTTP_201_CREATED
        cancel_ev = admin_client.post(
            f"/api/events/{event.id}/cancel",
            {"reason": "Heavy rain alert", "auto_release_refunds": True},
            format="json",
        )
        assert cancel_ev.status_code == status.HTTP_200_OK

        # User sees all unread notifications & can mark all read
        notif_resp = user_client.get("/api/notifications")
        assert notif_resp.status_code == status.HTTP_200_OK
        assert notif_resp.data["unread_count"] == 4
        kinds = {n["kind"] for n in notif_resp.data["results"]}
        assert kinds == {
            Notification.Kind.BOOKING_CONFIRMED,
            Notification.Kind.REFUND_RELEASED,
            Notification.Kind.EVENT_CANCELLED,
        }

        read_all = user_client.post("/api/notifications/read-all")
        assert read_all.status_code == status.HTTP_200_OK
        assert read_all.data["marked_read"] == 4
        assert user_client.get("/api/notifications").data["unread_count"] == 0

        # Admin sees audit trail; regular user gets 403
        assert user_client.get("/api/admin/audit-logs").status_code == status.HTTP_403_FORBIDDEN
        audit_resp = admin_client.get("/api/admin/audit-logs")
        assert audit_resp.status_code == status.HTTP_200_OK
        actions = {row["action"] for row in audit_resp.data["results"]}
        assert "refund.released" in actions
        assert "event.cancelled" in actions
        assert AuditLog.objects.count() >= 2

    def test_saved_events_wishlist_toggle_and_listing(self, user_client):
        event = Event.objects.create(
            event_code="SAVE-2027-01",
            name="Tech Expo",
            venue="Bengaluru",
            category="conference",
            date_time=timezone.now() + timedelta(days=5),
            ticket_price=Decimal("499.00"),
            seats_available=50,
        )

        # Save
        r1 = user_client.post(f"/api/events/{event.id}/save")
        assert r1.status_code == status.HTTP_200_OK
        assert r1.data["saved"] is True

        listed = user_client.get("/api/saved-events")
        assert listed.status_code == status.HTTP_200_OK
        assert str(event.id) in listed.data["event_ids"]

        # Unsave
        r2 = user_client.post(f"/api/events/{event.id}/save")
        assert r2.status_code == status.HTTP_200_OK
        assert r2.data["saved"] is False
        assert SavedEvent.objects.count() == 0