"""Session-protected inventory search. Numbering never creates inventory."""
import re

from django.db import DatabaseError
from django.db.models import Case, IntegerField, Q, Value, When
from django.db.models.expressions import RawSQL
from django.views.decorators.cache import never_cache
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from accounts.views import CSRFAuthentication, UNAUTHENTICATED
from .models import Block, DirectoryFaculty, Room
from .directory import matching_people, person_data, room_people, room_office_prefetch
from .numbering import normalize_room_code
from .access import directory_allowed

MAX_QUERY_LENGTH = 80
MAX_PAGE = 100
MAX_PAGE_SIZE = 50

# C-locale databases do not necessarily case-map Cyrillic with UPPER alone.
# Keep prepared Russian names searchable independently of the cluster locale.
CYRILLIC_LOWER = "абвгдеёжзийклмнопрстуфхцчшщъыьэюя"
CYRILLIC_UPPER = CYRILLIC_LOWER.upper()
NORMALIZED_SQL = "translate(UPPER(btrim(regexp_replace({}, '\\s+', ' ', 'g'))), %s, %s)"


def normalized(value):
    return " ".join(value.split()).upper()


def entrance_data(entrance, block, override=False):
    # The prepared schema has no confidence field for room-specific overrides.
    # Never borrow the block's confidence for a different entrance.
    return {
        "code": entrance.code if entrance else None,
        "name": entrance.name if entrance else None,
        "description": entrance.description if entrance else "",
        "status": "UNKNOWN" if override else block.recommendation_status,
        "note": "Room-specific recommendation; confidence not confirmed." if override
                else block.recommendation_note,
    }


def block_details(block):
    return {"id": block.pk, "code": block.code, "name": block.name,
            "faculty_name": block.faculty_name, "faculty_source": block.faculty_source}


def room_data(room):
    return {
        "id": room.pk, "type": "room", "code": room.code, "name": room.name,
        "block": block_details(room.block),
        "floor": room.floor, "kind": room.kind, "description": room.description,
        "entrance": entrance_data(room.effective_entrance, room.block,
                                  override=room.recommended_entrance_id is not None),
        "source": room.source,
        "provisional": not room.source or room.source.startswith(("Сгенерировано", "Office transcription:", "3D atlas:")),
        "people": room_people(room),
    }


def block_data(block):
    return {
        "id": block.pk, "type": "block", "code": block.code, "name": block.name,
        "block": block_details(block),
        "description": block.recommendation_note,
        "entrance": entrance_data(block.recommended_entrance, block),
        "source": "", "provisional": True,
    }


