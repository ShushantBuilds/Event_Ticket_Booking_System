from datetime import timedelta
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.utils import timezone

from events.models import Event, PromoCode

User = get_user_model()

DEMO_EVENTS = [
    # Concerts
    {
        "event_code": "CONC-2027-01",
        "name": "Midnight Indie Live",
        "venue": "NSCI Dome, Mumbai",
        "category": "concert",
        "days_ahead": 5,
        "hour": 19,
        "ticket_price": Decimal("1299.00"),
        "seats_available": 65,
    },
    {
        "event_code": "CONC-2027-02",
        "name": "Acoustic Rooftop Sessions",
        "venue": "Skyline Amphitheatre, Indore",
        "category": "concert",
        "days_ahead": 12,
        "hour": 18,
        "ticket_price": Decimal("799.00"),
        "seats_available": 12,
    },
    {
        "event_code": "CONC-2027-03",
        "name": "Electronic Sundowner Festival",
        "venue": "Vagator Hilltop, Goa",
        "category": "concert",
        "days_ahead": 28,
        "hour": 17,
        "ticket_price": Decimal("2499.00"),
        "seats_available": 140,
    },
    {
        "event_code": "CONC-2027-04",
        "name": "Classical Sitar & Tabla Evening",
        "venue": "Rabindra Sadan, Kolkata",
        "category": "concert",
        "days_ahead": 45,
        "hour": 19,
        "ticket_price": Decimal("899.00"),
        "seats_available": 80,
    },
    # Conferences
    {
        "event_code": "CONF-2027-01",
        "name": "PyCon India Builders Meetup",
        "venue": "NIMHANS Convention Centre, Bengaluru",
        "category": "conference",
        "days_ahead": 8,
        "hour": 10,
        "ticket_price": Decimal("1999.00"),
        "seats_available": 120,
    },
    {
        "event_code": "CONF-2027-02",
        "name": "Full-Stack & AI Systems Summit",
        "venue": "HICC Novotel, Hyderabad",
        "category": "conference",
        "days_ahead": 21,
        "hour": 9,
        "ticket_price": Decimal("2999.00"),
        "seats_available": 90,
    },
    {
        "event_code": "CONF-2027-03",
        "name": "Open Source Community Day",
        "venue": "Balewadi Tech Hub, Pune",
        "category": "conference",
        "days_ahead": 35,
        "hour": 10,
        "ticket_price": Decimal("0.00"),
        "seats_available": 150,
    },
    {
        "event_code": "CONF-2027-04",
        "name": "Cloud Native & Postgres Con",
        "venue": "CyberHub Auditorium, Gurugram",
        "category": "conference",
        "days_ahead": 60,
        "hour": 9,
        "ticket_price": Decimal("3499.00"),
        "seats_available": 10,
    },
    # Sports
    {
        "event_code": "SPRT-2027-01",
        "name": "Floodlight T20 Charity Clash",
        "venue": "Wankhede Stadium, Mumbai",
        "category": "sports",
        "days_ahead": 4,
        "hour": 19,
        "ticket_price": Decimal("1499.00"),
        "seats_available": 200,
    },
    {
        "event_code": "SPRT-2027-02",
        "name": "Pro Badminton Invitational Finals",
        "venue": "Gachibowli Indoor Stadium, Hyderabad",
        "category": "sports",
        "days_ahead": 16,
        "hour": 17,
        "ticket_price": Decimal("999.00"),
        "seats_available": 45,
    },
    {
        "event_code": "SPRT-2027-03",
        "name": "Sunrise Half Marathon & Expo",
        "venue": "Albert Hall Grounds, Jaipur",
        "category": "sports",
        "days_ahead": 40,
        "hour": 6,
        "ticket_price": Decimal("650.00"),
        "seats_available": 180,
    },
    # Theatre
    {
        "event_code": "THTR-2027-01",
        "name": "Prithvi Improv & Standup Gala",
        "venue": "Prithvi Theatre, Mumbai",
        "category": "theatre",
        "days_ahead": 2,
        "hour": 20,
        "ticket_price": Decimal("599.00"),
        "seats_available": 9,
    },
    {
        "event_code": "THTR-2027-02",
        "name": "The Clockmaker's Alibi (Stage Play)",
        "venue": "Kamani Auditorium, New Delhi",
        "category": "theatre",
        "days_ahead": 19,
        "hour": 19,
        "ticket_price": Decimal("1150.00"),
        "seats_available": 55,
    },
    {
        "event_code": "THTR-2027-03",
        "name": "Late Night Comedy Roast",
        "venue": "Indiranagar Social Stage, Bengaluru",
        "category": "theatre",
        "days_ahead": 52,
        "hour": 21,
        "ticket_price": Decimal("699.00"),
        "seats_available": 0,
    },
]


