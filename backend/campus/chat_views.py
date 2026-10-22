from django.db import DatabaseError
from django.views.decorators.cache import never_cache
from rest_framework import serializers
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from accounts.views import CSRFAuthentication, UNAUTHENTICATED
from .conversation import respond


class ReferenceSerializer(serializers.Serializer):
    type = serializers.ChoiceField(choices=("room", "block", "service"))
    id = serializers.IntegerField(min_value=1, max_value=2**63 - 1)


class MessageField(serializers.CharField):
    def to_internal_value(self, data):
        if not isinstance(data, str):
            self.fail("invalid")
        return super().to_internal_value(data)


class ChatSerializer(serializers.Serializer):
    message = MessageField(max_length=500)
    context = ReferenceSerializer(required=False, allow_null=True)
    selection = ReferenceSerializer(required=False, allow_null=True)


@never_cache
@api_view(["POST"])
@authentication_classes([CSRFAuthentication])
@permission_classes([AllowAny])
def chat(request):
    if not request.user.is_authenticated:
        return Response(UNAUTHENTICATED, status=401)
    serializer = ChatSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    try:
        return Response(respond(**serializer.validated_data))
    except DatabaseError:
        return Response({"detail": "Помощник временно недоступен. Повторите запрос."}, status=503)
