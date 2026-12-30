from datetime import timedelta
from decimal import Decimal
import secrets

from django.db import transaction
from django.http import Http404
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from events.models import Booking, Event, PaymentTransaction, PromoCode
from events.promos import evaluate_promo_code, normalize_promo_code

SEAT_HOLD_DURATION = timedelta(minutes=10)
ZERO = Decimal("0.00")


def generate_order_id() -> str:
    return f"ORD-{secrets.token_hex(6).upper()}"


def generate_payment_id() -> str:
    return f"PAY-{secrets.token_hex(6).upper()}"


def format_payment_details(
    *,
    method: str,
    upi_id: str = "",
    card_last4: str = "",
    bank_name: str = "",
) -> str:
    if method == PaymentTransaction.Method.UPI:
        cleaned = (upi_id or "demo@upi").strip()
        return f"UPI ({cleaned})"[:120]
    if method == PaymentTransaction.Method.CARD:
        digits = "".join(ch for ch in (card_last4 or "4242") if ch.isdigit())[-4:] or "4242"
        return f"Card •••• {digits}"
    if method == PaymentTransaction.Method.NETBANKING:
        bank = (bank_name or "HDFC Bank").strip()
        return f"NetBanking ({bank})"[:120]
    return "Free / 100% Promo"


def _expire_holds_for_locked_event(*, event: Event, now) -> int:
    """
    Reclaims expired PENDING_PAYMENT holds for an ALREADY-LOCKED Event row.
    Preserves strict lock order: Event (locked) -> PromoCode -> Booking.
    """
    expired_ids_and_promos = list(
        Booking.objects.filter(
            event=event,
            status=Booking.Status.PENDING_PAYMENT,
            hold_expires_at__lte=now,
        ).values_list("id", "promo_code_id")
    )
    if not expired_ids_and_promos:
        return 0

    promo_ids = sorted({pid for _, pid in expired_ids_and_promos if pid is not None})
    locked_promos = {}
    if promo_ids:
        for promo in PromoCode.objects.select_for_update().filter(id__in=promo_ids).order_by("id"):
            locked_promos[promo.id] = promo

    locked_bookings = list(
        Booking.objects.select_for_update()
        .filter(
            event=event,
            status=Booking.Status.PENDING_PAYMENT,
            hold_expires_at__lte=now,
        )
        .order_by("id")
    )
    if not locked_bookings:
        return 0

    restored_seats = 0
    promo_decrements: dict = {}
    expired_booking_ids = []

    for booking in locked_bookings:
        booking.status = Booking.Status.EXPIRED
        restored_seats += booking.tickets
        expired_booking_ids.append(booking.id)
        if booking.promo_code_id:
            promo_decrements[booking.promo_code_id] = (
                promo_decrements.get(booking.promo_code_id, 0) + 1
            )

    Booking.objects.bulk_update(locked_bookings, ["status"])

    if event.status == Event.Status.ACTIVE and restored_seats > 0:
        event.seats_available += restored_seats
        event.save(update_fields=["seats_available", "updated_at"])

    for pid, dec in promo_decrements.items():
        promo = locked_promos.get(pid)
        if promo:
            promo.redemptions_count = max(0, promo.redemptions_count - dec)
            promo.save(update_fields=["redemptions_count", "updated_at"])

    PaymentTransaction.objects.filter(
        booking_id__in=expired_booking_ids,
        status=PaymentTransaction.Status.INITIATED,
    ).update(
        status=PaymentTransaction.Status.EXPIRED,
        failure_reason="Seat hold expired after 10 minutes.",
        updated_at=now,
    )
    return len(locked_bookings)


def reclaim_expired_holds(*, event_id=None) -> int:
    """
    Reclaims expired holds across a specific event or the entire platform.
    Safe to invoke from API views or the `release_expired_holds` management command.
    """
    now = timezone.now()
    if event_id is not None:
        event_ids = [event_id]
    else:
        event_ids = list(
            Booking.objects.filter(
                status=Booking.Status.PENDING_PAYMENT,
                hold_expires_at__lte=now,
            )
            .values_list("event_id", flat=True)
            .distinct()
        )

    total_expired = 0
    for eid in sorted(event_ids, key=str):
        with transaction.atomic():
            try:
                event = Event.objects.select_for_update().get(id=eid)
            except Event.DoesNotExist:
                continue
            total_expired += _expire_holds_for_locked_event(event=event, now=now)
    return total_expired


