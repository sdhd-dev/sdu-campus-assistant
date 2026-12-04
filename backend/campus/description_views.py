"""Moderated suggestions: users cannot directly edit trusted room information."""
from django.views.decorators.cache import never_cache
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from accounts.views import CSRFAuthentication, UNAUTHENTICATED
from .models import Room, RoomDescriptionSuggestion

@never_cache
@api_view(['GET', 'POST'])
@authentication_classes([CSRFAuthentication])
@permission_classes([AllowAny])
def room_descriptions(request):
    if not request.user.is_authenticated:
        return Response(UNAUTHENTICATED, status=401)
    if request.method == 'POST' and not hasattr(request.data, 'get'):
        return Response({'detail': 'Expected description fields.'}, status=400)
    raw = request.query_params.get('room', '') if request.method == 'GET' else str(request.data.get('room', ''))
    if not raw.isascii() or not raw.isdigit() or len(raw) > 10 or int(raw or 0) <= 0:
        return Response({'detail':'Select an existing room.'}, status=400)
    room = Room.objects.filter(pk=int(raw)).first()
    if room is None:
        return Response({'detail':'Room not found.'}, status=404)
    if request.method == 'GET':
        submitted = RoomDescriptionSuggestion.objects.filter(room=room,submitted_by=request.user,reviewed=False).exists()
        return Response({'code':room.code, 'description':room.description, 'pending':submitted})
    description = request.data.get('description', '')
    if not isinstance(description,str):
        return Response({'detail':'Description must be text.'}, status=400)
    description = description.strip()
    if len(description) < 15 or len(description) > 1200:
        return Response({'detail':'Use 15–1200 characters.'}, status=400)
    if RoomDescriptionSuggestion.objects.filter(room=room,submitted_by=request.user,reviewed=False).exists():
        return Response({'detail':'Your suggestion for this room is already awaiting review.'}, status=409)
    if RoomDescriptionSuggestion.objects.filter(submitted_by=request.user, reviewed=False).count() >= 10:
        return Response({'detail':'You have too many pending suggestions.'}, status=429)
    suggestion = RoomDescriptionSuggestion.objects.create(room=room,submitted_by=request.user,description=description)
    return Response({'id':suggestion.pk,'detail':'Description submitted for administrator review.'}, status=201)
