from django.urls import path
from events.views import (
    BookingCancelView,
    EventAddSeatsView,
    EventBookView,
    EventDetailView,
    EventListCreateView,
    EventSearchView,
    MyBookingsListView,
)

urlpatterns = [
    path("events", EventListCreateView.as_view(), name="event-list-create"),
    path("events/search", EventSearchView.as_view(), name="event-search"),
    path("events/<uuid:event_id>", EventDetailView.as_view(), name="event-detail"),
    path("events/<uuid:event_id>/book", EventBookView.as_view(), name="event-book"),
    path("events/<uuid:event_id>/add-seats", EventAddSeatsView.as_view(), name="event-add-seats"),
    path("bookings/me", MyBookingsListView.as_view(), name="my-bookings"),
    path("bookings/<uuid:booking_id>/cancel", BookingCancelView.as_view(), name="booking-cancel"),
]