def create_checkout_hold(*, user, event_id, tickets: int, promo_code: str = "") -> dict:
    """
    Step 1 of 2-phase checkout:
      - Reclaims any expired holds on this event first.
      - Locks Event -> PromoCode, decrements seats, creates a 10-min PENDING_PAYMENT hold
        and INITIATED PaymentTransaction.
      - If net total == 0.00 (free event or 100% promo), confirms immediately.
    """
    cleaned_code = normalize_promo_code(promo_code)

    with transaction.atomic():
        try:
            event = Event.objects.select_for_update().get(id=event_id)
        except Event.DoesNotExist as exc:
            raise Http404("Event not found.") from exc

        now = timezone.now()
        _expire_holds_for_locked_event(event=event, now=now)

        if event.status == Event.Status.CANCELLED:
            raise ValidationError({"detail": "This event has been cancelled."})

        if event.date_time <= now:
            raise ValidationError(
                {"detail": "Cannot book tickets for an event that has already started."}
            )

        if tickets > event.seats_available:
            raise ValidationError(
                {"tickets": [f"Only {event.seats_available} seat(s) available for this event."]}
            )

        subtotal_price = (event.ticket_price * tickets).quantize(Decimal("0.01"))
        discount_amount = ZERO
        total_price = subtotal_price
        locked_promo = None
        promo_snapshot = ""

        if cleaned_code:
            try:
                locked_promo = PromoCode.objects.select_for_update().get(
                    code__iexact=cleaned_code
                )
            except PromoCode.DoesNotExist as exc:
                raise ValidationError({"promo_code": ["Invalid promo code."]}) from exc

            pricing = evaluate_promo_code(
                promo=locked_promo,
                event=event,
                user=user,
                tickets=tickets,
                subtotal_price=subtotal_price,
                now=now,
            )
            discount_amount = pricing.discount_amount
            total_price = pricing.total_price
            promo_snapshot = locked_promo.code

            locked_promo.redemptions_count += 1
            locked_promo.save(update_fields=["redemptions_count", "updated_at"])

        event.seats_available -= tickets
        event.save(update_fields=["seats_available", "updated_at"])

        is_free = total_price == ZERO
        booking = Booking.objects.create(
            user=user,
            event=event,
            tickets=tickets,
            subtotal_price=subtotal_price,
            discount_amount=discount_amount,
            total_price=total_price,
            promo_code=locked_promo,
            promo_code_snapshot=promo_snapshot,
            status=Booking.Status.CONFIRMED if is_free else Booking.Status.PENDING_PAYMENT,
            hold_expires_at=None if is_free else now + SEAT_HOLD_DURATION,
        )

        payment = PaymentTransaction.objects.create(
            booking=booking,
            user=user,
            gateway_order_id=generate_order_id(),
            gateway_payment_id=generate_payment_id() if is_free else "",
            amount=total_price,
            method=PaymentTransaction.Method.FREE if is_free else PaymentTransaction.Method.UPI,
            payment_details="Free / 100% Promo" if is_free else "",
            status=(
                PaymentTransaction.Status.CAPTURED
                if is_free
                else PaymentTransaction.Status.INITIATED
            ),
        )

        booking.event = event
        return {"booking": booking, "payment": payment}


