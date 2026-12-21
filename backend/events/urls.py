from django.urls import path
from events.views import (
    AdminCancellationListView,
    AdminReleaseRefundView,
    BookingCancelView,
    EventAddSeatsView,
    EventBookView,
    EventDetailView,
    EventListCreateView,
    EventSearchView,
    MyBookingsListView,
    AdminVerifyTicketView,
    AdminCheckInView,
    AdminCheckInListView,
)

urlpatterns = [
    path("events", EventListCreateView.as_view(), name="event-list-create"),
    path("events/search", EventSearchView.as_view(), name="event-search"),
    path("events/<uuid:event_id>", EventDetailView.as_view(), name="event-detail"),
    path("events/<uuid:event_id>/book", EventBookView.as_view(), name="event-book"),
    path("events/<uuid:event_id>/add-seats", EventAddSeatsView.as_view(), name="event-add-seats"),
    path("bookings/me", MyBookingsListView.as_view(), name="my-bookings"),
    path("bookings/<uuid:booking_id>/cancel", BookingCancelView.as_view(), name="booking-cancel"),
    path("admin/cancellations", AdminCancellationListView.as_view(), name="admin-cancellations"),
    path(
        "admin/bookings/<uuid:booking_id>/release-refund",
        AdminReleaseRefundView.as_view(),
        name="admin-release-refund",
    ),
    path("admin/check-in/verify", AdminVerifyTicketView.as_view(), name="admin-check-in-verify"),
    path("admin/check-in", AdminCheckInView.as_view(), name="admin-check-in"),
    path("admin/check-ins", AdminCheckInListView.as_view(), name="admin-check-ins"),
]