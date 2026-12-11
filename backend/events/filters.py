from datetime import datetime, time, timezone as dt_timezone
from decimal import Decimal

import django_filters
from django import forms
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime

from events.models import Event


class FlexibleDateTimeField(forms.DateTimeField):
    """Accepts both full ISO-8601 datetimes and plain YYYY-MM-DD dates."""

    def __init__(self, *args, end_of_day: bool = False, **kwargs):
        self.end_of_day = end_of_day
        super().__init__(*args, **kwargs)

    def to_python(self, value):
        if value in self.empty_values:
            return None
        if isinstance(value, str):
            stripped = value.strip()

            parsed_date = parse_date(stripped)
            if parsed_date is not None:
                boundary = time.max if self.end_of_day else time.min
                return timezone.make_aware(
                    datetime.combine(parsed_date, boundary),
                    dt_timezone.utc,
                )

            parsed_dt = parse_datetime(stripped)
            if parsed_dt is not None:
                if timezone.is_naive(parsed_dt):
                    parsed_dt = timezone.make_aware(parsed_dt, dt_timezone.utc)
                return parsed_dt

            raise forms.ValidationError(
                "Enter a valid date (YYYY-MM-DD) or ISO-8601 datetime."
            )
        return super().to_python(value)


class FlexibleDateTimeFilter(django_filters.Filter):
    field_class = FlexibleDateTimeField


class EventSearchForm(forms.Form):
    def clean(self):
        cleaned_data = super().clean()

        min_price = cleaned_data.get("min_price")
        max_price = cleaned_data.get("max_price")
        if min_price is not None and max_price is not None and min_price > max_price:
            self.add_error("min_price", "min_price cannot be greater than max_price.")

        start_date = cleaned_data.get("start_date")
        end_date = cleaned_data.get("end_date")
        if start_date is not None and end_date is not None and start_date > end_date:
            self.add_error("start_date", "start_date cannot be after end_date.")

        return cleaned_data


class EventSearchFilter(django_filters.FilterSet):
    name = django_filters.CharFilter(field_name="name", lookup_expr="icontains")
    venue = django_filters.CharFilter(field_name="venue", lookup_expr="icontains")
    category = django_filters.CharFilter(field_name="category", lookup_expr="iexact")
    start_date = FlexibleDateTimeFilter(
        field_name="date_time", lookup_expr="gte", end_of_day=False
    )
    end_date = FlexibleDateTimeFilter(
        field_name="date_time", lookup_expr="lte", end_of_day=True
    )
    min_price = django_filters.NumberFilter(
        field_name="ticket_price", lookup_expr="gte", min_value=Decimal("0.00")
    )
    max_price = django_filters.NumberFilter(
        field_name="ticket_price", lookup_expr="lte", min_value=Decimal("0.00")
    )

    class Meta:
        model = Event
        form = EventSearchForm
        fields = [
            "name",
            "venue",
            "category",
            "start_date",
            "end_date",
            "min_price",
            "max_price",
        ]