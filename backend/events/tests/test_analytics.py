import csv
from datetime import timedelta
from decimal import Decimal
import io
import uuid

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework import status

from events.models import Booking, Event

User = get_user_model()

ANALYTICS_URL = "/api/admin/analytics"


def export_csv_url(event_id) -> str:
    return f"/api/admin/events/{event_id}/attendees/export"


@pytest.mark.django_db
class TestAdminAnalyticsAndCSVExport:
    def test_analytics_computes_revenue_refunds_occupancy_and_categories(
        self, admin_client, regular_user, other_user, admin_user
    ):
        concert = Event.objects.create(
            event_code="ANA-CONC-01",
            name="Electro Fest",
            venue="BKC Grounds",
            category="concert",
            date_time=timezone.now() + timedelta(days=5),
            ticket_price=Decimal("1000.00"),
            seats_available=7,  # 3 sold -> 30% occupancy (3/10)
        )
        conf = Event.objects.create(
            event_code="ANA-CONF-01",
            name="PyCon Local",
            venue="Tech Park",
            category="conference",
            date_time=timezone.now() + timedelta(days=10),
            ticket_price=Decimal("500.00"),
            seats_available=8,  # 2 sold -> 20% occupancy (2/10)
        )

        # Confirmed + checked-in booking (₹3000)
        Booking.objects.create(
            user=regular_user,
            event=concert,
            tickets=3,
            total_price=Decimal("3000.00"),
            status=Booking.Status.CONFIRMED,
            checked_in_at=timezone.now(),
            checked_in_by=admin_user,
        )
        # Confirmed, not checked in (₹1000)
        Booking.objects.create(
            user=other_user,
            event=conf,
            tickets=2,
            total_price=Decimal("1000.00"),
            status=Booking.Status.CONFIRMED,
        )
        # Cancelled booking with pending 80% refund (₹800 pending, ₹200 fee retained)
        Booking.objects.create(
            user=regular_user,
            event=concert,
            tickets=1,
            total_price=Decimal("1000.00"),
            status=Booking.Status.CANCELLED,
            cancelled_at=timezone.now(),
            refund_percentage=Decimal("80.00"),
            refund_amount=Decimal("800.00"),
            cancellation_charge=Decimal("200.00"),
            refund_status=Booking.RefundStatus.PENDING,
        )
        # Cancelled booking with released 50% refund (₹250 released, ₹250 fee retained)
        Booking.objects.create(
            user=other_user,
            event=conf,
            tickets=1,
            total_price=Decimal("500.00"),
            status=Booking.Status.CANCELLED,
            cancelled_at=timezone.now(),
            refund_percentage=Decimal("50.00"),
            refund_amount=Decimal("250.00"),
            cancellation_charge=Decimal("250.00"),
            refund_status=Booking.RefundStatus.PROCESSED,
            refund_reference="RFND-ANA00001",
        )

        resp = admin_client.get(ANALYTICS_URL)
        assert resp.status_code == status.HTTP_200_OK

        summary = resp.data["summary"]
        assert summary["total_events"] == 2
        assert summary["active_upcoming_events"] == 2
        assert summary["total_bookings"] == 4
        assert summary["confirmed_bookings"] == 2
        assert summary["cancelled_bookings"] == 2
        assert summary["tickets_sold"] == 5
        assert summary["checked_in_bookings"] == 1
        assert summary["checked_in_tickets"] == 3
        assert summary["check_in_rate_pct"] == 50.0
        assert summary["cancellation_rate_pct"] == 50.0
        assert summary["gross_revenue"] == "5500.00"
        assert summary["confirmed_revenue"] == "4000.00"
        assert summary["cancellation_fees_retained"] == "450.00"
        assert summary["refunds_pending"] == "800.00"
        assert summary["refunds_released"] == "250.00"
        assert summary["pending_refund_count"] == 1
        assert summary["net_revenue"] == "4450.00"  # 4000 + 450

        # Per-event occupancy check
        by_code = {ev["event_code"]: ev for ev in resp.data["event_performance"]}
        assert by_code["ANA-CONC-01"]["occupancy_pct"] == 30.0
        assert by_code["ANA-CONC-01"]["net_revenue"] == "3200.00"
        assert by_code["ANA-CONF-01"]["occupancy_pct"] == 20.0
        assert by_code["ANA-CONF-01"]["net_revenue"] == "1250.00"

    def test_csv_export_filters_by_status_and_neutralizes_formula_injection(
        self, admin_client
    ):
        event = Event.objects.create(
            event_code="CSV-2027-01",
            name="Security Summit",
            venue="Cyber Hub",
            category="conference",
            date_time=timezone.now() + timedelta(days=4),
            ticket_price=Decimal("750.00"),
            seats_available=20,
        )
        sneaky_user = User.objects.create_user(
            email="formula@example.com",
            full_name="=CMD('calc')",
            password="StrongPassword!123",
            role=User.Role.USER,
        )
        confirmed = Booking.objects.create(
            user=sneaky_user,
            event=event,
            tickets=2,
            total_price=Decimal("1500.00"),
            status=Booking.Status.CONFIRMED,
        )
        Booking.objects.create(
            user=sneaky_user,
            event=event,
            tickets=1,
            total_price=Decimal("750.00"),
            status=Booking.Status.CANCELLED,
            refund_amount=Decimal("750.00"),
            refund_status=Booking.RefundStatus.PENDING,
        )

        # Default export includes only confirmed bookings
        resp = admin_client.get(export_csv_url(event.id))
        assert resp.status_code == status.HTTP_200_OK
        assert resp["Content-Type"].startswith("text/csv")
        assert "attendees-CSV-2027-01-confirmed.csv" in resp["Content-Disposition"]

        rows = list(csv.reader(io.StringIO(resp.content.decode("utf-8"))))
        assert len(rows) == 2  # header + 1 confirmed booking
        assert rows[1][0] == str(confirmed.id)
        assert rows[1][1] == confirmed.pass_code
        assert rows[1][2] == "'=CMD('calc')"  # formula neutralized!

        # ?status=all returns both bookings
        all_resp = admin_client.get(export_csv_url(event.id), {"status": "all"})
        all_rows = list(csv.reader(io.StringIO(all_resp.content.decode("utf-8"))))
        assert len(all_rows) == 3

        # Invalid status filter returns 400; nonexistent event returns 404
        assert (
            admin_client.get(export_csv_url(event.id), {"status": "bogus"}).status_code
            == status.HTTP_400_BAD_REQUEST
        )
        assert (
            admin_client.get(export_csv_url(uuid.uuid4())).status_code
            == status.HTTP_404_NOT_FOUND
        )

    def test_regular_user_cannot_access_analytics_or_csv_export(self, user_client):
        event = Event.objects.create(
            event_code="RBAC-ANA-01",
            name="Private Gala",
            venue="Grand Hall",
            category="theatre",
            date_time=timezone.now() + timedelta(days=3),
            ticket_price=Decimal("500.00"),
            seats_available=10,
        )

        assert user_client.get(ANALYTICS_URL).status_code == status.HTTP_403_FORBIDDEN
        assert (
            user_client.get(export_csv_url(event.id)).status_code
            == status.HTTP_403_FORBIDDEN
        )