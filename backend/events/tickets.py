import secrets

from django.core.signing import BadSignature, Signer
from rest_framework.exceptions import ValidationError

# Unambiguous uppercase characters (excludes 0/O and 1/I for easy gate reading)
PASS_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
QR_PREFIX = "EPQR:"
TICKET_SIGNER = Signer(salt="eventpulse.eticket")


def generate_pass_code() -> str:
    """Generates a readable, gate-friendly code like EP-7F9A-3C2B."""
    part_a = "".join(secrets.choice(PASS_ALPHABET) for _ in range(4))
    part_b = "".join(secrets.choice(PASS_ALPHABET) for _ in range(4))
    return f"EP-{part_a}-{part_b}"


def build_ticket_qr_payload(*, booking_id, pass_code: str) -> str:
    """Produces an HMAC-signed QR string bound to both booking UUID and pass code."""
    signed = TICKET_SIGNER.sign(f"{booking_id}:{pass_code}")
    return f"{QR_PREFIX}{signed}"


def parse_ticket_code(raw_code: str) -> dict[str, str | None]:
    """
    Accepts either:
      1. A signed QR payload ("EPQR:...") -> verifies HMAC signature first.
      2. A manually entered pass code ("EP-XXXX-XXXX").
    """
    cleaned = (raw_code or "").strip()
    if not cleaned:
        raise ValidationError({"code": ["Ticket pass code or QR payload is required."]})

    if cleaned.startswith(QR_PREFIX):
        signed_value = cleaned[len(QR_PREFIX):]
        try:
            unsigned = TICKET_SIGNER.unsign(signed_value)
        except BadSignature as exc:
            raise ValidationError(
                {"code": ["Invalid or tampered QR ticket signature."]}
            ) from exc

        parts = unsigned.split(":", 1)
        if len(parts) != 2 or not parts[0] or not parts[1]:
            raise ValidationError({"code": ["Malformed QR ticket payload."]})

        return {"booking_id": parts[0], "pass_code": parts[1].upper()}

    return {"booking_id": None, "pass_code": cleaned.upper()}