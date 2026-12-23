import uuid
from events.tickets import parse_ticket_code
from decimal import Decimal
from django.db import IntegrityError, transaction
from django.db.models import Case, F, IntegerField, QuerySet, When
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from events.filters import EventSearchFilter
from events.models import Booking, Event, PromoCode
from events.promos import evaluate_promo_code, normalize_promo_code
from events.refunds import evaluate_cancellation, generate_refund_reference

VALID_BOOKING_TABS = {"confirmed", "cancelled", "refunds"}
VALID_ADMIN_REFUND_FILTERS = {
    Booking.RefundStatus.PENDING,
    Booking.RefundStatus.PROCESSED,
    Booking.RefundStatus.FAILED,
    Booking.RefundStatus.NOT_APPLICABLE,
}


def list_upcoming_events(*, include_cancelled: bool = False) -> QuerySet[Event]:
    queryset = Event.objects.filter(date_time__gt=timezone.now())
    if not include_cancelled:
        queryset = queryset.filter(status=Event.Status.ACTIVE)
    return queryset.order_by("date_time")


def search_events(query_params) -> QuerySet[Event]:
    base_queryset = list_upcoming_events()
    filterset = EventSearchFilter(data=query_params, queryset=base_queryset)
    if not filterset.is_valid():
        raise ValidationError(filterset.errors)
    return filterset.qs.order_by("date_time")


def get_event_by_id(event_id) -> Event:
    return get_object_or_404(Event, id=event_id)


def create_event(**validated_data) -> Event:
    try:
        with transaction.atomic():
            return Event.objects.create(**validated_data)
    except IntegrityError as exc:
        raise ValidationError(
            {"event_code": ["An event with this event code already exists."]}
        ) from exc


def update_event(event: Event, **validated_data) -> Event:
    try:
        with transaction.atomic():
            locked = Event.objects.select_for_update().get(id=event.id)
            if locked.status == Event.Status.CANCELLED:
                raise ValidationError({"detail": "Cancelled events cannot be modified."})
            for field, value in validated_data.items():
                setattr(locked, field, value)
            locked.save()
            return locked
    except IntegrityError as exc:
        raise ValidationError(
            {"event_code": ["An event with this event code already exists."]}
        ) from exc


def delete_event(event: Event) -> None:
    with transaction.atomic():
        locked = Event.objects.select_for_update().get(id=event.id)
        if Booking.objects.filter(event=locked).exists():
            raise ValidationError(
                {
                    "detail": (
                        "Events with existing bookings cannot be deleted. "
                        "Use Cancel Event instead so attendee refunds are preserved."
                    )
                }
            )
        locked.delete()


def book_tickets(*, user, event_id, tickets: int, promo_code: str = "") -> Booking:
    cleaned_code = normalize_promo_code(promo_code)

    with transaction.atomic():
        try:
            event = Event.objects.select_for_update().get(id=event_id)
        except Event.DoesNotExist as exc:
            raise Http404("Event not found.") from exc

        if event.status == Event.Status.CANCELLED:
            raise ValidationError({"detail": "This event has been cancelled."})

        now = timezone.now()
        if event.date_time <= now:
            raise ValidationError(
                {"detail": "Cannot book tickets for an event that has already started."}
            )

        if tickets > event.seats_available:
            raise ValidationError(
                {"tickets": [f"Only {event.seats_available} seat(s) available for this event."]}
            )

        subtotal_price = (event.ticket_price * tickets).quantize(Decimal("0.01"))
        discount_amount = Decimal("0.00")
        total_price = subtotal_price
        locked_promo = None
        promo_snapshot = ""

        if cleaned_code:
            try:
                locked_promo = PromoCode.objects.select_for_update().get(
                    code__iexact=cleaned_code
                )
            except PromoCode.DoesNotExist as exc:
                raise ValidationError(
                    {"promo_code": ["Invalid promo code."]}
                ) from exc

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

        return Booking.objects.create(
            user=user,
            event=event,
            tickets=tickets,
            subtotal_price=subtotal_price,
            discount_amount=discount_amount,
            total_price=total_price,
            promo_code=locked_promo,
            promo_code_snapshot=promo_snapshot,
            status=Booking.Status.CONFIRMED,
        )


def add_event_seats(*, event_id, seats: int) -> Event:
    with transaction.atomic():
        try:
            event = Event.objects.select_for_update().get(id=event_id)
        except Event.DoesNotExist as exc:
            raise Http404("Event not found.") from exc

        if event.status == Event.Status.CANCELLED:
            raise ValidationError({"detail": "This event has been cancelled."})

        event.seats_available += seats
        event.save(update_fields=["seats_available", "updated_at"])
        return event