class Command(BaseCommand):
    help = "Seeds demo users, upcoming events, and promo codes without duplicating existing records."

    def add_arguments(self, parser):
        parser.add_argument(
            "--refresh-dates",
            action="store_true",
            help="Force-roll all active demo events forward to fresh future dates.",
        )

    def handle(self, *args, **options):
        now = timezone.now()
        force_refresh = options["refresh_dates"]

        # 1. Seed demo users only if they don't already exist
        demo_users = [
            ("admin@eventpulse.dev", "Admin User", "AdminPass!123", User.Role.ADMIN),
            ("aarav@eventpulse.dev", "Aarav Mehta", "UserPass!123", User.Role.USER),
        ]
        for email, full_name, password, role in demo_users:
            if not User.objects.filter(email=email).exists():
                User.objects.create_user(
                    email=email,
                    full_name=full_name,
                    password=password,
                    role=role,
                )
                self.stdout.write(self.style.SUCCESS(f"Created user: {email} ({role})"))

        # 2. Seed demo events (and revive any active demo event whose date has passed)
        created_count = 0
        refreshed_count = 0
        for spec in DEMO_EVENTS:
            target_dt = (now + timedelta(days=spec["days_ahead"])).replace(
                hour=spec["hour"], minute=0, second=0, microsecond=0
            )
            event, created = Event.objects.get_or_create(
                event_code=spec["event_code"],
                defaults={
                    "name": spec["name"],
                    "venue": spec["venue"],
                    "category": spec["category"],
                    "date_time": target_dt,
                    "ticket_price": spec["ticket_price"],
                    "seats_available": spec["seats_available"],
                    "status": Event.Status.ACTIVE,
                },
            )
            if created:
                created_count += 1
            elif event.status == Event.Status.ACTIVE and (
                force_refresh or event.date_time <= now
            ):
                event.date_time = target_dt
                event.save(update_fields=["date_time", "updated_at"])
                refreshed_count += 1

        # 3. Seed demo promo codes with a 90-day validity window
        demo_promos = [
            {
                "code": "EARLY20",
                "description": "20% off your cart (up to ₹500)",
                "discount_type": PromoCode.DiscountType.PERCENTAGE,
                "discount_value": Decimal("20.00"),
                "max_discount_amount": Decimal("500.00"),
                "min_tickets": 1,
                "max_redemptions": 500,
                "per_user_limit": 5,
            },
            {
                "code": "FLAT250",
                "description": "Flat ₹250 off when booking 2 or more tickets",
                "discount_type": PromoCode.DiscountType.FIXED,
                "discount_value": Decimal("250.00"),
                "max_discount_amount": None,
                "min_tickets": 2,
                "max_redemptions": 500,
                "per_user_limit": 5,
            },
            {
                "code": "FREE100",
                "description": "100% complimentary test pass",
                "discount_type": PromoCode.DiscountType.PERCENTAGE,
                "discount_value": Decimal("100.00"),
                "max_discount_amount": None,
                "min_tickets": 1,
                "max_redemptions": 100,
                "per_user_limit": 5,
            },
        ]
        promo_expiry = now + timedelta(days=90)
        for p in demo_promos:
            promo, p_created = PromoCode.objects.get_or_create(
                code=p["code"],
                defaults={
                    **p,
                    "valid_from": now - timedelta(days=1),
                    "valid_until": promo_expiry,
                    "is_active": True,
                },
            )
            if not p_created and (
                force_refresh or (promo.valid_until and promo.valid_until <= now)
            ):
                promo.valid_until = promo_expiry
                promo.is_active = True
                promo.save(update_fields=["valid_until", "is_active", "updated_at"])

        self.stdout.write(
            self.style.SUCCESS(
                f"Seed complete: {created_count} new event(s) added, "
                f"{refreshed_count} expired event(s) refreshed."
            )
        )