from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from django.http import HttpResponse
from events.analytics import build_event_attendees_csv, get_admin_analytics
from events.models import PromoCode
from django.shortcuts import get_object_or_404
from events.idempotency import execute_idempotent
from events.payments import confirm_hold_payment, create_checkout_hold, reclaim_expired_holds, release_checkout_hold
import json
from rest_framework.permissions import AllowAny, IsAuthenticated
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from events.models import CheckoutOrder, AuditLog, Notification, SavedEvent
from events.notifications import toggle_saved_event
from events.razorpay_service import (
    add_to_cart,
    clear_user_cart,
    create_razorpay_checkout_order,
    get_user_cart,
    preview_cart_promo,
    process_razorpay_webhook,
    release_checkout_order_hold,
    remove_cart_item,
    update_cart_item,
    verify_checkout_order_payment,
)

from events.pagination import StandardResultsPagination
from events.permissions import IsAdminRole
from events.serializers import (
    AddSeatsSerializer,
    AdminCancellationSerializer,
    BookingSerializer,
    BookTicketsSerializer,
    EventSerializer,
    ReleaseRefundSerializer,
    AdminCheckInSerializer,
    CheckInInputSerializer,
    CancelEventSerializer,
    PromoCodeSerializer, 
    PromoPreviewSerializer,
    ConfirmPaymentSerializer, 
    PaymentTransactionSerializer,
    CartItemUpdateSerializer,
    CartItemWriteSerializer,
    CartPromoPreviewSerializer,
    CheckoutOrderCreateSerializer,
    CheckoutOrderSerializer,
    RazorpayVerifySerializer,
    AuditLogSerializer, 
    NotificationSerializer
)
from events.services import (
    add_event_seats,
    book_tickets,
    cancel_booking,
    create_event,
    delete_event,
    get_event_by_id,
    list_admin_cancellations,
    list_upcoming_events,
    list_user_bookings,
    release_booking_refund,
    search_events,
    update_event,
    check_in_booking,
    list_checked_in_bookings,
    verify_ticket_pass,
    cancel_event,
    preview_promo_for_event,
    list_promo_codes,
    create_promo_code,
    update_promo_code,
    delete_promo_code,
)


class EventListCreateView(APIView):
    pagination_class = StandardResultsPagination

    def get_permissions(self):
        if self.request.method == "POST":
            return [IsAuthenticated(), IsAdminRole()]
        return [IsAuthenticated()]

    
    def get(self, request):
        reclaim_expired_holds()
        include_cancelled = (
            request.user.is_admin
            and request.query_params.get("include_cancelled", "").lower() == "true"
        )
        queryset = list_upcoming_events(include_cancelled=include_cancelled)
        paginator = self.pagination_class()
        page = paginator.paginate_queryset(queryset, request, view=self)
        serializer = EventSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    def post(self, request):
        serializer = EventSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        event = create_event(**serializer.validated_data)
        return Response(EventSerializer(event).data, status=status.HTTP_201_CREATED)


class EventDetailView(APIView):
    def get_permissions(self):
        if self.request.method in ("PUT", "DELETE"):
            return [IsAuthenticated(), IsAdminRole()]
        return [IsAuthenticated()]

    
    def get(self, request, event_id):
        reclaim_expired_holds(event_id=event_id)
        event = get_event_by_id(event_id)
        return Response(EventSerializer(event).data, status=status.HTTP_200_OK)

    def put(self, request, event_id):
        event = get_event_by_id(event_id)
        serializer = EventSerializer(instance=event, data=request.data)
        serializer.is_valid(raise_exception=True)
        updated_event = update_event(event, **serializer.validated_data)
        return Response(EventSerializer(updated_event).data, status=status.HTTP_200_OK)

    def delete(self, request, event_id):
        event = get_event_by_id(event_id)
        delete_event(event)
        return Response(status=status.HTTP_204_NO_CONTENT)


class EventSearchView(APIView):
    permission_classes = [IsAuthenticated]
    pagination_class = StandardResultsPagination

    def get(self, request):
        queryset = search_events(request.query_params)
        paginator = self.pagination_class()
        page = paginator.paginate_queryset(queryset, request, view=self)
        serializer = EventSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)


class EventBookView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "booking"

    def post(self, request, event_id):
        def _run():
            serializer = BookTicketsSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            booking = book_tickets(
                user=request.user,
                event_id=event_id,
                tickets=serializer.validated_data["tickets"],
                promo_code=serializer.validated_data.get("promo_code", ""),
            )
            return BookingSerializer(booking).data, status.HTTP_201_CREATED

        return execute_idempotent(request, _run)