def list_user_bookings(user, *, tab: str | None = None) -> QuerySet[Booking]:
    queryset = Booking.objects.filter(user=user).select_related("event")

    if not tab:
        return queryset.order_by("-booked_at")

    normalized_tab = tab.strip().lower()
    if normalized_tab not in VALID_BOOKING_TABS:
        raise ValidationError(
            {"tab": ["Invalid tab. Expected one of: confirmed, cancelled, refunds."]}
        )

    if normalized_tab == "confirmed":
        return queryset.filter(status=Booking.Status.CONFIRMED).order_by("-booked_at")

    if normalized_tab == "cancelled":
        return queryset.filter(status=Booking.Status.CANCELLED).order_by(
            "-cancelled_at", "-booked_at"
        )

    # normalized_tab == "refunds": cancelled bookings that qualify for a monetary refund
    return (
        queryset.filter(
            status=Booking.Status.CANCELLED,
            refund_amount__gt=Decimal("0.00"),
        )
        .order_by(F("refunded_at").desc(nulls_first=True), "-cancelled_at")
    )


def cancel_booking(*, user, booking_id) -> Booking:
    with transaction.atomic():
        try:
            booking = Booking.objects.select_for_update().get(id=booking_id)
        except Booking.DoesNotExist as exc:
            raise Http404("Booking not found.") from exc

        if booking.user_id != user.id:
            raise PermissionDenied("You can only cancel your own bookings.")

        if booking.status == Booking.Status.CANCELLED:
            raise ValidationError({"detail": "This booking has already been cancelled."})

        event = Event.objects.select_for_update().get(id=booking.event_id)
        now = timezone.now()
        quote = evaluate_cancellation(
            total_price=booking.total_price,
            event_start=event.date_time,
            booked_at=booking.booked_at,
            now=now,
            is_checked_in=booking.checked_in_at is not None,
        )

        if not quote.is_cancellable:
            raise ValidationError({"detail": quote.blocked_reason})

        has_refund = quote.refund_amount > Decimal("0.00")

        booking.status = Booking.Status.CANCELLED
        booking.cancelled_at = now
        booking.refund_percentage = quote.refund_percentage
        booking.refund_amount = quote.refund_amount
        booking.cancellation_charge = quote.cancellation_charge
        # Refunds wait in PENDING until an admin explicitly releases them
        booking.refund_status = (
            Booking.RefundStatus.PENDING
            if has_refund
            else Booking.RefundStatus.NOT_APPLICABLE
        )
        booking.refund_reason = quote.policy_label
        booking.refund_reference = ""
        booking.save(
            update_fields=[
                "status",
                "cancelled_at",
                "refund_percentage",
                "refund_amount",
                "cancellation_charge",
                "refund_status",
                "refund_reason",
                "refund_reference",
            ]
        )

        event.seats_available += booking.tickets
        event.save(update_fields=["seats_available", "updated_at"])

        booking.event = event
        return booking


def list_admin_cancellations(*, refund_status: str | None = None) -> QuerySet[Booking]:
    queryset = Booking.objects.filter(status=Booking.Status.CANCELLED).select_related(
        "event", "user", "refunded_by"
    )

    if refund_status:
        normalized = refund_status.strip().lower()
        if normalized not in VALID_ADMIN_REFUND_FILTERS:
            raise ValidationError(
                {
                    "refund_status": [
                        "Invalid refund_status. Choose from: pending, processed, failed, not_applicable."
                    ]
                }
            )
        queryset = queryset.filter(refund_status=normalized)

    return queryset.annotate(
        pending_priority=Case(
            When(refund_status=Booking.RefundStatus.PENDING, then=0),
            default=1,
            output_field=IntegerField(),
        )
    ).order_by("pending_priority", "-cancelled_at", "-booked_at")


def release_booking_refund(*, admin_user, booking_id, note: str = "") -> Booking:
    with transaction.atomic():
        try:
            booking = (
                Booking.objects.select_for_update(of=("self",))
                .select_related("event", "user")
                .get(id=booking_id)
            )
        except Booking.DoesNotExist as exc:
            raise Http404("Booking not found.") from exc

        if booking.status != Booking.Status.CANCELLED:
            raise ValidationError(
                {"detail": "Only cancelled bookings can have refunds released."}
            )

        if booking.refund_status == Booking.RefundStatus.PROCESSED:
            raise ValidationError(
                {"detail": "Refund has already been released for this booking."}
            )

        if (
            booking.refund_status != Booking.RefundStatus.PENDING
            or booking.refund_amount is None
            or booking.refund_amount <= Decimal("0.00")
        ):
            raise ValidationError(
                {"detail": "This booking is not eligible for a refund release."}
            )

        booking.refund_status = Booking.RefundStatus.PROCESSED
        booking.refunded_at = timezone.now()
        booking.refunded_by = admin_user
        booking.refund_reference = generate_refund_reference()
        booking.refund_note = (note or "").strip()
        booking.save(
            update_fields=[
                "refund_status",
                "refunded_at",
                "refunded_by",
                "refund_reference",
                "refund_note",
            ]
        )
        return booking

