from django.db import DatabaseError
from django.views.decorators.cache import never_cache
from rest_framework import serializers
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from accounts.views import CSRFAuthentication, UNAUTHENTICATED
from .conversation import respond
from knowledge.chat import answer_question
from knowledge.provider import ProviderUnavailable


class ReferenceSerializer(serializers.Serializer):
    type = serializers.ChoiceField(choices=("room", "block", "service", "place", "person"))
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
    history = serializers.ListField(child=serializers.DictField(), max_length=6, required=False, default=list)

    def validate_history(self, history):
        for message in history:
            if (set(message) != {"role", "content"} or message["role"] not in ("user", "assistant")
                or not isinstance(message["content"], str) or not 1 <= len(message["content"]) <= 2000):
                raise serializers.ValidationError("Use up to six user/assistant messages, 1–2000 characters each.")
        return history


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
        return Response(answer_question(**serializer.validated_data, campus_lookup=respond))
    except ProviderUnavailable:
        return Response({"detail": "Ответы по FAQ временно недоступны. Попробуйте позже. Поиск кабинетов доступен отдельно."}, status=503)
    except DatabaseError:
        return Response({"detail": "Помощник временно недоступен. Повторите запрос."}, status=503)