class EventAddSeatsView(APIView):
    permission_classes = [IsAuthenticated, IsAdminRole]

    def post(self, request, event_id):
        serializer = AddSeatsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        event = add_event_seats(
            event_id=event_id,
            seats=serializer.validated_data["seats"],
        )
        return Response(EventSerializer(event).data, status=status.HTTP_200_OK)

class EventCancelView(APIView):
    permission_classes = [IsAuthenticated, IsAdminRole]

    def post(self, request, event_id):
        serializer = CancelEventSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        result = cancel_event(
            admin_user=request.user,
            event_id=event_id,
            reason=serializer.validated_data["reason"],
            auto_release_refunds=serializer.validated_data["auto_release_refunds"],
        )
        return Response(
            {
                "event": EventSerializer(result["event"]).data,
                "affected_bookings": result["affected_bookings"],
                "refunds_queued": result["refunds_queued"],
                "refunds_released": result["refunds_released"],
                "total_refund_amount": f"{result['total_refund_amount']:.2f}",
            },
            status=status.HTTP_200_OK,
        )


class MyBookingsListView(APIView):
    permission_classes = [IsAuthenticated]
    pagination_class = StandardResultsPagination

    def get(self, request):
        tab = request.query_params.get("tab")
        queryset = list_user_bookings(request.user, tab=tab)
        paginator = self.pagination_class()
        page = paginator.paginate_queryset(queryset, request, view=self)
        serializer = BookingSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)


class BookingCancelView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "booking"

    def post(self, request, booking_id):
        booking = cancel_booking(user=request.user, booking_id=booking_id)
        return Response(BookingSerializer(booking).data, status=status.HTTP_200_OK)


class AdminCancellationListView(APIView):
    permission_classes = [IsAuthenticated, IsAdminRole]
    pagination_class = StandardResultsPagination

    def get(self, request):
        refund_status = request.query_params.get("refund_status")
        queryset = list_admin_cancellations(refund_status=refund_status)
        paginator = self.pagination_class()
        page = paginator.paginate_queryset(queryset, request, view=self)
        serializer = AdminCancellationSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)


class AdminReleaseRefundView(APIView):
    permission_classes = [IsAuthenticated, IsAdminRole]

    def post(self, request, booking_id):
        def _run():
            serializer = ReleaseRefundSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            booking = release_booking_refund(
                admin_user=request.user,
                booking_id=booking_id,
                note=serializer.validated_data["note"],
            )
            return AdminCancellationSerializer(booking).data, status.HTTP_200_OK

        return execute_idempotent(request, _run)

class AdminVerifyTicketView(APIView):
    permission_classes = [IsAuthenticated, IsAdminRole]

    def get(self, request):
        result = verify_ticket_pass(raw_code=request.query_params.get("code", ""))
        return Response(
            {
                "validity": result["validity"],
                "can_check_in": result["can_check_in"],
                "message": result["message"],
                "booking": AdminCheckInSerializer(result["booking"]).data,
            },
            status=status.HTTP_200_OK,
        )

class AdminCheckInView(APIView):
    permission_classes = [IsAuthenticated, IsAdminRole]

    def post(self, request):
        serializer = CheckInInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        booking = check_in_booking(
            admin_user=request.user,
            raw_code=serializer.validated_data["code"],
        )
        return Response(
            AdminCheckInSerializer(booking).data,
            status=status.HTTP_200_OK,
        )

class AdminCheckInListView(APIView):
    permission_classes = [IsAuthenticated, IsAdminRole]
    pagination_class = StandardResultsPagination

    def get(self, request):
        event_id = request.query_params.get("event_id")
        queryset = list_checked_in_bookings(event_id=event_id)
        paginator = self.pagination_class()
        page = paginator.paginate_queryset(queryset, request, view=self)
        serializer = AdminCheckInSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

class AdminAnalyticsView(APIView):
    permission_classes = [IsAuthenticated, IsAdminRole]

    def get(self, request):
        data = get_admin_analytics()
        return Response(data, status=status.HTTP_200_OK)


class AdminEventAttendeesExportView(APIView):
    permission_classes = [IsAuthenticated, IsAdminRole]

    def get(self, request, event_id):
        status_filter = request.query_params.get("status", "confirmed")
        filename, csv_content = build_event_attendees_csv(
            event_id=event_id,
            status_filter=status_filter,
        )
        response = HttpResponse(csv_content, content_type="text/csv; charset=utf-8")
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response

