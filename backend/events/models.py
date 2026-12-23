import uuid
from django.conf import settings
from django.db import models
from django.db.models.functions import Lower
from decimal import Decimal

from events.tickets import generate_pass_code


class Event(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "active", "Active"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event_code = models.CharField(max_length=50)
    name = models.CharField(max_length=255)
    venue = models.CharField(max_length=255)
    category = models.CharField(max_length=50)
    date_time = models.DateTimeField()
    ticket_price = models.DecimalField(max_digits=10, decimal_places=2)
    seats_available = models.IntegerField()
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.ACTIVE,
    )
    cancelled_at = models.DateTimeField(null=True, blank=True)
    cancellation_reason = models.CharField(max_length=255, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["date_time"]
        constraints = [
            models.UniqueConstraint(
                Lower("event_code"),
                name="unique_event_code_ci",
            ),
            models.CheckConstraint(
                condition=models.Q(seats_available__gte=0),
                name="event_seats_non_negative",
            ),
            models.CheckConstraint(
                condition=models.Q(ticket_price__gte=0),
                name="event_price_non_negative",
            ),
        ]
        indexes = [
            models.Index(fields=["date_time"], name="idx_event_date_time"),
            models.Index(fields=["status", "date_time"], name="idx_event_status_date"),
            models.Index(fields=["category", "date_time"], name="idx_event_cat_date"),
            models.Index(fields=["ticket_price"], name="idx_event_price"),
            models.Index(fields=["venue"], name="idx_event_venue"),
        ]

    def __str__(self) -> str:
        return f"[{self.event_code}] {self.name}"

class PromoCode(models.Model):
    class DiscountType(models.TextChoices):
        PERCENTAGE = "percentage", "Percentage"
        FIXED = "fixed", "Fixed Amount"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=40)
    description = models.CharField(max_length=255, blank=True, default="")
    discount_type = models.CharField(
        max_length=20,
        choices=DiscountType.choices,
        default=DiscountType.PERCENTAGE,
    )
    discount_value = models.DecimalField(max_digits=10, decimal_places=2)
    max_discount_amount = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True
    )
    event = models.ForeignKey(
        Event,
        null=True,
        blank=True,
        on_delete=models.CASCADE,
        related_name="promo_codes",
    )
    min_tickets = models.PositiveIntegerField(default=1)
    max_redemptions = models.PositiveIntegerField(null=True, blank=True)
    redemptions_count = models.PositiveIntegerField(default=0)
    per_user_limit = models.PositiveIntegerField(default=1)
    valid_from = models.DateTimeField(null=True, blank=True)
    valid_until = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(
                Lower("code"),
                name="unique_promo_code_ci",
            ),
            models.CheckConstraint(
                condition=models.Q(discount_value__gt=0),
                name="promo_discount_value_positive",
            ),
            models.CheckConstraint(
                condition=~models.Q(discount_type="percentage")
                | models.Q(discount_value__lte=100),
                name="promo_percentage_max_100",
            ),
            models.CheckConstraint(
                condition=models.Q(max_discount_amount__isnull=True)
                | models.Q(max_discount_amount__gt=0),
                name="promo_max_discount_positive",
            ),
            models.CheckConstraint(
                condition=models.Q(min_tickets__gte=1),
                name="promo_min_tickets_at_least_one",
            ),
            models.CheckConstraint(
                condition=models.Q(per_user_limit__gte=1),
                name="promo_per_user_limit_at_least_one",
            ),
            models.CheckConstraint(
                condition=models.Q(max_redemptions__isnull=True)
                | (
                    models.Q(max_redemptions__gte=1)
                    & models.Q(redemptions_count__lte=models.F("max_redemptions"))
                ),
                name="promo_redemptions_within_cap",
            ),
        ]
        indexes = [
            models.Index(fields=["is_active", "valid_until"], name="idx_promo_active_valid"),
        ]

    def __str__(self) -> str:
        return f"{self.code} ({self.discount_type}: {self.discount_value})"

