from events.filters import EventSearchFilter
from django.db import IntegrityError, transaction
from django.db.models import QuerySet
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from events.models import Event


def list_upcoming_events() -> QuerySet[Event]:
    return Event.objects.filter(date_time__gt=timezone.now()).order_by("date_time")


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

def search_events(query_params) -> QuerySet[Event]:
    base_queryset = list_upcoming_events()
    filterset = EventSearchFilter(data=query_params, queryset=base_queryset)
    if not filterset.is_valid():
        raise ValidationError(filterset.errors)
    return filterset.qs.order_by("date_time")