class EventPromoPreviewView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, event_id):
        serializer = PromoPreviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        preview = preview_promo_for_event(
            user=request.user,
            event_id=event_id,
            tickets=serializer.validated_data["tickets"],
            promo_code=serializer.validated_data["promo_code"],
        )
        return Response(preview, status=status.HTTP_200_OK)


class AdminPromoListCreateView(APIView):
    permission_classes = [IsAuthenticated, IsAdminRole]
    pagination_class = StandardResultsPagination

    def get(self, request):
        queryset = list_promo_codes()
        paginator = self.pagination_class()
        page = paginator.paginate_queryset(queryset, request, view=self)
        serializer = PromoCodeSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    def post(self, request):
        serializer = PromoCodeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        promo = create_promo_code(**serializer.validated_data)
        return Response(PromoCodeSerializer(promo).data, status=status.HTTP_201_CREATED)


class AdminPromoDetailView(APIView):
    permission_classes = [IsAuthenticated, IsAdminRole]

    def patch(self, request, promo_id):
        promo = get_object_or_404(PromoCode, id=promo_id)
        serializer = PromoCodeSerializer(instance=promo, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        updated = update_promo_code(promo, **serializer.validated_data)
        return Response(PromoCodeSerializer(updated).data, status=status.HTTP_200_OK)

    def delete(self, request, promo_id):
        promo = get_object_or_404(PromoCode, id=promo_id)
        delete_promo_code(promo)
        return Response(status=status.HTTP_204_NO_CONTENT)

class EventCheckoutHoldView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "booking"

    def post(self, request, event_id):
        def _run():
            serializer = BookTicketsSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            result = create_checkout_hold(
                user=request.user,
                event_id=event_id,
                tickets=serializer.validated_data["tickets"],
                promo_code=serializer.validated_data.get("promo_code", ""),
            )
            return (
                {
                    "booking": BookingSerializer(result["booking"]).data,
                    "payment": PaymentTransactionSerializer(result["payment"]).data,
                },
                status.HTTP_201_CREATED,
            )

        return execute_idempotent(request, _run)


class PaymentConfirmView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "booking"

    def post(self, request, booking_id):
        def _run():
            serializer = ConfirmPaymentSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            result = confirm_hold_payment(
                user=request.user,
                booking_id=booking_id,
                **serializer.validated_data,
            )
            http_status = (
                status.HTTP_200_OK
                if result["succeeded"]
                else status.HTTP_402_PAYMENT_REQUIRED
            )
            return (
                {
                    "succeeded": result["succeeded"],
                    "message": result["message"],
                    "booking": BookingSerializer(result["booking"]).data,
                    "payment": PaymentTransactionSerializer(result["payment"]).data,
                },
                http_status,
            )

        return execute_idempotent(request, _run)


class PaymentReleaseHoldView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, booking_id):
        booking = release_checkout_hold(user=request.user, booking_id=booking_id)
        return Response(BookingSerializer(booking).data, status=status.HTTP_200_OK)

def _serialize_cart(cart_data: dict) -> dict:
    return {
        "items": [
            {
                "id": str(entry["item"].id),
                "tickets": entry["item"].tickets,
                "line_total": f"{entry['line_total']:.2f}",
                "issue": entry["issue"],
                "event": EventSerializer(entry["item"].event).data,
            }
            for entry in cart_data["items"]
        ],
        "item_count": cart_data["item_count"],
        "total_tickets": cart_data["total_tickets"],
        "subtotal_price": f"{cart_data['subtotal_price']:.2f}",
        "has_unavailable_items": cart_data["has_unavailable_items"],
    }


class CartView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        reclaim_expired_holds()
        return Response(_serialize_cart(get_user_cart(request.user)))

    def delete(self, request):
        clear_user_cart(request.user)
        return Response(_serialize_cart(get_user_cart(request.user)))


class CartItemCreateView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = CartItemWriteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        add_to_cart(
            user=request.user,
            event_id=serializer.validated_data["event_id"],
            tickets=serializer.validated_data["tickets"],
        )
        return Response(
            _serialize_cart(get_user_cart(request.user)),
            status=status.HTTP_201_CREATED,
        )


class CartItemDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request, item_id):
        serializer = CartItemUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        update_cart_item(
            user=request.user,
            item_id=item_id,
            tickets=serializer.validated_data["tickets"],
        )
        return Response(_serialize_cart(get_user_cart(request.user)))

    def delete(self, request, item_id):
        remove_cart_item(user=request.user, item_id=item_id)
        return Response(_serialize_cart(get_user_cart(request.user)))


class CartPromoPreviewView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = CartPromoPreviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        preview = preview_cart_promo(
            user=request.user,
            promo_code=serializer.validated_data["promo_code"],
        )
        return Response(preview, status=status.HTTP_200_OK)