class Booking(models.Model):
    class Status(models.TextChoices):
        CONFIRMED = "confirmed", "Confirmed"
        CANCELLED = "cancelled", "Cancelled"

    class RefundStatus(models.TextChoices):
        NONE = "none", "None"
        PENDING = "pending", "Pending"
        PROCESSED = "processed", "Processed"
        FAILED = "failed", "Failed"
        NOT_APPLICABLE = "not_applicable", "Not Applicable"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="bookings",
    )
    event = models.ForeignKey(
        Event,
        on_delete=models.CASCADE,
        related_name="bookings",
    )
    tickets = models.PositiveIntegerField()
    total_price = models.DecimalField(max_digits=12, decimal_places=2)
    subtotal_price = models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True
    )
    discount_amount = models.DecimalField(
        max_digits=12, decimal_places=2, default=Decimal("0.00")
    )
    promo_code = models.ForeignKey(
        PromoCode,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="bookings",
    )
    promo_code_snapshot = models.CharField(max_length=40, blank=True, default="")
    booked_at = models.DateTimeField(auto_now_add=True)
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.CONFIRMED,
    )
    pass_code = models.CharField(
        max_length=24, unique=True, null=True, blank=True
    )
    checked_in_at = models.DateTimeField(null=True, blank=True)
    checked_in_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="checked_in_bookings",
    )
    cancelled_at = models.DateTimeField(null=True, blank=True)
    refund_percentage = models.DecimalField(
        max_digits=5, decimal_places=2, null=True, blank=True
    )
    refund_amount = models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True
    )
    cancellation_charge = models.DecimalField(
        max_digits=12, decimal_places=2, null=True, blank=True
    )
    refund_status = models.CharField(
        max_length=20,
        choices=RefundStatus.choices,
        default=RefundStatus.NONE,
    )
    refund_reason = models.CharField(max_length=160, blank=True, default="")
    refund_reference = models.CharField(max_length=40, blank=True, default="")
    refunded_at = models.DateTimeField(null=True, blank=True)
    refunded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="released_refunds",
    )
    refund_note = models.CharField(max_length=255, blank=True, default="")

    class Meta:
        ordering = ["-booked_at"]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(tickets__gte=1),
                name="booking_tickets_at_least_one",
            ),
            models.CheckConstraint(
                condition=models.Q(total_price__gte=0),
                name="booking_total_price_non_negative",
            ),
            models.CheckConstraint(
                condition=models.Q(refund_amount__isnull=True)
                | models.Q(refund_amount__gte=0, refund_amount__lte=models.F("total_price")),
                name="booking_refund_within_total",
            ),
            models.CheckConstraint(
                condition=models.Q(cancellation_charge__isnull=True)
                | models.Q(
                    cancellation_charge__gte=0,
                    cancellation_charge__lte=models.F("total_price"),
                ),
                name="booking_charge_within_total",
            ),
            models.CheckConstraint(
                condition=models.Q(refund_percentage__isnull=True)
                | models.Q(refund_percentage__gte=0, refund_percentage__lte=100),
                name="booking_refund_pct_bounds",
            ),
            models.CheckConstraint(
                condition=models.Q(discount_amount__gte=0),
                name="booking_discount_non_negative",
            ),
            models.CheckConstraint(
                condition=models.Q(subtotal_price__isnull=True)
                | models.Q(discount_amount__lte=models.F("subtotal_price")),
                name="booking_discount_within_subtotal",
            ),
        ]
        indexes = [
            models.Index(fields=["user", "-booked_at"], name="idx_booking_user_date"),
            models.Index(fields=["event", "status"], name="idx_booking_event_status"),
            models.Index(
                fields=["status", "refund_status", "-cancelled_at"],
                name="idx_booking_refund_queue",
            ),
            models.Index(
                fields=["event", "-checked_in_at"],
                name="idx_booking_event_checkin",
            ),
            models.Index(fields=["user", "promo_code"], name="idx_booking_user_promo"),
        ]

    def save(self, *args, **kwargs):
        if not self.pass_code and (self._state.adding or kwargs.get("update_fields") is None):
            self.pass_code = generate_pass_code()
        super().save(*args, **kwargs)

    def __str__(self) -> str:
        return f"{self.user.email} -> {self.event.event_code} ({self.tickets}x, {self.status})"