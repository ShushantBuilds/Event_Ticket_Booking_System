from decimal import Decimal
from django.utils import timezone
from rest_framework import serializers

from events.models import Booking, Event


class StrictPositiveIntegerField(serializers.IntegerField):
    """Rejects booleans and floats instead of silently coercing them to ints."""

    def to_internal_value(self, data):
        if isinstance(data, bool):
            self.fail("invalid")
        if isinstance(data, float):
            self.fail("invalid")
        return super().to_internal_value(data)


class EventSerializer(serializers.ModelSerializer):
    class Meta:
        model = Event
        fields = (
            "id",
            "event_code",
            "name",
            "venue",
            "category",
            "date_time",
            "ticket_price",
            "seats_available",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "created_at", "updated_at")

    def validate_event_code(self, value: str) -> str:
        normalized = value.strip().upper()
        if not normalized:
            raise serializers.ValidationError("Event code cannot be blank.")

        queryset = Event.objects.filter(event_code__iexact=normalized)
        if self.instance is not None:
            queryset = queryset.exclude(pk=self.instance.pk)
        if queryset.exists():
            raise serializers.ValidationError("An event with this event code already exists.")
        return normalized

    def validate_category(self, value: str) -> str:
        normalized = value.strip().lower()
        if not normalized:
            raise serializers.ValidationError("Category cannot be blank.")
        return normalized

    def validate_ticket_price(self, value: Decimal) -> Decimal:
        if value < Decimal("0.00"):
            raise serializers.ValidationError("Ticket price cannot be negative.")
        return value

    def validate_seats_available(self, value: int) -> int:
        if value < 0:
            raise serializers.ValidationError("Seats available cannot be negative.")
        return value


class EventSummarySerializer(serializers.ModelSerializer):
    class Meta:
        model = Event
        fields = (
            "id",
            "event_code",
            "name",
            "venue",
            "category",
            "date_time",
            "ticket_price",
        )
        read_only_fields = fields


class BookTicketsSerializer(serializers.Serializer):
    tickets = StrictPositiveIntegerField(min_value=1)


class AddSeatsSerializer(serializers.Serializer):
    seats = StrictPositiveIntegerField(min_value=1)


class BookingSerializer(serializers.ModelSerializer):
    user = serializers.UUIDField(source="user_id", read_only=True)
    event = EventSummarySerializer(read_only=True)
    can_cancel = serializers.SerializerMethodField()

    class Meta:
        model = Booking
        fields = (
            "id",
            "user",
            "event",
            "tickets",
            "total_price",
            "booked_at",
            "status",
            "can_cancel",
        )
        read_only_fields = fields

    def get_can_cancel(self, obj: Booking) -> bool:
        return (
            obj.status == Booking.Status.CONFIRMED
            and obj.event.date_time > timezone.now()
        )