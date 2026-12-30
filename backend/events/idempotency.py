import hashlib
import json

from django.core.serializers.json import DjangoJSONEncoder
from django.db import IntegrityError, transaction
from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from events.models import IdempotencyRecord

IDEMPOTENCY_HEADER = "Idempotency-Key"
MAX_KEY_LENGTH = 128


def _compute_request_hash(data) -> str:
    canonical = json.dumps(
        data, sort_keys=True, cls=DjangoJSONEncoder, separators=(",", ":")
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _to_json_safe(data):
    return json.loads(json.dumps(data, cls=DjangoJSONEncoder))


def _replay_existing(
    *, user, key: str, method: str, path: str, request_hash: str
) -> Response:
    record = IdempotencyRecord.objects.get(
        user=user, key=key, method=method, path=path
    )
    if record.request_hash != request_hash:
        return Response(
            {
                "detail": (
                    "This Idempotency-Key was already used with a different request payload."
                )
            },
            status=status.HTTP_409_CONFLICT,
        )

    response = Response(record.response_body, status=record.status_code)
    response["X-Idempotency-Replayed"] = "true"
    return response


def execute_idempotent(request, handler):
    """
    Executes `handler() -> (response_data, status_code)` with PostgreSQL-backed
    idempotency when the `Idempotency-Key` header is provided.

    Concurrency behavior:
      - Two simultaneous requests with the same key race on `unique_user_idempotency_key`.
      - PostgreSQL blocks the second INSERT until the first commits or rolls back.
      - If the first commits, the second catches IntegrityError inside the inner savepoint
        and replays the cached response.
      - If the first raises a validation error or an IntegrityError inside `handler()`,
        the outer atomic block rolls back cleanly and surfaces the real error.
    """
    raw_key = request.headers.get(IDEMPOTENCY_HEADER, "").strip()
    if not raw_key:
        data, status_code = handler()
        return Response(data, status=status_code)

    if len(raw_key) > MAX_KEY_LENGTH:
        raise ValidationError(
            {"detail": f"Idempotency-Key cannot exceed {MAX_KEY_LENGTH} characters."}
        )

    method = request.method.upper()
    path = request.path
    request_hash = _compute_request_hash(request.data)

    # Fast path for sequential retries
    existing = IdempotencyRecord.objects.filter(
        user=request.user, key=raw_key, method=method, path=path
    ).first()
    if existing is not None:
        return _replay_existing(
            user=request.user,
            key=raw_key,
            method=method,
            path=path,
            request_hash=request_hash,
        )

    with transaction.atomic():
        try:
            with transaction.atomic():
                record = IdempotencyRecord.objects.create(
                    user=request.user,
                    key=raw_key,
                    method=method,
                    path=path,
                    request_hash=request_hash,
                )
        except IntegrityError:
            record = None

        if record is not None:
            data, status_code = handler()
            safe_body = _to_json_safe(data)
            record.status_code = status_code
            record.response_body = safe_body
            record.save(update_fields=["status_code", "response_body"])

    if record is None:
        return _replay_existing(
            user=request.user,
            key=raw_key,
            method=method,
            path=path,
            request_hash=request_hash,
        )

    response = Response(safe_body, status=status_code)
    response["X-Idempotency-Replayed"] = "false"
    return response