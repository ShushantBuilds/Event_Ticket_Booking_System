from django.urls import path
from events.views import EventDetailView, EventListCreateView

urlpatterns = [
    path("events", EventListCreateView.as_view(), name="event-list-create"),
    path("events/<uuid:event_id>", EventDetailView.as_view(), name="event-detail"),
]