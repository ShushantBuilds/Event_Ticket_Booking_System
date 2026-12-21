from dataclasses import dataclass
from datetime import timedelta
from decimal import Decimal, ROUND_HALF_UP
import secrets

from django.utils import timezone

CENT = Decimal("0.01")
GRACE_PERIOD = timedelta(minutes=30)
CANCELLATION_CUTOFF = timedelta(hours=2)

# (minimum time remaining before event start, refund %, human-readable tier label)
STANDARD_REFUND_TIERS = (
    (timedelta(days=7), Decimal("100.00"), "Early cancellation (7+ days before event)"),
    (timedelta(hours=48), Decimal("80.00"), "Standard cancellation (48h–7 days before event)"),
    (timedelta(hours=12), Decimal("50.00"), "Late cancellation (12h–48h before event)"),
)


@dataclass(frozen=True)
class CancellationQuote:
    is_cancellable: bool
    blocked_reason: str | None
    refund_percentage: Decimal
    refund_amount: Decimal
    cancellation_charge: Decimal
    policy_label: str
    is_grace_period: bool


def generate_refund_reference() -> str:
    """Generates a unique, human-readable refund tracking ID (gateway-ready)."""
    return f"RFND-{secrets.token_hex(6).upper()}"


def evaluate_cancellation(
    *,
    total_price: Decimal,
    event_start,
    booked_at,
    now=None,
    is_checked_in: bool = False,
) -> CancellationQuote:
    """
    Single source of truth for both cancellation eligibility and refund math.
    Used by BookingSerializer (preview) and services.cancel_booking (commit).
    """
    if is_checked_in:
        return CancellationQuote(
            is_cancellable=False,
            blocked_reason="Checked-in tickets cannot be cancelled.",
            refund_percentage=Decimal("0.00"),
            refund_amount=Decimal("0.00"),
            cancellation_charge=total_price.quantize(CENT, rounding=ROUND_HALF_UP),
            policy_label="Already checked in",
            is_grace_period=False,
        )

    now = now or timezone.now()
    time_until_event = event_start - now

    if time_until_event <= timedelta(0):
        return CancellationQuote(
            is_cancellable=False,
            blocked_reason="This event has already started.",
            refund_percentage=Decimal("0.00"),
            refund_amount=Decimal("0.00"),
            cancellation_charge=total_price.quantize(CENT, rounding=ROUND_HALF_UP),
            policy_label="Event started",
            is_grace_period=False,
        )

    if time_until_event < CANCELLATION_CUTOFF:
        return CancellationQuote(
            is_cancellable=False,
            blocked_reason="Cancellations close 2 hours before the event starts.",
            refund_percentage=Decimal("0.00"),
            refund_amount=Decimal("0.00"),
            cancellation_charge=total_price.quantize(CENT, rounding=ROUND_HALF_UP),
            policy_label="Cancellation window closed (< 2 hours left)",
            is_grace_period=False,
        )

    time_since_booking = now - booked_at
    if time_since_booking <= GRACE_PERIOD:
        percentage = Decimal("100.00")
        policy_label = "30-minute free cancellation grace period"
        is_grace = True
    else:
        percentage = Decimal("0.00")
        policy_label = "Non-refundable window (2h–12h before event)"
        is_grace = False
        for threshold, tier_pct, tier_label in STANDARD_REFUND_TIERS:
            if time_until_event >= threshold:
                percentage = tier_pct
                policy_label = tier_label
                break

    refund = (total_price * percentage / Decimal("100")).quantize(
        CENT, rounding=ROUND_HALF_UP
    )
    charge = (total_price - refund).quantize(CENT, rounding=ROUND_HALF_UP)

    return CancellationQuote(
        is_cancellable=True,
        blocked_reason=None,
        refund_percentage=percentage,
        refund_amount=refund,
        cancellation_charge=charge,
        policy_label=policy_label,
        is_grace_period=is_grace,
    )