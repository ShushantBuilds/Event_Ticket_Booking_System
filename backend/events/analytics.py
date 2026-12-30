import csv
import io
from decimal import Decimal

from django.db.models import Count, Q, Sum
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from events.models import Booking, Event

ZERO = Decimal("0.00")
CSV_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")
VALID_EXPORT_STATUSES = {"confirmed", "cancelled", "all"}


def _pct(numerator: int | Decimal, denominator: int | Decimal) -> float:
    if not denominator:
        return 0.0
    return round(float(numerator) * 100.0 / float(denominator), 1)


def _sanitize_csv_cell(value) -> str:
    """Prevents spreadsheet formula injection when CSVs are opened in Excel/Sheets."""
    text = "" if value is None else str(value)
    if text and text[0] in CSV_FORMULA_PREFIXES:
        return f"'{text}"
    return text


def get_admin_analytics() -> dict:
    """Computes platform KPIs, category breakdown, and per-event performance in PostgreSQL."""
    now = timezone.now()

    event_totals = Event.objects.aggregate(
        total_events=Count("id"),
        active_upcoming_events=Count(
            "id", filter=Q(status=Event.Status.ACTIVE, date_time__gt=now)
        ),
        cancelled_events=Count("id", filter=Q(status=Event.Status.CANCELLED)),
    )

    paid_statuses = Q(status__in=[Booking.Status.CONFIRMED, Booking.Status.CANCELLED])
    booking_totals = Booking.objects.aggregate(
        total_bookings=Count("id", filter=paid_statuses),
        confirmed_bookings=Count("id", filter=Q(status=Booking.Status.CONFIRMED)),
        cancelled_bookings=Count("id", filter=Q(status=Booking.Status.CANCELLED)),
        tickets_sold=Coalesce(
            Sum("tickets", filter=Q(status=Booking.Status.CONFIRMED)), 0
        ),
        checked_in_bookings=Count(
            "id",
            filter=Q(status=Booking.Status.CONFIRMED, checked_in_at__isnull=False),
        ),
        checked_in_tickets=Coalesce(
            Sum(
                "tickets",
                filter=Q(status=Booking.Status.CONFIRMED, checked_in_at__isnull=False),
            ),
            0,
        ),
        gross_revenue=Coalesce(Sum("total_price", filter=paid_statuses), ZERO),
        confirmed_revenue=Coalesce(
            Sum("total_price", filter=Q(status=Booking.Status.CONFIRMED)), ZERO
        ),
        cancellation_fees_retained=Coalesce(
            Sum("cancellation_charge", filter=Q(status=Booking.Status.CANCELLED)), ZERO
        ),
        refunds_released=Coalesce(
            Sum(
                "refund_amount",
                filter=Q(
                    status=Booking.Status.CANCELLED,
                    refund_status=Booking.RefundStatus.PROCESSED,
                ),
            ),
            ZERO,
        ),
        refunds_pending=Coalesce(
            Sum(
                "refund_amount",
                filter=Q(
                    status=Booking.Status.CANCELLED,
                    refund_status=Booking.RefundStatus.PENDING,
                ),
            ),
            ZERO,
        ),
        pending_refund_count=Count(
            "id",
            filter=Q(
                status=Booking.Status.CANCELLED,
                refund_status=Booking.RefundStatus.PENDING,
            ),
        ),
    )

    net_revenue = (
        booking_totals["confirmed_revenue"]
        + booking_totals["cancellation_fees_retained"]
    )

    summary = {
        "total_events": event_totals["total_events"],
        "active_upcoming_events": event_totals["active_upcoming_events"],
        "cancelled_events": event_totals["cancelled_events"],
        "total_bookings": booking_totals["total_bookings"],
        "confirmed_bookings": booking_totals["confirmed_bookings"],
        "cancelled_bookings": booking_totals["cancelled_bookings"],
        "tickets_sold": booking_totals["tickets_sold"],
        "checked_in_bookings": booking_totals["checked_in_bookings"],
        "checked_in_tickets": booking_totals["checked_in_tickets"],
        "check_in_rate_pct": _pct(
            booking_totals["checked_in_bookings"], booking_totals["confirmed_bookings"]
        ),
        "cancellation_rate_pct": _pct(
            booking_totals["cancelled_bookings"], booking_totals["total_bookings"]
        ),
        "gross_revenue": f"{booking_totals['gross_revenue']:.2f}",
        "confirmed_revenue": f"{booking_totals['confirmed_revenue']:.2f}",
        "cancellation_fees_retained": f"{booking_totals['cancellation_fees_retained']:.2f}",
        "refunds_released": f"{booking_totals['refunds_released']:.2f}",
        "refunds_pending": f"{booking_totals['refunds_pending']:.2f}",
        "pending_refund_count": booking_totals["pending_refund_count"],
        "net_revenue": f"{net_revenue:.2f}",
    }

    # Category breakdown (1 SQL query)
    category_rows = (
        Event.objects.values("category")
        .annotate(
            events_count=Count("id", distinct=True),
            tickets_sold=Coalesce(
                Sum("bookings__tickets", filter=Q(bookings__status=Booking.Status.CONFIRMED)),
                0,
            ),
            confirmed_revenue=Coalesce(
                Sum(
                    "bookings__total_price",
                    filter=Q(bookings__status=Booking.Status.CONFIRMED),
                ),
                ZERO,
            ),
            cancellation_fees=Coalesce(
                Sum(
                    "bookings__cancellation_charge",
                    filter=Q(bookings__status=Booking.Status.CANCELLED),
                ),
                ZERO,
            ),
        )
        .order_by("-confirmed_revenue", "category")
    )

    category_breakdown = []
    for row in category_rows:
        cat_net = row["confirmed_revenue"] + row["cancellation_fees"]
        category_breakdown.append(
            {
                "category": row["category"],
                "events_count": row["events_count"],
                "tickets_sold": row["tickets_sold"],
                "net_revenue": f"{cat_net:.2f}",
                "revenue_share_pct": _pct(cat_net, net_revenue),
            }
        )

    # Per-event performance table (1 SQL query)
    event_rows = (
        Event.objects.annotate(
            confirmed_bookings=Count(
                "bookings", filter=Q(bookings__status=Booking.Status.CONFIRMED)
            ),
            cancelled_bookings=Count(
                "bookings", filter=Q(bookings__status=Booking.Status.CANCELLED)
            ),
            tickets_sold=Coalesce(
                Sum("bookings__tickets", filter=Q(bookings__status=Booking.Status.CONFIRMED)),
                0,
            ),
            checked_in_tickets=Coalesce(
                Sum(
                    "bookings__tickets",
                    filter=Q(
                        bookings__status=Booking.Status.CONFIRMED,
                        bookings__checked_in_at__isnull=False,
                    ),
                ),
                0,
            ),
            confirmed_revenue=Coalesce(
                Sum(
                    "bookings__total_price",
                    filter=Q(bookings__status=Booking.Status.CONFIRMED),
                ),
                ZERO,
            ),
            cancellation_fees=Coalesce(
                Sum(
                    "bookings__cancellation_charge",
                    filter=Q(bookings__status=Booking.Status.CANCELLED),
                ),
                ZERO,
            ),
            refunds_total=Coalesce(
                Sum(
                    "bookings__refund_amount",
                    filter=Q(bookings__status=Booking.Status.CANCELLED),
                ),
                ZERO,
            ),
        )
        .order_by("-date_time")
    )

    event_performance = []
    for ev in event_rows:
        total_capacity = ev.seats_available + ev.tickets_sold
        ev_net = ev.confirmed_revenue + ev.cancellation_fees
        event_performance.append(
            {
                "id": str(ev.id),
                "event_code": ev.event_code,
                "name": ev.name,
                "venue": ev.venue,
                "category": ev.category,
                "status": ev.status,
                "date_time": ev.date_time.isoformat(),
                "seats_available": ev.seats_available,
                "tickets_sold": ev.tickets_sold,
                "total_capacity": total_capacity,
                "occupancy_pct": _pct(ev.tickets_sold, total_capacity),
                "checked_in_tickets": ev.checked_in_tickets,
                "confirmed_bookings": ev.confirmed_bookings,
                "cancelled_bookings": ev.cancelled_bookings,
                "refunds_total": f"{ev.refunds_total:.2f}",
                "net_revenue": f"{ev_net:.2f}",
            }
        )

    return {
        "generated_at": now.isoformat(),
        "summary": summary,
        "category_breakdown": category_breakdown,
        "event_performance": event_performance,
    }


