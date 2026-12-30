from events.models import AuditLog, Notification, SavedEvent


def notify_user(
    *,
    user_id,
    kind: str,
    title: str,
    message: str,
    link: str = "/bookings",
) -> Notification:
    return Notification.objects.create(
        user_id=user_id,
        kind=kind,
        title=title[:160],
        message=message,
        link=link[:200],
    )


def notify_users_bulk(entries: list[dict]) -> None:
    if not entries:
        return
    Notification.objects.bulk_create(
        [
            Notification(
                user_id=item["user_id"],
                kind=item["kind"],
                title=item["title"][:160],
                message=item["message"],
                link=item.get("link", "/bookings")[:200],
            )
            for item in entries
        ]
    )


def log_admin_action(
    *,
    actor,
    action: str,
    target_type: str,
    target_id="",
    summary: str,
    metadata: dict | None = None,
) -> AuditLog:
    return AuditLog.objects.create(
        actor=actor,
        action=action[:64],
        target_type=target_type[:40],
        target_id=str(target_id)[:64] if target_id else "",
        summary=summary[:255],
        metadata=metadata or {},
    )


def toggle_saved_event(*, user, event) -> bool:
    """Toggles bookmark state for an event. Returns True if now saved, False if removed."""
    deleted, _ = SavedEvent.objects.filter(user=user, event=event).delete()
    if deleted:
        return False
    SavedEvent.objects.create(user=user, event=event)
    return True