class CheckoutOrderListCreateView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "booking"

    def post(self, request):
        def _run():
            serializer = CheckoutOrderCreateSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            result = create_razorpay_checkout_order(
                user=request.user,
                promo_code=serializer.validated_data.get("promo_code", ""),
            )
            order = (
                CheckoutOrder.objects.prefetch_related("bookings__event", "bookings__payments")
                .get(id=result["order"].id)
            )
            return (
                {
                    "order": CheckoutOrderSerializer(order).data,
                    "razorpay": result["razorpay"],
                },
                status.HTTP_201_CREATED,
            )

        return execute_idempotent(request, _run)


class CheckoutOrderDetailView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request, order_id):
        order = get_object_or_404(
            CheckoutOrder.objects.prefetch_related("bookings__event", "bookings__payments"),
            id=order_id,
            user=request.user,
        )
        return Response(CheckoutOrderSerializer(order).data, status=status.HTTP_200_OK)


class CheckoutOrderVerifyView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, order_id):
        serializer = RazorpayVerifySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        verified = verify_checkout_order_payment(
            user=request.user,
            order_id=order_id,
            **serializer.validated_data,
        )
        order = (
            CheckoutOrder.objects.prefetch_related("bookings__event", "bookings__payments")
            .get(id=verified.id)
        )
        return Response(CheckoutOrderSerializer(order).data, status=status.HTTP_200_OK)


class CheckoutOrderReleaseView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, order_id):
        released = release_checkout_order_hold(user=request.user, order_id=order_id)
        order = (
            CheckoutOrder.objects.prefetch_related("bookings__event", "bookings__payments")
            .get(id=released.id)
        )
        return Response(CheckoutOrderSerializer(order).data, status=status.HTTP_200_OK)


@method_decorator(csrf_exempt, name="dispatch")
class RazorpayWebhookView(APIView):
    """
    Public webhook receiver for Razorpay events.
    Authenticates exclusively via HMAC-SHA256 X-Razorpay-Signature header.
    """

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = []

    def post(self, request):
        raw_body = request.body
        signature = request.headers.get("X-Razorpay-Signature", "")
        event_id = request.headers.get("X-Razorpay-Event-Id", "")
        try:
            payload = json.loads(raw_body.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return Response(
                {"detail": "Invalid JSON payload."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        result = process_razorpay_webhook(
            raw_body=raw_body,
            signature=signature,
            event_id=event_id,
            payload=payload,
        )
        return Response(result, status=status.HTTP_200_OK)

class NotificationListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        qs = Notification.objects.filter(user=request.user).order_by("-created_at")
        unread_count = qs.filter(is_read=False).count()
        items = list(qs[:30])
        return Response(
            {
                "unread_count": unread_count,
                "results": NotificationSerializer(items, many=True).data,
            },
            status=status.HTTP_200_OK,
        )


class NotificationMarkReadView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, notification_id):
        notif = get_object_or_404(
            Notification, id=notification_id, user=request.user
        )
        if not notif.is_read:
            notif.is_read = True
            notif.save(update_fields=["is_read"])
        return Response(NotificationSerializer(notif).data, status=status.HTTP_200_OK)


class NotificationMarkAllReadView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        updated = Notification.objects.filter(
            user=request.user, is_read=False
        ).update(is_read=True)
        return Response({"marked_read": updated}, status=status.HTTP_200_OK)


class SavedEventsListView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        saved = (
            SavedEvent.objects.filter(user=request.user)
            .select_related("event")
            .order_by("-created_at")
        )
        events = [s.event for s in saved]
        return Response(
            {
                "event_ids": [str(ev.id) for ev in events],
                "results": EventSerializer(events, many=True).data,
            },
            status=status.HTTP_200_OK,
        )


class EventToggleSaveView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request, event_id):
        event = get_event_by_id(event_id)
        saved = toggle_saved_event(user=request.user, event=event)
        return Response(
            {"event_id": str(event.id), "saved": saved},
            status=status.HTTP_200_OK,
        )


class AdminAuditLogListView(APIView):
    permission_classes = [IsAuthenticated, IsAdminRole]
    pagination_class = StandardResultsPagination

    def get(self, request):
        qs = AuditLog.objects.select_related("actor").order_by("-created_at")
        action = request.query_params.get("action", "").strip()
        if action:
            qs = qs.filter(action=action)
        paginator = self.pagination_class()
        page = paginator.paginate_queryset(qs, request, view=self)
        return paginator.get_paginated_response(
            AuditLogSerializer(page, many=True).data
        )