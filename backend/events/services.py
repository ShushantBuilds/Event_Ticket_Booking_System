from django.db import IntegrityError, transaction
from django.db.models import QuerySet
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from events.filters import EventSearchFilter
from events.models import Booking, Event


def list_upcoming_events() -> QuerySet[Event]:
    return Event.objects.filter(date_time__gt=timezone.now()).order_by("date_time")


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
        raise ValidationError({"event_code": ["An event with this event code already exists."]}) from exc


def update_event(event: Event, **validated_data) -> Event:
    try:
        with transaction.atomic():
            for field, value in validated_data.items():
                setattr(event, field, value)
            event.save()
            return event
    except IntegrityError as exc:
        raise ValidationError({"event_code": ["An event with this event code already exists."]}) from exc


def delete_event(event: Event) -> None:
    with transaction.atomic():
        event.delete()


def book_tickets(*, user, event_id, tickets: int) -> Booking:
    with transaction.atomic():
        try:
            event = Event.objects.select_for_update().get(id=event_id)
        except Event.DoesNotExist as exc:
            raise Http404("Event not found.") from exc

        if event.date_time <= timezone.now():
            raise ValidationError({"detail": "Cannot book tickets for an event that has already started."})

        if tickets > event.seats_available:
            raise ValidationError(
                {"tickets": [f"Only {event.seats_available} seat(s) available for this event."]}
            )

        event.seats_available -= tickets
        event.save(update_fields=["seats_available", "updated_at"])

        total_price = event.ticket_price * tickets
        return Booking.objects.create(
            user=user,
            event=event,
            tickets=tickets,
            total_price=total_price,
            status=Booking.Status.CONFIRMED,
        )


def add_event_seats(*, event_id, seats: int) -> Event:
    with transaction.atomic():
        try:
            event = Event.objects.select_for_update().get(id=event_id)
        except Event.DoesNotExist as exc:
            raise Http404("Event not found.") from exc

        event.seats_available += seats
        event.save(update_fields=["seats_available", "updated_at"])
        return event


def list_user_bookings(user) -> QuerySet[Booking]:
    return (
        Booking.objects.filter(user=user)
        .select_related("event")
        .order_by("-booked_at")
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
        if event.date_time <= timezone.now():
            raise ValidationError({"detail": "Cannot cancel a booking after the event has started."})

        booking.status = Booking.Status.CANCELLED
        booking.save(update_fields=["status"])

        event.seats_available += booking.tickets
        event.save(update_fields=["seats_available", "updated_at"])

        booking.event = event
        return booking