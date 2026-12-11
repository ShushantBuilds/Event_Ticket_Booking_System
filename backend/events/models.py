import uuid
from django.db import models
from django.db.models.functions import Lower


class Event(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    event_code = models.CharField(max_length=50)
    name = models.CharField(max_length=255)
    venue = models.CharField(max_length=255)
    category = models.CharField(max_length=50)
    date_time = models.DateTimeField()
    ticket_price = models.DecimalField(max_digits=10, decimal_places=2)
    seats_available = models.IntegerField()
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
            models.Index(fields=["category", "date_time"], name="idx_event_cat_date"),
            models.Index(fields=["ticket_price"], name="idx_event_price"),
            models.Index(fields=["venue"], name="idx_event_venue"),
        ]

    def __str__(self) -> str:
        return f"[{self.event_code}] {self.name}"