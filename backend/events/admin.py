from django.contrib import admin, messages
from rest_framework.exceptions import ValidationError

from events.models import Booking, Event, PromoCode, PaymentTransaction
from events.services import release_booking_refund


@admin.register(Event)
class EventAdmin(admin.ModelAdmin):
    list_display = ("event_code", "name", "category", "date_time", "ticket_price", "seats_available", "status")
    list_filter = ("category", "status")
    search_fields = ("event_code", "name", "venue")


@admin.register(Booking)
class BookingAdmin(admin.ModelAdmin):
    list_display = (
        "id",
        "user",
        "event",
        "tickets",
        "total_price",
        "status",
        "refund_amount",
        "refund_status",
        "refund_reference",
        "cancelled_at",
        "pass_code",
        "checked_in_at",
    )
    list_filter = ("status", "refund_status")
    search_fields = ("user__email", "event__event_code", "event__name", "refund_reference", "pass_code")
    readonly_fields = (
        "booked_at",
        "cancelled_at",
        "refunded_at",
        "refunded_by",
        "refund_reference",
        "pass_code",
        "checked_in_at",
        "checked_in_by",
        "cancelled_at",
    )
    actions = ["release_selected_refunds"]

    @admin.action(description="Release pending refunds for selected bookings")
    def release_selected_refunds(self, request, queryset):
        released = 0
        skipped = 0
        for booking in queryset:
            try:
                release_booking_refund(
                    admin_user=request.user,
                    booking_id=booking.id,
                    note="Released via Django Admin",
                )
                released += 1
            except ValidationError:
                skipped += 1

        if released:
            self.message_user(
                request,
                f"Released {released} pending refund(s).",
                level=messages.SUCCESS,
            )
        if skipped:
            self.message_user(
                request,
                f"Skipped {skipped} booking(s) not in pending refund status.",
                level=messages.WARNING,
            )

@admin.register(PromoCode)
class PromoCodeAdmin(admin.ModelAdmin):
    list_display = (
        "code",
        "discount_type",
        "discount_value",
        "event",
        "redemptions_count",
        "max_redemptions",
        "is_active",
        "valid_until",
    )
    list_filter = ("is_active", "discount_type")
    search_fields = ("code", "description")
    readonly_fields = ("redemptions_count", "created_at", "updated_at")

@admin.register(PaymentTransaction)
class PaymentTransactionAdmin(admin.ModelAdmin):
    list_display = (
        "gateway_order_id",
        "gateway_payment_id",
        "user",
        "amount",
        "method",
        "status",
        "created_at",
    )
    list_filter = ("status", "method")
    search_fields = ("gateway_order_id", "gateway_payment_id", "user__email")
    readonly_fields = ("created_at", "updated_at")