def _find_booking_by_code(queryset: QuerySet[Booking], parsed: dict[str, str | None]) -> Booking:
    try:
        if parsed["booking_id"]:
            booking_uuid = uuid.UUID(parsed["booking_id"])
            return queryset.get(id=booking_uuid, pass_code__iexact=parsed["pass_code"])
        return queryset.get(pass_code__iexact=parsed["pass_code"])
    except (Booking.DoesNotExist, ValueError) as exc:
        raise Http404("Ticket pass not found.") from exc


def verify_ticket_pass(*, raw_code: str) -> dict:
    """Dry-run lookup for venue staff to inspect pass validity before admitting."""
    parsed = parse_ticket_code(raw_code)
    queryset = Booking.objects.select_related("event", "user", "checked_in_by")
    booking = _find_booking_by_code(queryset, parsed)

    if booking.event.status == Event.Status.CANCELLED:
        return {
            "validity": "cancelled",
            "can_check_in": False,
            "message": "This event was cancelled by the organizer.",
            "booking": booking,
        }

    if booking.status != Booking.Status.CONFIRMED:
        return {
            "validity": "cancelled",
            "can_check_in": False,
            "message": "This booking was cancelled and is not valid for entry.",
            "booking": booking,
        }

    if booking.checked_in_at is not None:
        return {
            "validity": "already_checked_in",
            "can_check_in": False,
            "message": "This pass has already been used for entry.",
            "booking": booking,
        }

    return {
        "validity": "valid",
        "can_check_in": True,
        "message": "Valid pass — ready for check-in.",
        "booking": booking,
    }


def check_in_booking(*, admin_user, raw_code: str) -> Booking:
    """Concurrency-safe single-entry check-in using PostgreSQL row locking."""
    parsed = parse_ticket_code(raw_code)
    with transaction.atomic():
        queryset = Booking.objects.select_for_update(of=("self",)).select_related(
            "event", "user", "checked_in_by"
        )
        booking = _find_booking_by_code(queryset, parsed)

        if booking.event.status == Event.Status.CANCELLED:
            raise ValidationError({"detail": "This event was cancelled by the organizer."})

        if booking.status != Booking.Status.CONFIRMED:
            raise ValidationError(
                {"detail": "This booking was cancelled and is not valid for entry."}
            )

        if booking.checked_in_at is not None:
            raise ValidationError(
                {"detail": "This ticket has already been checked in."}
            )

        booking.checked_in_at = timezone.now()
        booking.checked_in_by = admin_user
        booking.save(update_fields=["checked_in_at", "checked_in_by"])
        return booking


def list_checked_in_bookings(*, event_id: str | None = None) -> QuerySet[Booking]:
    queryset = (
        Booking.objects.filter(checked_in_at__isnull=False)
        .select_related("event", "user", "checked_in_by")
        .order_by("-checked_in_at")
    )
    if event_id:
        try:
            parsed_event_id = uuid.UUID(str(event_id))
        except ValueError as exc:
            raise ValidationError({"event_id": ["Must be a valid UUID."]}) from exc
        queryset = queryset.filter(event_id=parsed_event_id)
    return queryset

