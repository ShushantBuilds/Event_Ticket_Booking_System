from decimal import Decimal
from rest_framework import serializers

from events.models import Booking, Event
from events.refunds import evaluate_cancellation

from events.tickets import build_ticket_qr_payload


class CheckInInputSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=255)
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
            raise serializers.ValidationError(
                "An event with this event code already exists."
            )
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


class ReleaseRefundSerializer(serializers.Serializer):
    note = serializers.CharField(max_length=255, required=False, allow_blank=True, default="")


class BookingSerializer(serializers.ModelSerializer):
    user = serializers.UUIDField(source="user_id", read_only=True)
    event = EventSummarySerializer(read_only=True)
    can_cancel = serializers.SerializerMethodField()
    cancellation_blocked_reason = serializers.SerializerMethodField()
    refund_preview = serializers.SerializerMethodField()
    is_checked_in = serializers.SerializerMethodField()
    qr_payload = serializers.SerializerMethodField()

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
            "pass_code",
            "qr_payload",
            "is_checked_in",
            "checked_in_at",
            "can_cancel",
            "cancellation_blocked_reason",
            "refund_preview",
            "cancelled_at",
            "refund_percentage",
            "refund_amount",
            "cancellation_charge",
            "refund_status",
            "refund_reason",
            "refund_reference",
            "refunded_at",
            "refund_note",
        )
        read_only_fields = fields

    def _quote(self, obj: Booking):
        if obj.status != Booking.Status.CONFIRMED:
            return None
        return evaluate_cancellation(
            total_price=obj.total_price,
            event_start=obj.event.date_time,
            booked_at=obj.booked_at,
            is_checked_in=obj.checked_in_at is not None,
        )

    def get_is_checked_in(self, obj: Booking) -> bool:
        return obj.checked_in_at is not None

    def get_qr_payload(self, obj: Booking) -> str | None:
        if obj.status != Booking.Status.CONFIRMED or not obj.pass_code:
            return None
        return build_ticket_qr_payload(booking_id=obj.id, pass_code=obj.pass_code)

    def get_can_cancel(self, obj: Booking) -> bool:
        quote = self._quote(obj)
        return bool(quote and quote.is_cancellable)

    def get_cancellation_blocked_reason(self, obj: Booking) -> str | None:
        quote = self._quote(obj)
        if quote is None or quote.is_cancellable:
            return None
        return quote.blocked_reason

    def get_refund_preview(self, obj: Booking):
        quote = self._quote(obj)
        if quote is None or not quote.is_cancellable:
            return None
        return {
            "refund_percentage": f"{quote.refund_percentage:.2f}",
            "refund_amount": f"{quote.refund_amount:.2f}",
            "cancellation_charge": f"{quote.cancellation_charge:.2f}",
            "policy_label": quote.policy_label,
            "is_grace_period": quote.is_grace_period,
        }


class AdminCancellationSerializer(BookingSerializer):
    customer = serializers.SerializerMethodField()
    refunded_by_name = serializers.SerializerMethodField()

    class Meta(BookingSerializer.Meta):
        fields = BookingSerializer.Meta.fields + ("customer", "refunded_by_name")
        read_only_fields = fields

    def get_customer(self, obj: Booking) -> dict:
        return {
            "id": str(obj.user_id),
            "full_name": obj.user.full_name,
            "email": obj.user.email,
        }

    def get_refunded_by_name(self, obj: Booking) -> str | None:
        if obj.refunded_by is None:
            return None
        return obj.refunded_by.full_name

class AdminCheckInSerializer(BookingSerializer):
    customer = serializers.SerializerMethodField()
    checked_in_by_name = serializers.SerializerMethodField()

    class Meta(BookingSerializer.Meta):
        fields = BookingSerializer.Meta.fields + ("customer", "checked_in_by_name")
        read_only_fields = fields

    def get_customer(self, obj: Booking) -> dict:
        return {
            "id": str(obj.user_id),
            "full_name": obj.user.full_name,
            "email": obj.user.email,
        }

    def get_checked_in_by_name(self, obj: Booking) -> str | None:
        if obj.checked_in_by is None:
            return None
        return obj.checked_in_by.full_name