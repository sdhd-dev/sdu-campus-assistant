from django.db import DatabaseError
from django.views.decorators.cache import never_cache
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from accounts.views import CSRFAuthentication, UNAUTHENTICATED
from .models import Room


@never_cache
@api_view(["GET"])
@authentication_classes([CSRFAuthentication])
@permission_classes([AllowAny])
def navigation_inventory(request):
    if not request.user.is_authenticated:
        return Response(UNAUTHENTICATED, status=401)
    try:
        return Response({"directions_preference": request.user.directions_preference,
                         "rooms": [{"id": r.pk, "code": r.code, "block": r.block.code, "floor": r.floor}
                                   for r in Room.objects.select_related("block").order_by("code")]})
    except DatabaseError:
        return Response({"detail": "Navigation inventory is temporarily unavailable."}, status=503)
