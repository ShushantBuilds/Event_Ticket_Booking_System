from decimal import Decimal, ROUND_HALF_UP
import hashlib
import hmac
import secrets

from django.conf import settings
from django.db import IntegrityError, transaction
from django.http import Http404
from django.utils import timezone
import razorpay
from rest_framework.exceptions import PermissionDenied, ValidationError

from events.models import (
    Booking,
    CartItem,
    CheckoutOrder,
    Event,
    Notification,
    PaymentTransaction,
    PromoCode,
    RazorpayWebhookEvent,
)
from events.notifications import notify_user
from events.payments import SEAT_HOLD_DURATION, _expire_holds_for_locked_event
from events.promos import evaluate_promo_code, normalize_promo_code

CENT = Decimal("0.01")
ZERO = Decimal("0.00")


def _generate_receipt() -> str:
    return f"RCPT-{secrets.token_hex(6).upper()}"


def _to_paise(amount: Decimal) -> int:
    return int((amount * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def get_razorpay_client() -> razorpay.Client:
    key_id = settings.RAZORPAY_KEY_ID
    key_secret = settings.RAZORPAY_KEY_SECRET
    if not key_id or not key_secret:
        raise ValidationError(
            {
                "detail": (
                    "Razorpay credentials are not configured. "
                    "Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET in backend/.env."
                )
            }
        )
    client = razorpay.Client(auth=(key_id, key_secret))
    client.set_app_details({"title": "EventPulse", "version": "1.0.0"})
    return client


def verify_razorpay_payment_signature(
    *, razorpay_order_id: str, razorpay_payment_id: str, razorpay_signature: str
) -> bool:
    """Verifies HMAC-SHA256(order_id|payment_id, RAZORPAY_KEY_SECRET) in constant time."""
    secret = settings.RAZORPAY_KEY_SECRET
    if not secret or not razorpay_order_id or not razorpay_payment_id or not razorpay_signature:
        return False
    payload = f"{razorpay_order_id}|{razorpay_payment_id}".encode("utf-8")
    expected = hmac.new(secret.encode("utf-8"), payload, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, razorpay_signature)


def verify_razorpay_webhook_signature(*, raw_body: bytes, signature: str) -> bool:
    """Verifies X-Razorpay-Signature against the exact raw HTTP body bytes."""
    secret = settings.RAZORPAY_WEBHOOK_SECRET
    if not secret or not signature:
        return False
    expected = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)


# ---------------------------------------------------------------------------
# Cart Maintenance
# ---------------------------------------------------------------------------

def get_user_cart(user) -> dict:
    items = list(
        CartItem.objects.filter(user=user)
        .select_related("event")
        .order_by("created_at")
    )
    now = timezone.now()
    subtotal = ZERO
    total_tickets = 0
    has_unavailable = False

    enriched = []
    for item in items:
        ev = item.event
        issue = None
        if ev.status == Event.Status.CANCELLED:
            issue = "This event has been cancelled."
        elif ev.date_time <= now:
            issue = "This event has already started."
        elif ev.seats_available == 0:
            issue = "This event is sold out."
        elif item.tickets > ev.seats_available:
            issue = f"Only {ev.seats_available} seat(s) left."

        if issue:
            has_unavailable = True

        line_total = (ev.ticket_price * item.tickets).quantize(CENT)
        subtotal += line_total
        total_tickets += item.tickets
        enriched.append({"item": item, "line_total": line_total, "issue": issue})

    return {
        "items": enriched,
        "item_count": len(items),
        "total_tickets": total_tickets,
        "subtotal_price": subtotal.quantize(CENT),
        "has_unavailable_items": has_unavailable,
    }


def add_to_cart(*, user, event_id, tickets: int) -> CartItem:
    try:
        event = Event.objects.get(id=event_id)
    except Event.DoesNotExist as exc:
        raise Http404("Event not found.") from exc

    now = timezone.now()
    if event.status == Event.Status.CANCELLED:
        raise ValidationError({"detail": "This event has been cancelled."})
    if event.date_time <= now:
        raise ValidationError({"detail": "Cannot add a past event to your cart."})
    if event.seats_available <= 0:
        raise ValidationError({"detail": "This event is sold out."})

    with transaction.atomic():
        cart_item, created = CartItem.objects.select_for_update().get_or_create(
            user=user,
            event=event,
            defaults={"tickets": tickets},
        )
        new_qty = tickets if created else cart_item.tickets + tickets
        if new_qty > event.seats_available:
            raise ValidationError(
                {"tickets": [f"Only {event.seats_available} seat(s) available for this event."]}
            )
        if not created:
            cart_item.tickets = new_qty
            cart_item.save(update_fields=["tickets", "updated_at"])
        cart_item.event = event
        return cart_item


def update_cart_item(*, user, item_id, tickets: int) -> CartItem | None:
    with transaction.atomic():
        try:
            cart_item = (
                CartItem.objects.select_for_update()
                .select_related("event")
                .get(id=item_id, user=user)
            )
        except CartItem.DoesNotExist as exc:
            raise Http404("Cart item not found.") from exc

        if tickets <= 0:
            cart_item.delete()
            return None

        if cart_item.event.status == Event.Status.CANCELLED:
            raise ValidationError({"detail": "This event has been cancelled."})
        if cart_item.event.date_time <= timezone.now():
            raise ValidationError({"detail": "This event has already started."})
        if tickets > cart_item.event.seats_available:
            raise ValidationError(
                {
                    "tickets": [
                        f"Only {cart_item.event.seats_available} seat(s) available for this event."
                    ]
                }
            )

        cart_item.tickets = tickets
        cart_item.save(update_fields=["tickets", "updated_at"])
        return cart_item


def remove_cart_item(*, user, item_id) -> None:
    deleted, _ = CartItem.objects.filter(id=item_id, user=user).delete()
    if deleted == 0:
        raise Http404("Cart item not found.")


def clear_user_cart(user) -> None:
    CartItem.objects.filter(user=user).delete()


# ---------------------------------------------------------------------------
# Promo Preview & Multi-Event Checkout Allocation
# ---------------------------------------------------------------------------

def _evaluate_cart_promo(*, user, cart_items: list[CartItem], promo: PromoCode, now) -> dict:
    """
    Validates a promo code against the user's cart and allocates exact Decimal
    discounts across line items so sum(booking.total_price) == order.total_price.
    """
    if promo.event_id is not None:
        matching = [item for item in cart_items if item.event_id == promo.event_id]
        if not matching:
            raise ValidationError(
                {"promo_code": ["This promo code does not apply to any event in your cart."]}
            )
        target_item = matching[0]
        target_subtotal = (target_item.event.ticket_price * target_item.tickets).quantize(CENT)
        pricing = evaluate_promo_code(
            promo=promo,
            event=target_item.event,
            user=user,
            tickets=target_item.tickets,
            subtotal_price=target_subtotal,
            now=now,
        )
        per_event_discount = {
            item.event_id: (pricing.discount_amount if item.event_id == promo.event_id else ZERO)
            for item in cart_items
        }
        total_subtotal = sum(
            ((i.event.ticket_price * i.tickets).quantize(CENT) for i in cart_items),
            ZERO,
        )
        return {
            "subtotal_price": total_subtotal,
            "discount_amount": pricing.discount_amount,
            "total_price": (total_subtotal - pricing.discount_amount).quantize(CENT),
            "per_event_discount": per_event_discount,
        }

    # Global promo across the whole cart
    total_tickets = sum(i.tickets for i in cart_items)
    total_subtotal = sum(
        ((i.event.ticket_price * i.tickets).quantize(CENT) for i in cart_items),
        ZERO,
    )
    pricing = evaluate_promo_code(
        promo=promo,
        event=cart_items[0].event,
        user=user,
        tickets=total_tickets,
        subtotal_price=total_subtotal,
        now=now,
    )

    per_event_discount = {}
    remaining_discount = pricing.discount_amount
    for idx, item in enumerate(cart_items):
        line_sub = (item.event.ticket_price * item.tickets).quantize(CENT)
        if idx == len(cart_items) - 1:
            share = min(line_sub, remaining_discount)
        elif total_subtotal > ZERO:
            share = (pricing.discount_amount * line_sub / total_subtotal).quantize(
                CENT, rounding=ROUND_HALF_UP
            )
            share = min(line_sub, remaining_discount, share)
        else:
            share = ZERO
        per_event_discount[item.event_id] = share
        remaining_discount = (remaining_discount - share).quantize(CENT)

    return {
        "subtotal_price": total_subtotal,
        "discount_amount": pricing.discount_amount,
        "total_price": pricing.total_price,
        "per_event_discount": per_event_discount,
    }


def preview_cart_promo(*, user, promo_code: str) -> dict:
    cleaned_code = normalize_promo_code(promo_code)
    if not cleaned_code:
        raise ValidationError({"promo_code": ["Please enter a promo code."]})

    cart_items = list(CartItem.objects.filter(user=user).select_related("event"))
    if not cart_items:
        raise ValidationError({"detail": "Your cart is empty."})

    try:
        promo = PromoCode.objects.get(code__iexact=cleaned_code)
    except PromoCode.DoesNotExist as exc:
        raise ValidationError({"promo_code": ["Invalid promo code."]}) from exc

    calc = _evaluate_cart_promo(
        user=user, cart_items=cart_items, promo=promo, now=timezone.now()
    )
    return {
        "promo_code": promo.code,
        "description": promo.description,
        "discount_type": promo.discount_type,
        "discount_value": f"{promo.discount_value:.2f}",
        "subtotal_price": f"{calc['subtotal_price']:.2f}",
        "discount_amount": f"{calc['discount_amount']:.2f}",
        "total_price": f"{calc['total_price']:.2f}",
    }


# ---------------------------------------------------------------------------
# Razorpay Checkout Order Creation, Verification & Webhook Processing
# ---------------------------------------------------------------------------

def create_razorpay_checkout_order(*, user, promo_code: str = "") -> dict:
    """
    Atomically converts the user's Cart into a 10-minute seat-held CheckoutOrder
    + child Booking rows, then creates a Razorpay Order for the exact total in paise.
    If Razorpay's API fails, the DB transaction rolls back so no seats are leaked.
    """
    cleaned_code = normalize_promo_code(promo_code)

    with transaction.atomic():
        cart_items = list(
            CartItem.objects.select_for_update()
            .filter(user=user)
            .select_related("event")
            .order_by("event_id")
        )
        if not cart_items:
            raise ValidationError({"detail": "Your cart is empty."})

        # Canonical lock ordering: Event (sorted by UUID) -> PromoCode
        event_ids = sorted({item.event_id for item in cart_items}, key=str)
        locked_events = {
            ev.id: ev
            for ev in Event.objects.select_for_update()
            .filter(id__in=event_ids)
            .order_by("id")
        }

        now = timezone.now()
        for ev in locked_events.values():
            _expire_holds_for_locked_event(event=ev, now=now)

        # Re-bind locked events & validate availability
        for item in cart_items:
            ev = locked_events[item.event_id]
            item.event = ev
            if ev.status == Event.Status.CANCELLED:
                raise ValidationError(
                    {"detail": f'"{ev.name}" has been cancelled. Remove it from your cart.'}
                )
            if ev.date_time <= now:
                raise ValidationError(
                    {"detail": f'"{ev.name}" has already started. Remove it from your cart.'}
                )
            if item.tickets > ev.seats_available:
                raise ValidationError(
                    {
                        "detail": (
                            f'Only {ev.seats_available} seat(s) left for "{ev.name}". '
                            "Adjust your cart quantity to continue."
                        )
                    }
                )

        locked_promo = None
        promo_snapshot = ""
        if cleaned_code:
            try:
                locked_promo = PromoCode.objects.select_for_update().get(
                    code__iexact=cleaned_code
                )
            except PromoCode.DoesNotExist as exc:
                raise ValidationError({"promo_code": ["Invalid promo code."]}) from exc

            calc = _evaluate_cart_promo(
                user=user, cart_items=cart_items, promo=locked_promo, now=now
            )
            promo_snapshot = locked_promo.code
            locked_promo.redemptions_count += 1
            locked_promo.save(update_fields=["redemptions_count", "updated_at"])
        else:
            subtotal = sum(
                ((i.event.ticket_price * i.tickets).quantize(CENT) for i in cart_items),
                ZERO,
            )
            calc = {
                "subtotal_price": subtotal,
                "discount_amount": ZERO,
                "total_price": subtotal,
                "per_event_discount": {i.event_id: ZERO for i in cart_items},
            }

        is_free = calc["total_price"] == ZERO
        receipt = _generate_receipt()
        hold_expires_at = None if is_free else now + SEAT_HOLD_DURATION

        # Create Razorpay Order BEFORE committing DB transaction (rolls back seats on API failure)
        rzp_order_id = None
        if not is_free:
            client = get_razorpay_client()
            try:
                rzp_order = client.order.create(
                    {
                        "amount": _to_paise(calc["total_price"]),
                        "currency": "INR",
                        "receipt": receipt,
                        "notes": {
                            "user_id": str(user.id),
                            "user_email": user.email,
                            "receipt": receipt,
                        },
                    }
                )
            except Exception as exc:
                raise ValidationError(
                    {"detail": f"Could not initialize Razorpay order: {exc}"}
                ) from exc
            rzp_order_id = rzp_order["id"]

        order = CheckoutOrder.objects.create(
            user=user,
            receipt=receipt,
            razorpay_order_id=rzp_order_id,
            subtotal_price=calc["subtotal_price"],
            discount_amount=calc["discount_amount"],
            total_price=calc["total_price"],
            currency="INR",
            promo_code=locked_promo,
            promo_code_snapshot=promo_snapshot,
            status=(
                CheckoutOrder.Status.PAID
                if is_free
                else CheckoutOrder.Status.PENDING_PAYMENT
            ),
            hold_expires_at=hold_expires_at,
            paid_at=now if is_free else None,
        )

        created_bookings = []
        for item in cart_items:
            ev = locked_events[item.event_id]
            ev.seats_available -= item.tickets
            ev.save(update_fields=["seats_available", "updated_at"])

            line_sub = (ev.ticket_price * item.tickets).quantize(CENT)
            line_disc = calc["per_event_discount"][ev.id]
            line_total = (line_sub - line_disc).quantize(CENT)

            booking = Booking.objects.create(
                user=user,
                event=ev,
                checkout_order=order,
                tickets=item.tickets,
                subtotal_price=line_sub,
                discount_amount=line_disc,
                total_price=line_total,
                promo_code=locked_promo if line_disc > ZERO else None,
                promo_code_snapshot=promo_snapshot if line_disc > ZERO else "",
                status=(
                    Booking.Status.CONFIRMED
                    if is_free
                    else Booking.Status.PENDING_PAYMENT
                ),
                hold_expires_at=hold_expires_at,
            )
            PaymentTransaction.objects.create(
                booking=booking,
                user=user,
                gateway_order_id=rzp_order_id or receipt,
                gateway_payment_id=f"FREE-{receipt}" if is_free else "",
                amount=line_total,
                method=(
                    PaymentTransaction.Method.FREE
                    if is_free
                    else PaymentTransaction.Method.UPI
                ),
                payment_details="Free / 100% Promo" if is_free else "Razorpay Checkout",
                status=(
                    PaymentTransaction.Status.CAPTURED
                    if is_free
                    else PaymentTransaction.Status.INITIATED
                ),
            )
            created_bookings.append(booking)

        if is_free:
            CartItem.objects.filter(user=user).delete()
            total_tickets = sum(b.tickets for b in created_bookings)
            notify_user(
                user_id=user.id,
                kind=Notification.Kind.BOOKING_CONFIRMED,
                title=f"Order {order.receipt} confirmed!",
                message=(
                    f"{total_tickets} ticket(s) across {len(created_bookings)} event(s) confirmed. "
                    f"Total paid: ₹{order.total_price:.2f}."
                ),
                link="/bookings",
            )

        return {
            "order": order,
            "bookings": created_bookings,
            "razorpay": None
            if is_free
            else {
                "key_id": settings.RAZORPAY_KEY_ID,
                "order_id": rzp_order_id,
                "amount": _to_paise(calc["total_price"]),
                "currency": "INR",
                "name": "EventPulse",
                "description": f"EventPulse Tickets ({receipt})",
                "prefill": {
                    "name": user.full_name,
                    "email": user.email,
                },
            },
        }


def _map_razorpay_method(raw_method: str | None) -> str:
    m = (raw_method or "").strip().lower()
    if m == "card":
        return PaymentTransaction.Method.CARD
    if m == "netbanking":
        return PaymentTransaction.Method.NETBANKING
    return PaymentTransaction.Method.UPI


def _format_razorpay_method_details(payment_entity: dict | None) -> str:
    if not payment_entity:
        return "Razorpay Checkout"
    method = (payment_entity.get("method") or "").lower()
    if method == "upi":
        vpa = payment_entity.get("vpa")
        return f"UPI ({vpa})" if vpa else "UPI (Razorpay)"
    if method == "card":
        last4 = (payment_entity.get("card") or {}).get("last4")
        return f"Card •••• {last4}" if last4 else "Card (Razorpay)"
    if method == "netbanking":
        bank = payment_entity.get("bank")
        return f"NetBanking ({bank})" if bank else "NetBanking (Razorpay)"
    if method == "wallet":
        wallet = payment_entity.get("wallet")
        return f"Wallet ({wallet})" if wallet else "Wallet (Razorpay)"
    return f"Razorpay ({method or 'online'})"


def _finalize_paid_order(
    *,
    order_id=None,
    razorpay_order_id: str | None = None,
    razorpay_payment_id: str,
    razorpay_signature: str = "",
    payment_entity: dict | None = None,
    expected_user=None,
) -> CheckoutOrder:
    """
    Idempotent atomic confirmation used by BOTH frontend `/verify` and Razorpay webhooks.
    Safe if both channels race simultaneously.
    """
    with transaction.atomic():
        qs = CheckoutOrder.objects.select_for_update()
        try:
            if order_id is not None:
                order = qs.get(id=order_id)
            else:
                order = qs.get(razorpay_order_id=razorpay_order_id)
        except CheckoutOrder.DoesNotExist as exc:
            raise Http404("Checkout order not found.") from exc

        if expected_user is not None and order.user_id != expected_user.id:
            raise PermissionDenied("You can only verify your own checkout orders.")

        # Already confirmed (e.g., webhook beat frontend verify, or vice versa) -> idempotent OK!
        if order.status == CheckoutOrder.Status.PAID:
            return order

        now = timezone.now()
        child_bookings = list(
            Booking.objects.select_for_update()
            .filter(checkout_order=order)
            .select_related("event")
            .order_by("id")
        )

        # If hold had expired before webhook arrived, re-reserve seats if available
        if order.status == CheckoutOrder.Status.EXPIRED:
            event_ids = sorted({b.event_id for b in child_bookings}, key=str)
            locked_events = {
                ev.id: ev
                for ev in Event.objects.select_for_update()
                .filter(id__in=event_ids)
                .order_by("id")
            }
            for b in child_bookings:
                ev = locked_events[b.event_id]
                if b.status == Booking.Status.EXPIRED and ev.seats_available >= b.tickets:
                    ev.seats_available -= b.tickets
                    ev.save(update_fields=["seats_available", "updated_at"])

        order.status = CheckoutOrder.Status.PAID
        order.razorpay_payment_id = razorpay_payment_id
        if razorpay_signature:
            order.razorpay_signature = razorpay_signature
        order.hold_expires_at = None
        order.paid_at = now
        order.save(
            update_fields=[
                "status",
                "razorpay_payment_id",
                "razorpay_signature",
                "hold_expires_at",
                "paid_at",
                "updated_at",
            ]
        )

        method = _map_razorpay_method(
            payment_entity.get("method") if payment_entity else None
        )
        details = _format_razorpay_method_details(payment_entity)

        for booking in child_bookings:
            booking.status = Booking.Status.CONFIRMED
            booking.hold_expires_at = None
        if child_bookings:
            Booking.objects.bulk_update(child_bookings, ["status", "hold_expires_at"])

        PaymentTransaction.objects.filter(
            booking_id__in=[b.id for b in child_bookings],
            status__in=[
                PaymentTransaction.Status.INITIATED,
                PaymentTransaction.Status.EXPIRED,
            ],
        ).update(
            gateway_payment_id=razorpay_payment_id,
            method=method,
            payment_details=details,
            status=PaymentTransaction.Status.CAPTURED,
            failure_reason="",
            updated_at=now,
        )

        # Clear the user's cart once payment is confirmed
        CartItem.objects.filter(user_id=order.user_id).delete()

        total_tickets = sum(b.tickets for b in child_bookings)
        notify_user(
            user_id=order.user_id,
            kind=Notification.Kind.BOOKING_CONFIRMED,
            title=f"Order {order.receipt} confirmed!",
            message=(
                f"{total_tickets} ticket(s) across {len(child_bookings)} event(s) confirmed. "
                f"Total paid: ₹{order.total_price:.2f}."
            ),
            link="/bookings",
        )
        return order


def verify_checkout_order_payment(
    *,
    user,
    order_id,
    razorpay_order_id: str,
    razorpay_payment_id: str,
    razorpay_signature: str,
) -> CheckoutOrder:
    """Called by frontend immediately after Razorpay Checkout modal returns success."""
    try:
        order_ref = CheckoutOrder.objects.get(id=order_id)
    except CheckoutOrder.DoesNotExist as exc:
        raise Http404("Checkout order not found.") from exc

    if order_ref.user_id != user.id:
        raise PermissionDenied("You can only verify your own checkout orders.")

    if order_ref.razorpay_order_id != razorpay_order_id:
        raise ValidationError({"detail": "Razorpay order ID does not match this checkout order."})

    if not verify_razorpay_payment_signature(
        razorpay_order_id=razorpay_order_id,
        razorpay_payment_id=razorpay_payment_id,
        razorpay_signature=razorpay_signature,
    ):
        raise ValidationError({"detail": "Invalid Razorpay payment signature."})

    return _finalize_paid_order(
        order_id=order_id,
        razorpay_order_id=razorpay_order_id,
        razorpay_payment_id=razorpay_payment_id,
        razorpay_signature=razorpay_signature,
        expected_user=user,
    )


def release_checkout_order_hold(*, user, order_id) -> CheckoutOrder:
    """Cancels an unpaid CheckoutOrder and immediately restores all held seats & promo slot."""
    try:
        meta = CheckoutOrder.objects.get(id=order_id)
    except CheckoutOrder.DoesNotExist as exc:
        raise Http404("Checkout order not found.") from exc

    if meta.user_id != user.id:
        raise PermissionDenied("You can only release your own checkout hold.")

    event_ids = sorted(
        set(Booking.objects.filter(checkout_order_id=order_id).values_list("event_id", flat=True)),
        key=str,
    )

    with transaction.atomic():
        locked_events = {
            ev.id: ev
            for ev in Event.objects.select_for_update()
            .filter(id__in=event_ids)
            .order_by("id")
        }
        locked_promo = None
        if meta.promo_code_id:
            locked_promo = PromoCode.objects.select_for_update().get(id=meta.promo_code_id)

        order = CheckoutOrder.objects.select_for_update().get(id=order_id)
        if order.status == CheckoutOrder.Status.EXPIRED:
            return order
        if order.status != CheckoutOrder.Status.PENDING_PAYMENT:
            raise ValidationError({"detail": "Only pending payment orders can be cancelled."})

        now = timezone.now()
        child_bookings = list(
            Booking.objects.select_for_update()
            .filter(checkout_order=order, status=Booking.Status.PENDING_PAYMENT)
            .order_by("id")
        )

        for booking in child_bookings:
            booking.status = Booking.Status.EXPIRED
            ev = locked_events.get(booking.event_id)
            if ev and ev.status == Event.Status.ACTIVE:
                ev.seats_available += booking.tickets
                ev.save(update_fields=["seats_available", "updated_at"])

        if child_bookings:
            Booking.objects.bulk_update(child_bookings, ["status"])

        if locked_promo:
            locked_promo.redemptions_count = max(0, locked_promo.redemptions_count - 1)
            locked_promo.save(update_fields=["redemptions_count", "updated_at"])

        PaymentTransaction.objects.filter(
            booking_id__in=[b.id for b in child_bookings],
            status=PaymentTransaction.Status.INITIATED,
        ).update(
            status=PaymentTransaction.Status.EXPIRED,
            failure_reason="Checkout cancelled by user.",
            updated_at=now,
        )

        order.status = CheckoutOrder.Status.EXPIRED
        order.save(update_fields=["status", "updated_at"])
        return order


def process_razorpay_webhook(*, raw_body: bytes, signature: str, event_id: str, payload: dict) -> dict:
    """
    Handles Razorpay webhooks:
      - payment.captured / order.paid -> idempotently confirms order & bookings
      - payment.failed -> logs failed payment attempt while keeping hold active for retry
    """
    if not verify_razorpay_webhook_signature(raw_body=raw_body, signature=signature):
        raise PermissionDenied("Invalid Razorpay webhook signature.")

    event_type = payload.get("event", "")
    payment_entity = (payload.get("payload") or {}).get("payment", {}).get("entity") or {}
    order_entity = (payload.get("payload") or {}).get("order", {}).get("entity") or {}

    rzp_order_id = payment_entity.get("order_id") or order_entity.get("id") or ""
    rzp_payment_id = payment_entity.get("id") or ""

    # Deduplicate using Razorpay's X-Razorpay-Event-Id header
    dedup_key = (event_id or "").strip() or f"{event_type}:{rzp_order_id}:{rzp_payment_id}"
    try:
        with transaction.atomic():
            RazorpayWebhookEvent.objects.create(
                event_id=dedup_key,
                event_type=event_type,
                razorpay_order_id=rzp_order_id,
                razorpay_payment_id=rzp_payment_id,
                payload=payload,
            )
    except IntegrityError:
        return {"status": "duplicate_ignored", "event_id": dedup_key}

    if event_type in ("payment.captured", "order.paid"):
        if not rzp_order_id:
            return {"status": "ignored_missing_order_id"}
        try:
            order = _finalize_paid_order(
                razorpay_order_id=rzp_order_id,
                razorpay_payment_id=rzp_payment_id,
                payment_entity=payment_entity,
            )
            return {"status": "confirmed", "order_id": str(order.id)}
        except Http404:
            return {"status": "order_not_found_ignored"}

    if event_type == "payment.failed" and rzp_order_id:
        order = CheckoutOrder.objects.filter(razorpay_order_id=rzp_order_id).first()
        if order and order.status == CheckoutOrder.Status.PENDING_PAYMENT:
            reason = (
                payment_entity.get("error_description")
                or payment_entity.get("error_reason")
                or "Payment failed at Razorpay."
            )[:255]
            first_booking = order.bookings.first()
            if first_booking:
                PaymentTransaction.objects.create(
                    booking=first_booking,
                    user_id=order.user_id,
                    gateway_order_id=rzp_order_id,
                    gateway_payment_id=rzp_payment_id,
                    amount=order.total_price,
                    method=_map_razorpay_method(payment_entity.get("method")),
                    payment_details=_format_razorpay_method_details(payment_entity),
                    status=PaymentTransaction.Status.FAILED,
                    failure_reason=reason,
                )
        return {"status": "failure_logged"}

    return {"status": "event_ignored", "event_type": event_type}