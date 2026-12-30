from decimal import Decimal
from rest_framework import serializers

from events.models import Booking, Event, PaymentTransaction, PromoCode, CartItem, CheckoutOrder, AuditLog, Notification
from events.refunds import evaluate_cancellation
from events.tickets import build_ticket_qr_payload
from django.contrib.auth.password_validation import validate_password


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
            "status",
            "cancelled_at",
            "cancellation_reason",
            "created_at",
            "updated_at",
        )
        read_only_fields = (
            "id",
            "status",
            "cancelled_at",
            "cancellation_reason",
            "created_at",
            "updated_at",
        )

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
            "status",
            "cancellation_reason",
        )
        read_only_fields = fields


class BookTicketsSerializer(serializers.Serializer):
    tickets = StrictPositiveIntegerField(min_value=1)
    promo_code = serializers.CharField(
        max_length=40, required=False, allow_blank=True, default=""
    )


class AddSeatsSerializer(serializers.Serializer):
    seats = StrictPositiveIntegerField(min_value=1)


class ReleaseRefundSerializer(serializers.Serializer):
    note = serializers.CharField(
        max_length=255, required=False, allow_blank=True, default=""
    )


class CheckInInputSerializer(serializers.Serializer):
    code = serializers.CharField(max_length=255)


class CancelEventSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=255)
    auto_release_refunds = serializers.BooleanField(required=False, default=False)

    def validate_reason(self, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise serializers.ValidationError("Cancellation reason cannot be blank.")
        return cleaned


class PromoPreviewSerializer(serializers.Serializer):
    tickets = StrictPositiveIntegerField(min_value=1)
    promo_code = serializers.CharField(max_length=40)


class PromoCodeSerializer(serializers.ModelSerializer):
    event_code = serializers.CharField(
        source="event.event_code", read_only=True, default=None
    )
    event_name = serializers.CharField(
        source="event.name", read_only=True, default=None
    )

    class Meta:
        model = PromoCode
        fields = (
            "id",
            "code",
            "description",
            "discount_type",
            "discount_value",
            "max_discount_amount",
            "event",
            "event_code",
            "event_name",
            "min_tickets",
            "max_redemptions",
            "redemptions_count",
            "per_user_limit",
            "valid_from",
            "valid_until",
            "is_active",
            "created_at",
            "updated_at",
        )
        read_only_fields = ("id", "redemptions_count", "created_at", "updated_at")

    def validate_code(self, value: str) -> str:
        normalized = value.strip().upper()
        if not normalized or " " in normalized:
            raise serializers.ValidationError(
                "Promo code must be non-empty and cannot contain spaces."
            )
        qs = PromoCode.objects.filter(code__iexact=normalized)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError(
                "A promo code with this code already exists."
            )
        return normalized

    def validate(self, attrs):
        discount_type = attrs.get(
            "discount_type",
            self.instance.discount_type
            if self.instance
            else PromoCode.DiscountType.PERCENTAGE,
        )
        discount_value = attrs.get(
            "discount_value",
            self.instance.discount_value if self.instance else None,
        )
        max_discount = attrs.get(
            "max_discount_amount",
            self.instance.max_discount_amount if self.instance else None,
        )
        valid_from = attrs.get(
            "valid_from", self.instance.valid_from if self.instance else None
        )
        valid_until = attrs.get(
            "valid_until", self.instance.valid_until if self.instance else None
        )

        if discount_value is not None and discount_value <= Decimal("0.00"):
            raise serializers.ValidationError(
                {"discount_value": ["Discount value must be greater than 0."]}
            )
        if (
            discount_type == PromoCode.DiscountType.PERCENTAGE
            and discount_value is not None
            and discount_value > Decimal("100.00")
        ):
            raise serializers.ValidationError(
                {"discount_value": ["Percentage discount cannot exceed 100%."]}
            )
        if max_discount is not None and max_discount <= Decimal("0.00"):
            raise serializers.ValidationError(
                {"max_discount_amount": ["Max discount cap must be greater than 0."]}
            )
        if valid_from and valid_until and valid_until <= valid_from:
            raise serializers.ValidationError(
                {"valid_until": ["Expiry time must be after valid_from."]}
            )
        return attrs


class PaymentTransactionSerializer(serializers.ModelSerializer):
    class Meta:
        model = PaymentTransaction
        fields = (
            "id",
            "gateway_order_id",
            "gateway_payment_id",
            "amount",
            "method",
            "payment_details",
            "status",
            "failure_reason",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class ConfirmPaymentSerializer(serializers.Serializer):
    method = serializers.ChoiceField(
        choices=[
            PaymentTransaction.Method.UPI,
            PaymentTransaction.Method.CARD,
            PaymentTransaction.Method.NETBANKING,
        ]
    )
    outcome = serializers.ChoiceField(
        choices=["success", "decline", "timeout"],
        required=False,
        default="success",
    )
    upi_id = serializers.CharField(
        max_length=80, required=False, allow_blank=True, default=""
    )
    card_last4 = serializers.CharField(
        max_length=19, required=False, allow_blank=True, default=""
    )
    bank_name = serializers.CharField(
        max_length=80, required=False, allow_blank=True, default=""
    )


class BookingSerializer(serializers.ModelSerializer):
    user = serializers.UUIDField(source="user_id", read_only=True)
    event = EventSummarySerializer(read_only=True)
    can_cancel = serializers.SerializerMethodField()
    cancellation_blocked_reason = serializers.SerializerMethodField()
    refund_preview = serializers.SerializerMethodField()
    is_checked_in = serializers.SerializerMethodField()
    qr_payload = serializers.SerializerMethodField()
    subtotal_price = serializers.SerializerMethodField()
    payment = serializers.SerializerMethodField()

    class Meta:
        model = Booking
        fields = (
            "id",
            "user",
            "event",
            "tickets",
            "subtotal_price",
            "discount_amount",
            "total_price",
            "promo_code_snapshot",
            "booked_at",
            "status",
            "hold_expires_at",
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
            "payment",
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

    def get_payment(self, obj: Booking):
        payments = list(obj.payments.all())
        if not payments:
            return None
        return PaymentTransactionSerializer(payments[0]).data

    def get_subtotal_price(self, obj: Booking) -> str:
        value = obj.subtotal_price if obj.subtotal_price is not None else obj.total_price
        return f"{value:.2f}"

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

class CartItemWriteSerializer(serializers.Serializer):
    event_id = serializers.UUIDField()
    tickets = StrictPositiveIntegerField(min_value=1)


class CartItemUpdateSerializer(serializers.Serializer):
    tickets = serializers.IntegerField(min_value=0)


class CartPromoPreviewSerializer(serializers.Serializer):
    promo_code = serializers.CharField(max_length=40)


class CheckoutOrderCreateSerializer(serializers.Serializer):
    promo_code = serializers.CharField(
        max_length=40, required=False, allow_blank=True, default=""
    )


class RazorpayVerifySerializer(serializers.Serializer):
    razorpay_order_id = serializers.CharField(max_length=64)
    razorpay_payment_id = serializers.CharField(max_length=64)
    razorpay_signature = serializers.CharField(max_length=128)


class CheckoutOrderSerializer(serializers.ModelSerializer):
    bookings = BookingSerializer(many=True, read_only=True)

    class Meta:
        model = CheckoutOrder
        fields = (
            "id",
            "receipt",
            "razorpay_order_id",
            "razorpay_payment_id",
            "subtotal_price",
            "discount_amount",
            "total_price",
            "currency",
            "promo_code_snapshot",
            "status",
            "hold_expires_at",
            "paid_at",
            "created_at",
            "bookings",
        )
        read_only_fields = fields

class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = (
            "id",
            "kind",
            "title",
            "message",
            "link",
            "is_read",
            "created_at",
        )
        read_only_fields = fields


class AuditLogSerializer(serializers.ModelSerializer):
    actor_name = serializers.CharField(source="actor.full_name", read_only=True, default="System")
    actor_email = serializers.CharField(source="actor.email", read_only=True, default="")

    class Meta:
        model = AuditLog
        fields = (
            "id",
            "actor_name",
            "actor_email",
            "action",
            "target_type",
            "target_id",
            "summary",
            "metadata",
            "created_at",
        )
        read_only_fields = fields