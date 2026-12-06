"""User-submitted, moderated campus photos. Never trust a client-supplied file path."""
from io import BytesIO
from uuid import uuid4
from PIL import Image, UnidentifiedImageError
from django.core.files.base import ContentFile
from django.http import FileResponse
from django.urls import reverse
from django.views.decorators.cache import never_cache
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from accounts.views import CSRFAuthentication, UNAUTHENTICATED
from .models import Room, CampusPlace, CampusPhoto, Entrance

# Leave room for multipart fields below Vercel Hobby's 4.5 MB request limit.
MAX_BYTES = 4 * 1024 * 1024

@never_cache
@api_view(['GET', 'POST'])
@authentication_classes([CSRFAuthentication])
@permission_classes([AllowAny])
def photos(request):
    if not request.user.is_authenticated:
        return Response(UNAUTHENTICATED, status=401)
    if request.method == 'POST' and not hasattr(request.data, 'get'):
        return Response({'detail': 'Expected photo fields.'}, status=400)
    kind = request.query_params.get('type', '') if request.method == 'GET' else request.data.get('type', '')
    raw_id = request.query_params.get('id', '') if request.method == 'GET' else str(request.data.get('id', ''))
    if not isinstance(kind, str):
        return Response({'detail': 'Unsupported photo target.'}, status=400)
    if kind == 'block':
        if raw_id not in list('ABCDEFGHI'):
            return Response({'detail': 'Select a valid campus block.'}, status=400)
        photo_target = {'block_code':raw_id}
    elif kind in {'room','place','entrance'}:
        if not raw_id.isascii() or not raw_id.isdigit() or len(raw_id)>10 or int(raw_id)==0:
            return Response({'detail': 'Select an existing room or campus place.'}, status=400)
        obj_type={'room': Room, 'place': CampusPlace, 'entrance': Entrance}[kind]
        obj=obj_type.objects.filter(pk=int(raw_id)).first()
        if obj is None:
            return Response({'detail': 'Location not found.'}, status=404)
        photo_target={kind:obj}
    else:
        return Response({'detail': 'Unsupported photo target.'}, status=400)
    if request.method == 'GET':
        qs = CampusPhoto.objects.filter(**photo_target).select_related('submitted_by')
        qs = qs.filter(approved=True) | qs.filter(approved=False, submitted_by=request.user)
        return Response({'photos': [dict(id=p.pk, url=request.build_absolute_uri(reverse('campus-photo-image', args=[p.pk])),
            caption=p.caption, approved=p.approved, mine=p.submitted_by_id == request.user.pk)
            for p in qs.order_by('-created_at')[:80]]})

    image = request.FILES.get('image')
    caption = request.data.get('caption', '')
    if not isinstance(caption, str):
        return Response({'detail': 'Caption must be text.'}, status=400)
    caption = caption.strip()
    if not image or image.size > MAX_BYTES or image.size == 0:
        return Response({'detail': 'Select an image no larger than 4 MB.'}, status=400)
    if len(caption) > 160:
        return Response({'detail': 'Caption is too long.'}, status=400)
    if CampusPhoto.objects.filter(submitted_by=request.user, approved=False).count() >= 15:
        return Response({'detail': 'You have 15 photos awaiting review. Try later.'}, status=429)
    try:
        original = Image.open(image)
        if original.format not in {'JPEG', 'PNG', 'WEBP'}:
            raise ValueError('Unsupported image format')
        original.verify()
        image.seek(0)
        decoded = Image.open(image)
        if decoded.width * decoded.height > 24_000_000 or decoded.width < 64 or decoded.height < 64:
            raise ValueError('Invalid dimensions')
        decoded = decoded.convert('RGB')
        decoded.thumbnail((2200, 2200))
        output = BytesIO()
        decoded.save(output, format='WEBP', quality=83, method=4)
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        return Response({'detail': 'The file must be a valid JPG, PNG or WebP photograph.'}, status=400)
    photo = CampusPhoto(submitted_by=request.user, caption=caption, **photo_target)
    photo.image.save(f'{uuid4().hex}.webp', ContentFile(output.getvalue()), save=True)
    return Response({'id': photo.pk, 'detail': 'Photo uploaded. It will appear publicly after administrator approval.', 'approved': False}, status=201)


@never_cache
@api_view(['GET'])
@authentication_classes([CSRFAuthentication])
@permission_classes([AllowAny])
def photo_image(request, pk):
    if not request.user.is_authenticated:
        return Response(UNAUTHENTICATED, status=401)
    photo = CampusPhoto.objects.filter(pk=pk).first()
    if photo is None or not (photo.approved or photo.submitted_by_id == request.user.pk
                             or request.user.has_perm('campus.change_campusphoto')):
        return Response({'detail': 'Photo not found.'}, status=404)
    try:
        stream = photo.image.open('rb')
    except (FileNotFoundError, OSError):
        return Response({'detail': 'Photo unavailable.'}, status=404)
    return FileResponse(stream, content_type='image/webp', filename='campus-photo.webp')