def cancel_event(
    *,
    admin_user,
    event_id,
    reason: str,
    auto_release_refunds: bool = False,
) -> dict:
    """
    Atomically cancels an active upcoming event and converts all confirmed
    bookings into 100% organizer-fault refunds (0% cancellation charge).
    """
    cleaned_reason = (reason or "").strip()
    if not cleaned_reason:
        raise ValidationError({"reason": ["A cancellation reason is required."]})

    with transaction.atomic():
        try:
            event = Event.objects.select_for_update().get(id=event_id)
        except Event.DoesNotExist as exc:
            raise Http404("Event not found.") from exc

        if event.status == Event.Status.CANCELLED:
            raise ValidationError({"detail": "This event has already been cancelled."})

        now = timezone.now()
        if event.date_time <= now:
            raise ValidationError(
                {"detail": "Cannot cancel an event that has already started."}
            )

        event.status = Event.Status.CANCELLED
        event.cancelled_at = now
        event.cancellation_reason = cleaned_reason
        event.seats_available = 0
        event.save(
            update_fields=[
                "status",
                "cancelled_at",
                "cancellation_reason",
                "seats_available",
                "updated_at",
            ]
        )

        confirmed_bookings = list(
            Booking.objects.select_for_update()
            .filter(event=event, status=Booking.Status.CONFIRMED)
            .order_by("id")
        )

        refund_reason = f"Event cancelled by organizer: {cleaned_reason}"[:160]
        refunds_queued = 0
        refunds_released = 0
        total_refund_amount = Decimal("0.00")

        for booking in confirmed_bookings:
            has_refund = booking.total_price > Decimal("0.00")
            booking.status = Booking.Status.CANCELLED
            booking.cancelled_at = now
            booking.refund_percentage = Decimal("100.00")
            booking.refund_amount = booking.total_price
            booking.cancellation_charge = Decimal("0.00")
            booking.refund_reason = refund_reason

            if not has_refund:
                booking.refund_status = Booking.RefundStatus.NOT_APPLICABLE
                booking.refund_reference = ""
            elif auto_release_refunds:
                booking.refund_status = Booking.RefundStatus.PROCESSED
                booking.refunded_at = now
                booking.refunded_by = admin_user
                booking.refund_reference = generate_refund_reference()
                booking.refund_note = "Auto-released upon organizer event cancellation"
                refunds_released += 1
                total_refund_amount += booking.total_price
            else:
                booking.refund_status = Booking.RefundStatus.PENDING
                booking.refund_reference = ""
                refunds_queued += 1
                total_refund_amount += booking.total_price

        if confirmed_bookings:
            Booking.objects.bulk_update(
                confirmed_bookings,
                [
                    "status",
                    "cancelled_at",
                    "refund_percentage",
                    "refund_amount",
                    "cancellation_charge",
                    "refund_status",
                    "refund_reason",
                    "refund_reference",
                    "refunded_at",
                    "refunded_by",
                    "refund_note",
                ],
            )

        return {
            "event": event,
            "affected_bookings": len(confirmed_bookings),
            "refunds_queued": refunds_queued,
            "refunds_released": refunds_released,
            "total_refund_amount": total_refund_amount,
        }

def preview_promo_for_event(*, user, event_id, tickets: int, promo_code: str) -> dict:
    event = get_event_by_id(event_id)
    if event.status == Event.Status.CANCELLED:
        raise ValidationError({"detail": "This event has been cancelled."})
    if event.date_time <= timezone.now():
        raise ValidationError(
            {"detail": "Cannot preview promo for an event that has already started."}
        )

    cleaned_code = normalize_promo_code(promo_code)
    if not cleaned_code:
        raise ValidationError({"promo_code": ["Please enter a promo code."]})

    try:
        promo = PromoCode.objects.get(code__iexact=cleaned_code)
    except PromoCode.DoesNotExist as exc:
        raise ValidationError({"promo_code": ["Invalid promo code."]}) from exc

    subtotal_price = (event.ticket_price * tickets).quantize(Decimal("0.01"))
    pricing = evaluate_promo_code(
        promo=promo,
        event=event,
        user=user,
        tickets=tickets,
        subtotal_price=subtotal_price,
    )
    return {
        "promo_code": promo.code,
        "description": promo.description,
        "discount_type": promo.discount_type,
        "discount_value": f"{promo.discount_value:.2f}",
        "subtotal_price": f"{pricing.subtotal_price:.2f}",
        "discount_amount": f"{pricing.discount_amount:.2f}",
        "total_price": f"{pricing.total_price:.2f}",
    }


def list_promo_codes() -> QuerySet[PromoCode]:
    return PromoCode.objects.select_related("event").order_by("-created_at")


def create_promo_code(**validated_data) -> PromoCode:
    try:
        with transaction.atomic():
            return PromoCode.objects.create(**validated_data)
    except IntegrityError as exc:
        raise ValidationError(
            {"code": ["A promo code with this code already exists."]}
        ) from exc


def update_promo_code(promo: PromoCode, **validated_data) -> PromoCode:
    try:
        with transaction.atomic():
            locked = PromoCode.objects.select_for_update().get(id=promo.id)
            new_cap = validated_data.get("max_redemptions", locked.max_redemptions)
            if new_cap is not None and new_cap < locked.redemptions_count:
                raise ValidationError(
                    {
                        "max_redemptions": [
                            f"Cannot be lower than current redemptions ({locked.redemptions_count})."
                        ]
                    }
                )
            for field, value in validated_data.items():
                setattr(locked, field, value)
            locked.save()
            return locked
    except IntegrityError as exc:
        raise ValidationError(
            {"code": ["A promo code with this code already exists."]}
        ) from exc


def delete_promo_code(promo: PromoCode) -> None:
    with transaction.atomic():
        locked = PromoCode.objects.select_for_update().get(id=promo.id)
        if locked.redemptions_count > 0 or Booking.objects.filter(promo_code=locked).exists():
            raise ValidationError(
                {
                    "detail": (
                        "Promo codes that have already been redeemed cannot be deleted. "
                        "Deactivate the promo code instead."
                    )
                }
            )
        locked.delete()