def build_event_attendees_csv(*, event_id, status_filter: str = "confirmed") -> tuple[str, str]:
    """Builds a formula-safe CSV guest list for an event. Returns (filename, csv_content)."""
    normalized_status = (status_filter or "confirmed").strip().lower()
    if normalized_status not in VALID_EXPORT_STATUSES:
        raise ValidationError(
            {"status": ["Invalid status filter. Choose from: confirmed, cancelled, all."]}
        )

    event = get_object_or_404(Event, id=event_id)
    queryset = (
        Booking.objects.filter(event=event)
        .select_related("user", "checked_in_by")
        .order_by("booked_at")
    )
    if normalized_status != "all":
        queryset = queryset.filter(status=normalized_status)

    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "Booking ID",
            "Pass Code",
            "Attendee Name",
            "Attendee Email",
            "Tickets",
            "Total Paid",
            "Booking Status",
            "Checked In",
            "Checked In At (UTC)",
            "Booked At (UTC)",
            "Refund Status",
            "Refund Amount",
            "Refund Reference",
        ]
    )

    for booking in queryset:
        writer.writerow(
            [
                _sanitize_csv_cell(booking.id),
                _sanitize_csv_cell(booking.pass_code or ""),
                _sanitize_csv_cell(booking.user.full_name),
                _sanitize_csv_cell(booking.user.email),
                booking.tickets,
                f"{booking.total_price:.2f}",
                booking.status,
                "Yes" if booking.checked_in_at else "No",
                booking.checked_in_at.isoformat() if booking.checked_in_at else "",
                booking.booked_at.isoformat() if booking.booked_at else "",
                booking.refund_status,
                f"{booking.refund_amount:.2f}" if booking.refund_amount is not None else "0.00",
                _sanitize_csv_cell(booking.refund_reference),
            ]
        )

    safe_code = "".join(
        ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in event.event_code
    )
    filename = f"attendees-{safe_code}-{normalized_status}.csv"
    return filename, buffer.getvalue()