@never_cache
@api_view(["GET"])
@authentication_classes([CSRFAuthentication])
@permission_classes([AllowAny])
def search(request):
    if not request.user.is_authenticated:
        return Response(UNAUTHENTICATED, status=401)
    raw = request.query_params.get("q", "")
    if len(raw) > MAX_QUERY_LENGTH:
        return Response({"detail": "The query must not exceed 80 characters."}, status=400)
    try:
        page = int(request.query_params.get("page", "1"))
        size = int(request.query_params.get("page_size", "20"))
        if not 1 <= page <= MAX_PAGE or not 1 <= size <= MAX_PAGE_SIZE:
            raise ValueError
    except ValueError:
        return Response({"detail": "page: 1–100; page_size: 1–50."}, status=400)
    query = normalized(raw)
    faculty = request.query_params.get("faculty", "").strip().upper()
    result_type = request.query_params.get("type", "")
    if result_type not in {"", "person"}:
        return Response({"detail": "Choose person or omit the result type."}, status=400)
    member = directory_allowed()
    if not member and (result_type == "person" or faculty):
        return Response({"detail": "Verify your SDU email to access the staff directory."}, status=403)
    try:
        faculties = list(DirectoryFaculty.objects.filter(
            officeassignment__person__verification_status__in=["LISTED", "VERIFIED"]
        ).distinct().order_by("code").values("code", "name")) if member else []
    except DatabaseError:
        return Response({"detail": "Search is temporarily unavailable. Please retry."}, status=503)
    if faculty and faculty not in {group["code"] for group in faculties}:
        return Response({"detail": "Choose a listed staff group."}, status=400)
    empty = {"query": query, "count": 0, "page": page, "page_size": size,
             "next_page": None, "results": []}
    if not query:
        return Response({**empty, "faculties": faculties})
    code = normalize_room_code(re.sub(r"[\s-]+", "", query))
    block_code = re.sub(r"^(БЛОК|BLOCK)\s+", "", query)
    # JSON aliases are compared individually, not as serialized JSON text.
    # The escaped LIKE argument keeps %, _ and backslashes literal.
    pattern = "%" + query.replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_") + "%"
    is_block = block_code in Block.Code.values
    alias_sql = NORMALIZED_SQL.format("a")
    rooms = Room.objects.select_related("block", "block__recommended_entrance", "recommended_entrance").annotate(
        normalized_name=RawSQL(NORMALIZED_SQL.format("campus_room.name"), [CYRILLIC_LOWER, CYRILLIC_UPPER]),
        alias_exact=RawSQL("EXISTS (SELECT 1 FROM jsonb_array_elements_text(campus_room.aliases) a WHERE "
                           + alias_sql + " = %s)", [CYRILLIC_LOWER, CYRILLIC_UPPER, query]),
        alias_partial=RawSQL("EXISTS (SELECT 1 FROM jsonb_array_elements_text(campus_room.aliases) a WHERE "
                             + alias_sql + " LIKE %s)", [CYRILLIC_LOWER, CYRILLIC_UPPER, pattern]),
    )
    room_filter = Q(block__code=block_code) if is_block else (
        Q(code__icontains=code) | Q(normalized_name__contains=query) | Q(alias_partial=True))
    rooms = rooms.filter(room_filter).annotate(
        rank=Case(When(Q(code__iexact=code) | Q(normalized_name=query) | Q(alias_exact=True), then=Value(0)),
                  default=Value(1), output_field=IntegerField()),
    ).order_by("rank", "code")
    blocks = Block.objects.select_related("recommended_entrance").annotate(
        normalized_name=RawSQL(NORMALIZED_SQL.format("campus_block.name"), [CYRILLIC_LOWER, CYRILLIC_UPPER]),
        normalized_faculty=RawSQL(NORMALIZED_SQL.format("campus_block.faculty_name"), [CYRILLIC_LOWER, CYRILLIC_UPPER]),
    ).filter(Q(code=block_code) if is_block else (Q(normalized_name__contains=query) | Q(normalized_faculty__contains=query))).annotate(
        rank=Case(When(code=block_code, then=Value(0)),
                  default=Value(1), output_field=IntegerField())).order_by("rank", "code")
    try:
        from .places import places_queryset, place_data
        places = places_queryset().annotate(
            normalized_name=RawSQL(NORMALIZED_SQL.format("campus_campusplace.name"), [CYRILLIC_LOWER, CYRILLIC_UPPER]),
            alias_exact=RawSQL("EXISTS (SELECT 1 FROM jsonb_array_elements_text(campus_campusplace.aliases) a WHERE " + alias_sql + " = %s)", [CYRILLIC_LOWER, CYRILLIC_UPPER, query]),
            alias_partial=RawSQL("EXISTS (SELECT 1 FROM jsonb_array_elements_text(campus_campusplace.aliases) a WHERE " + alias_sql + " LIKE %s)", [CYRILLIC_LOWER, CYRILLIC_UPPER, pattern]),
        ).filter(Q(normalized_name__contains=query) | Q(alias_partial=True) | Q(slug__iexact=raw.strip()) | Q(room__code__iexact=code)).annotate(
            rank=Case(When(Q(normalized_name=query) | Q(alias_exact=True) | Q(slug__iexact=raw.strip()), then=Value(0)), default=Value(1), output_field=IntegerField())
        ).order_by("rank", "slug")
        if faculty or result_type == "person":
            rooms, blocks, places = rooms.none(), blocks.none(), places.none()
        rooms = rooms.prefetch_related(room_office_prefetch())
        people = matching_people(raw, faculty) if member else matching_people(raw, faculty).none()
        count = rooms.count() + blocks.count() + places.count() + people.count()
        end = page * size
        # Each independently ordered source only needs its first `end` rows.
        # Sorting that bounded merge yields stable pagination across both types.
        matches = [(r.rank, r.code, "room", room_data(r)) for r in rooms[:end]]
        matches += [(b.rank, b.code, "block", block_data(b)) for b in blocks[:end]]
        matches += [(p.rank, p.slug, "place", place_data(p)) for p in places[:end]]
        matches += [(p.rank, p.search_name, "person", person_data(p)) for p in people[:end]]
        matches.sort(key=lambda item: item[:3])
        return Response({**empty, "count": count, "faculties": faculties,
                         "next_page": page + 1 if count > end and page < MAX_PAGE else None,
                         "results": [{**item[3], "exact_match": item[0] == 0} for item in matches[(page - 1) * size:end]]})
    except DatabaseError:
        return Response({"detail": "Search is temporarily unavailable. Please retry."}, status=503)
