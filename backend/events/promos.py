from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP

from django.utils import timezone
from rest_framework.exceptions import ValidationError

from events.models import Booking, Event, PromoCode

CENT = Decimal("0.01")
ZERO = Decimal("0.00")


@dataclass(frozen=True)
class PromoPricingResult:
    promo: PromoCode
    subtotal_price: Decimal
    discount_amount: Decimal
    total_price: Decimal


def normalize_promo_code(raw_code: str | None) -> str:
    return (raw_code or "").strip().upper()


def evaluate_promo_code(
    *,
    promo: PromoCode,
    event: Event,
    user,
    tickets: int,
    subtotal_price: Decimal,
    now=None,
) -> PromoPricingResult:
    """Validates all promo constraints and computes exact Decimal pricing."""
    now = now or timezone.now()

    if not promo.is_active:
        raise ValidationError({"promo_code": ["This promo code is currently inactive."]})

    if promo.valid_from and now < promo.valid_from:
        raise ValidationError({"promo_code": ["This promo code is not active yet."]})

    if promo.valid_until and now > promo.valid_until:
        raise ValidationError({"promo_code": ["This promo code has expired."]})

    if promo.event_id is not None and promo.event_id != event.id:
        raise ValidationError(
            {"promo_code": ["This promo code is not valid for this event."]}
        )

    if tickets < promo.min_tickets:
        raise ValidationError(
            {
                "promo_code": [
                    f"This promo code requires at least {promo.min_tickets} ticket(s)."
                ]
            }
        )

    if (
        promo.max_redemptions is not None
        and promo.redemptions_count >= promo.max_redemptions
    ):
        raise ValidationError(
            {"promo_code": ["This promo code has reached its redemption limit."]}
        )

    user_uses = (
        Booking.objects.filter(user=user, promo_code=promo)
        .exclude(status=Booking.Status.EXPIRED)
        .count()
    )
    if user_uses >= promo.per_user_limit:
        raise ValidationError(
            {
                "promo_code": [
                    f"You have already used this promo code the maximum {promo.per_user_limit} time(s)."
                ]
            }
        )

    subtotal = subtotal_price.quantize(CENT, rounding=ROUND_HALF_UP)

    if promo.discount_type == PromoCode.DiscountType.PERCENTAGE:
        discount = (subtotal * promo.discount_value / Decimal("100")).quantize(
            CENT, rounding=ROUND_HALF_UP
        )
        if promo.max_discount_amount is not None:
            discount = min(discount, promo.max_discount_amount.quantize(CENT))
    else:
        discount = promo.discount_value.quantize(CENT, rounding=ROUND_HALF_UP)

    discount = min(discount, subtotal)
    total = (subtotal - discount).quantize(CENT, rounding=ROUND_HALF_UP)

    return PromoPricingResult(
        promo=promo,
        subtotal_price=subtotal,
        discount_amount=discount,
        total_price=total,
    )