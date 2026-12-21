from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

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
)


class EventListCreateView(APIView):
    pagination_class = StandardResultsPagination

    def get_permissions(self):
        if self.request.method == "POST":
            return [IsAuthenticated(), IsAdminRole()]
        return [IsAuthenticated()]

    def get(self, request):
        queryset = list_upcoming_events()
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
        serializer = BookTicketsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        booking = book_tickets(
            user=request.user,
            event_id=event_id,
            tickets=serializer.validated_data["tickets"],
        )
        return Response(BookingSerializer(booking).data, status=status.HTTP_201_CREATED)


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
        serializer = ReleaseRefundSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        booking = release_booking_refund(
            admin_user=request.user,
            booking_id=booking_id,
            note=serializer.validated_data["note"],
        )
        return Response(
            AdminCancellationSerializer(booking).data,
            status=status.HTTP_200_OK,
        )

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