def confirm_hold_payment(
    *,
    user,
    booking_id,
    method: str,
    outcome: str = "success",
    upi_id: str = "",
    card_last4: str = "",
    bank_name: str = "",
) -> dict:
    """
    Step 2 of 2-phase checkout (Dummy Payment Gateway).
    Locks in canonical order: Event -> PromoCode -> Booking.
    """
    meta = Booking.objects.filter(id=booking_id).values("event_id", "promo_code_id").first()
    if meta is None:
        raise Http404("Booking not found.")

    with transaction.atomic():
        event = Event.objects.select_for_update().get(id=meta["event_id"])
        locked_promo = None
        if meta["promo_code_id"]:
            locked_promo = PromoCode.objects.select_for_update().get(
                id=meta["promo_code_id"]
            )
        booking = Booking.objects.select_for_update().get(id=booking_id)

        if booking.user_id != user.id:
            raise PermissionDenied("You can only pay for your own booking hold.")

        if booking.status == Booking.Status.CONFIRMED:
            raise ValidationError({"detail": "This booking is already confirmed."})

        if booking.status == Booking.Status.EXPIRED:
            raise ValidationError(
                {"detail": "Your 10-minute seat hold has expired. Please start a new booking."}
            )

        if booking.status != Booking.Status.PENDING_PAYMENT:
            raise ValidationError({"detail": "This booking is not awaiting payment."})

        now = timezone.now()
        # Expire on the spot if timer elapsed or event got cancelled/started
        if (
            (booking.hold_expires_at and booking.hold_expires_at <= now)
            or event.status == Event.Status.CANCELLED
            or event.date_time <= now
        ):
            booking.status = Booking.Status.EXPIRED
            booking.save(update_fields=["status"])
            if event.status == Event.Status.ACTIVE:
                event.seats_available += booking.tickets
                event.save(update_fields=["seats_available", "updated_at"])
            if locked_promo:
                locked_promo.redemptions_count = max(0, locked_promo.redemptions_count - 1)
                locked_promo.save(update_fields=["redemptions_count", "updated_at"])
            PaymentTransaction.objects.filter(
                booking=booking, status=PaymentTransaction.Status.INITIATED
            ).update(
                status=PaymentTransaction.Status.EXPIRED,
                failure_reason="Seat hold expired before payment completed.",
                updated_at=now,
            )
            raise ValidationError(
                {"detail": "Your 10-minute seat hold has expired. Seats have been released."}
            )

        details = format_payment_details(
            method=method, upi_id=upi_id, card_last4=card_last4, bank_name=bank_name
        )

        # Simulated decline or gateway timeout -> record failed attempt, keep hold alive for retry!
        if outcome in ("decline", "timeout"):
            failed_status = (
                PaymentTransaction.Status.FAILED
                if outcome == "decline"
                else PaymentTransaction.Status.TIMED_OUT
            )
            reason = (
                "Payment declined by issuing bank (simulated)."
                if outcome == "decline"
                else "Payment gateway timed out (simulated). Please retry."
            )
            attempt = PaymentTransaction.objects.create(
                booking=booking,
                user=user,
                gateway_order_id=generate_order_id(),
                amount=booking.total_price,
                method=method,
                payment_details=details,
                status=failed_status,
                failure_reason=reason,
            )
            booking.event = event
            return {
                "succeeded": False,
                "message": reason,
                "booking": booking,
                "payment": attempt,
            }

        # Simulated success -> capture payment & confirm booking
        payment = (
            PaymentTransaction.objects.select_for_update()
            .filter(booking=booking, status=PaymentTransaction.Status.INITIATED)
            .order_by("-created_at")
            .first()
        )
        if payment is None:
            payment = PaymentTransaction.objects.create(
                booking=booking,
                user=user,
                gateway_order_id=generate_order_id(),
                amount=booking.total_price,
                method=method,
                payment_details=details,
                status=PaymentTransaction.Status.CAPTURED,
                gateway_payment_id=generate_payment_id(),
            )
        else:
            payment.method = method
            payment.payment_details = details
            payment.status = PaymentTransaction.Status.CAPTURED
            payment.gateway_payment_id = generate_payment_id()
            payment.failure_reason = ""
            payment.save(
                update_fields=[
                    "method",
                    "payment_details",
                    "status",
                    "gateway_payment_id",
                    "failure_reason",
                    "updated_at",
                ]
            )

        booking.status = Booking.Status.CONFIRMED
        booking.hold_expires_at = None
        booking.save(update_fields=["status", "hold_expires_at"])
        booking.event = event

        return {
            "succeeded": True,
            "message": "Payment captured and booking confirmed.",
            "booking": booking,
            "payment": payment,
        }


def release_checkout_hold(*, user, booking_id) -> Booking:
    """Allows a user to cancel their active seat hold and release seats immediately."""
    meta = Booking.objects.filter(id=booking_id).values("event_id", "promo_code_id").first()
    if meta is None:
        raise Http404("Booking not found.")

    with transaction.atomic():
        event = Event.objects.select_for_update().get(id=meta["event_id"])
        locked_promo = None
        if meta["promo_code_id"]:
            locked_promo = PromoCode.objects.select_for_update().get(
                id=meta["promo_code_id"]
            )
        booking = Booking.objects.select_for_update().get(id=booking_id)

        if booking.user_id != user.id:
            raise PermissionDenied("You can only release your own booking hold.")

        if booking.status == Booking.Status.EXPIRED:
            booking.event = event
            return booking

        if booking.status != Booking.Status.PENDING_PAYMENT:
            raise ValidationError(
                {"detail": "Only pending payment holds can be released."}
            )

        now = timezone.now()
        booking.status = Booking.Status.EXPIRED
        booking.save(update_fields=["status"])

        if event.status == Event.Status.ACTIVE:
            event.seats_available += booking.tickets
            event.save(update_fields=["seats_available", "updated_at"])

        if locked_promo:
            locked_promo.redemptions_count = max(0, locked_promo.redemptions_count - 1)
            locked_promo.save(update_fields=["redemptions_count", "updated_at"])

        PaymentTransaction.objects.filter(
            booking=booking, status=PaymentTransaction.Status.INITIATED
        ).update(
            status=PaymentTransaction.Status.EXPIRED,
            failure_reason="Checkout cancelled by user.",
            updated_at=now,
        )

        booking.event = event
        return booking