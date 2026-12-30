from django.core.management.base import BaseCommand
from events.payments import reclaim_expired_holds


class Command(BaseCommand):
    help = "Reclaims expired PENDING_PAYMENT seat holds and restores seat & promo inventory."

    def handle(self, *args, **options):
        reclaimed = reclaim_expired_holds()
        self.stdout.write(
            self.style.SUCCESS(f"Reclaimed {reclaimed} expired seat hold(s).")
        )