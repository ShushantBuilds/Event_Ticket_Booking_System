from datetime import timedelta
from decimal import Decimal
import os

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.utils import timezone

from events.models import Event

User = get_user_model()


class Command(BaseCommand):
    help = "Seeds an admin account, demo user account, and realistic upcoming events (idempotent)."

    def handle(self, *args, **options):
        admin_email = os.getenv("SEED_ADMIN_EMAIL", "admin@eventpulse.dev")
        admin_password = os.getenv("SEED_ADMIN_PASSWORD", "AdminPass!123")
        demo_email = os.getenv("SEED_USER_EMAIL", "demo@eventpulse.dev")
        demo_password = os.getenv("SEED_USER_PASSWORD", "DemoPass!123")

        if not User.objects.filter(email=admin_email).exists():
            User.objects.create_superuser(
                email=admin_email,
                full_name="EventPulse Admin",
                password=admin_password,
            )
            self.stdout.write(self.style.SUCCESS(f"Created admin user: {admin_email}"))

        if not User.objects.filter(email=demo_email).exists():
            User.objects.create_user(
                email=demo_email,
                full_name="Demo Attendee",
                password=demo_password,
            )
            self.stdout.write(self.style.SUCCESS(f"Created demo user: {demo_email}"))

        now = timezone.now()
        sample_events = [
            {
                "event_code": "CONC-2027-IND",
                "name": "Acoustic Sunset Sessions",
                "venue": "Phoenix Citadel Amphitheatre, Indore",
                "category": "concert",
                "date_time": now + timedelta(days=5, hours=6),
                "ticket_price": Decimal("799.00"),
                "seats_available": 140,
            },
            {
                "event_code": "CONF-2027-PY",
                "name": "Django & Systems Architecture Summit",
                "venue": "Bengaluru International Exhibition Centre",
                "category": "conference",
                "date_time": now + timedelta(days=12, hours=2),
                "ticket_price": Decimal("2499.00"),
                "seats_available": 320,
            },
            {
                "event_code": "SPRT-2027-T20",
                "name": "Central India T20 Night Cup",
                "venue": "Holkar Cricket Stadium, Indore",
                "category": "sports",
                "date_time": now + timedelta(days=18, hours=8),
                "ticket_price": Decimal("1250.00"),
                "seats_available": 8,  # Low-seat urgency state
            },
            {
                "event_code": "THTR-2027-IMP",
                "name": "Midnight Improv & Standup Gala",
                "venue": "Prithvi Theatre, Mumbai",
                "category": "theatre",
                "date_time": now + timedelta(days=9, hours=5),
                "ticket_price": Decimal("599.00"),
                "seats_available": 0,  # Sold-out disabled button state
            },
            {
                "event_code": "CONC-2027-JAZZ",
                "name": "Courtyard Jazz Quartet Live",
                "venue": "Banyan Courtyard, Pune",
                "category": "concert",
                "date_time": now + timedelta(days=22, hours=7),
                "ticket_price": Decimal("1100.00"),
                "seats_available": 65,
            },
            {
                "event_code": "CONF-2027-AI",
                "name": "Applied AI & Production Engineering Conf",
                "venue": "HITEX Convention Centre, Hyderabad",
                "category": "conference",
                "date_time": now + timedelta(days=30, hours=1),
                "ticket_price": Decimal("3200.00"),
                "seats_available": 200,
            },
            {
                "event_code": "THTR-2027-CLSC",
                "name": "The Glass Menagerie — Stage Revival",
                "venue": "Kamani Auditorium, New Delhi",
                "category": "theatre",
                "date_time": now + timedelta(days=15, hours=6),
                "ticket_price": Decimal("850.00"),
                "seats_available": 90,
            },
            {
                "event_code": "SPRT-2027-RUN",
                "name": "City Half-Marathon & Expo 2027",
                "venue": "Nehru Stadium Grounds, Indore",
                "category": "sports",
                "date_time": now + timedelta(days=40),
                "ticket_price": Decimal("450.00"),
                "seats_available": 500,
            },
        ]

        created_count = 0
        for item in sample_events:
            _, created = Event.objects.get_or_create(
                event_code=item["event_code"],
                defaults=item,
            )
            if created:
                created_count += 1

        self.stdout.write(
            self.style.SUCCESS(f"Seed complete: {created_count} new event(s) added.")
        )