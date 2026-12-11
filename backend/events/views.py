from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from events.pagination import StandardResultsPagination
from events.permissions import IsAdminRole
from events.serializers import EventSerializer
from events.services import (
    create_event,
    delete_event,
    get_event_by_id,
    list_upcoming_events,
    update_event,
    search_events,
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