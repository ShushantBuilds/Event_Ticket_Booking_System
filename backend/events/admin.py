from django.contrib import admin
from events.models import Booking, Event


@admin.register(Event)
class EventAdmin(admin.ModelAdmin):
    list_display = ("event_code", "name", "category", "venue", "date_time", "ticket_price", "seats_available")
    list_filter = ("category",)
    search_fields = ("event_code", "name", "venue")


@admin.register(Booking)
class BookingAdmin(admin.ModelAdmin):
    list_display = ("id", "user", "event", "tickets", "total_price", "status", "booked_at")
    list_filter = ("status",)
    search_fields = ("user__email", "event__event_code", "event__name")