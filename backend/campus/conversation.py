"""Grounded RU/EN campus questions. No external model or inferred inventory.

The client carries only the last selected entity, never an executable prompt or
an answer. Every turn resolves that reference against the current inventory.
"""
import re
import unicodedata

from django.db.models import BooleanField, Q
from django.db.models.expressions import RawSQL

from .models import Block, Room, Service
from .navigation import attach_navigation
from .numbering import normalize_room_code
from .views import CYRILLIC_LOWER, CYRILLIC_UPPER, NORMALIZED_SQL, block_data, room_data

MAX_RESULTS = 5
ROOM_RE = re.compile(r"(?<!\w)([AD-IЕІ])[\s-]*([0-9]{2,4})(?!\w)", re.I)
BARREL_RE = re.compile(r"(?<!\w)([A-D])\s*([12])(?!\w)", re.I)
BLOCK_RE = re.compile(r"(?:блок[аеу]?|block|building|where\s+is|где)\s+([AD-IЕІ])(?!\w)", re.I)
WORDS = re.compile(r"[^\W_]+", re.UNICODE)
STOP = set("""
a an the i me my we you your is are be was does do can could would will please
where what which when how at in on to from of for with and or it its there that
this them their about find show tell get go need want help looking some room not cannot t
service services служба службы службу
построй построить проложи проложить navigate navigation directions
а и или я мне меня мой моя мы вы ваш где как какой какая какое какие каком когда
в во на к ко от до для у по о об это этот эта эту том там туда него нее его ее он
она они их не пожалуйста подскажи скажи покажи найди найти хочу нужно нужен нужна именно
можно ли попасть пройти добраться узнать связаться кабинет кабинета кабинете
қай қандай ол оның ал бұл оны жерде қалай бөлме бөлмесі
аудитория аудитории расположен расположена находится находятся
""".split())
INTENT_WORDS = {
    "location": ("where", "locat", "address", "где", "адрес", "располож", "наход", "қайда", "орналас"),
    "floor": ("floor", "этаж", "қабат"),
    "entrance": ("entrance", "entry", "direction", "route", "маршрут", "вход", "пройти", "добраться", "кіре", "кіру", "бару", "жету"),
    "hours": ("hour", "open", "close", "time", "schedule", "час", "откры", "закры", "врем", "график", "уақыт", "сағат", "ашық", "жабыл"),
    "contact": ("contact", "phone", "email", "контакт", "телефон", "почт", "связа", "байланыс", "пошта"),
}
LOCATION_WORDS = ("locat", "address", "располож", "наход", "адрес")


def normal(value):
    return " ".join(unicodedata.normalize("NFKC", value).casefold().replace("ё", "е")
                    .replace("wi-fi", "wifi").replace("wi fi", "wifi").split())


def stem(word):
    if re.search("[а-я]", word) and len(word) > 4:
        for ending in ("иями", "ами", "ями", "ого", "ему", "ому", "ах", "ях", "ом", "ем", "ов", "ей", "а", "я", "ы", "и", "у", "ю", "е", "о"):
            if word.endswith(ending) and len(word) - len(ending) >= 3:
                return word[:-len(ending)]
    return word


def topic_words(message):
    ignored = (*LOCATION_WORDS, "работ", *(prefix for prefixes in INTENT_WORDS.values() for prefix in prefixes))
    return list(dict.fromkeys(stem(word) for word in WORDS.findall(normal(message))
                              if word not in STOP and not word.startswith(ignored)))[:12]


def intents(message):
    words = WORDS.findall(normal(message))
    result = {intent for intent, prefixes in INTENT_WORDS.items()
              if any(word.startswith(prefixes) for word in words)}
    if "get there" in normal(message) or "get to" in normal(message):
        result.add("entrance")
    if (any(word in {"когда", "режим", "будни", "будням", "будние"} or word.startswith("сколь") for word in words)
            and any(word.startswith("работ") for word in words)):
        result.add("hours")
    return result


def rooms():
    return Room.objects.select_related("block", "block__recommended_entrance", "recommended_entrance")


def services():
    return Service.objects.select_related("room__block__recommended_entrance", "room__recommended_entrance")


def service_data(service):
    return {
        "id": service.pk, "type": "service", "name": service.name,
        "description": service.description, "location": service.location,
        "opening_hours": service.opening_hours, "contact": service.contact,
        "source": service.source, "provisional": not service.verified,
        "room": room_data(service.room) if service.room else None,
    }


def reference(item):
    return {"type": item["type"], "id": item["id"]}


def resolve_reference(ref):
    if not ref:
        return None
    kind = ref["type"]
    if kind == "place":
        from .places import places_queryset, place_data
        record = places_queryset().filter(pk=ref["id"]).first()
        return place_data(record) if record else None
    resolvers = {
        "room": (rooms(), room_data),
        "block": (Block.objects.select_related("recommended_entrance"), block_data),
        "service": (services(), service_data),
    }
    if kind not in resolvers:
        return None
    queryset, serialize = resolvers[kind]
    record = queryset.filter(pk=ref["id"]).first()
    return serialize(record) if record else None


def named_matches(queryset, words, json_fields):
    """Bounded SQL search over names and individual aliases/keywords.

    All input is bound as parameters. %, _ and backslash are literal characters.
    Unicode case mapping follows the existing inventory search on C-locale PG.
    """
    if not words:
        return []
    query = Q()
    table = queryset.model._meta.db_table
    for word in words:
        pattern = "%" + word.upper().replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_") + "%"
        clauses = [NORMALIZED_SQL.format(table + ".name") + " LIKE %s"]
        params = [CYRILLIC_LOWER, CYRILLIC_UPPER, pattern]
        for field in json_fields:
            clauses.append("EXISTS (SELECT 1 FROM jsonb_array_elements_text(" + table + "." + field
                           + ") term WHERE " + NORMALIZED_SQL.format("term") + " LIKE %s)")
            params += [CYRILLIC_LOWER, CYRILLIC_UPPER, pattern]
        # bool output is explicit because the expression participates in a filter.
        query |= Q(RawSQL("(" + " OR ".join(clauses) + ")", params, output_field=BooleanField()))
    return list(queryset.filter(query)[:MAX_RESULTS + 1])


def candidates(message):
    codes = {normalize_room_code(letter + digits) for letter, digits in ROOM_RE.findall(message)}
    if codes:
        return [room_data(room) for room in rooms().filter(code__in=codes)[:MAX_RESULTS + 1]]
    aliases = {letter.upper() + digit for letter, digit in BARREL_RE.findall(message)}
    if aliases:
        alias_sql = NORMALIZED_SQL.format("term")
        placeholders = ", ".join(["%s"] * len(aliases))
        query = RawSQL("EXISTS (SELECT 1 FROM jsonb_array_elements_text(campus_room.aliases) term WHERE "
                       + alias_sql + " IN (" + placeholders + "))",
                       [CYRILLIC_LOWER, CYRILLIC_UPPER, *sorted(aliases)], output_field=BooleanField())
        return [room_data(room) for room in rooms().filter(query)[:MAX_RESULTS + 1]]
    block_codes = {normalize_room_code(code) for code in BLOCK_RE.findall(message)}
    bare_code = normalize_room_code(message.strip(" \t\n.?!"))
    if bare_code in Block.Code.values:
        block_codes.add(bare_code)
    words = topic_words(message)
    if len(words) == 1 and normalize_room_code(words[0]) in Block.Code.values:
        block_codes.add(normalize_room_code(words[0]))
    if block_codes:
        return [block_data(block) for block in Block.objects.select_related("recommended_entrance")
                .filter(code__in=block_codes)[:MAX_RESULTS + 1]]
    from .places import places_queryset, place_data
    query = normal(message)
    exact_places = [p for p in places_queryset().order_by("pk")[:500] if any(
        len(normal(alias)) >= 4 and re.search(r"(?<!\w)" + re.escape(normal(alias)) + r"(?!\w)", query)
        for alias in [p.name, *p.aliases])]
    if exact_places:
        return [place_data(p) for p in exact_places[:MAX_RESULTS + 1]]
    place_matches = [place_data(p) for p in named_matches(places_queryset(), words, ("aliases",))]
    result = [service_data(service) for service in named_matches(services(), words, ("aliases", "keywords"))]
    result += [room_data(room) for room in named_matches(rooms(), words, ("aliases",))]
    return (place_matches + result)[:MAX_RESULTS + 1]


def location(item, ru):
    if item["type"] == "place":
        parts = [item.get("location")]
        if item.get("block"):
            parts.append(("Блок " if ru else "Block ") + item["block"]["code"])
        if item.get("floor") is not None:
            parts.append((f"Этаж {item['floor']}" if ru else f"Floor {item['floor']}") if item["floor"] else ("Подвал" if ru else "Basement"))
        return ", ".join(p for p in parts if p) or ("Расположение в текущем источнике не указано." if ru else "Location is not recorded in the current source.")
    if item["type"] in ("service", "place"):
        if item["room"]:
            return location(item["room"], ru)
        return item["location"] or ("Расположение пока не уточнено." if ru else "The location has not been confirmed yet.")
    text = f"Блок {item['block']['code']}" if ru else f"Block {item['block']['code']}"
    if item["type"] == "room":
        floor = item["floor"]
        text += (f", {floor}-й этаж" if ru else f", floor {floor}") if floor else (", подвал" if ru else ", basement")
    return text + "."


def answer(item, requested, ru):
    title = item.get("name") or item.get("code")
    lines = [title + ".", location(item, ru)]
    place = item.get("room") if item["type"] == "service" else item
    if not requested or "entrance" in requested:
        entrance = place.get("entrance") if place else None
        if entrance and entrance["name"]:
            entrance_name = entrance["name"]
            if ru:
                entrance_name = {"MAIN": "Главный вход", "G": "Вход со стороны блока G",
                                 "I": "Вход со стороны блока I"}.get(entrance["code"], entrance_name)
            lines.append(("Рекомендуемый вход: " if ru else "Recommended entrance: ") + entrance_name + ".")
            if entrance["status"] != "USER_REPORTED":
                lines.append("Рекомендация входа требует проверки." if ru else "The entrance recommendation needs verification.")
        elif "entrance" in requested:
            lines.append("Вход пока не уточнён." if ru else "The entrance has not been confirmed yet.")
    if "floor" in requested and (not place or place.get("floor") is None):
        lines.append("Этаж пока не уточнён." if ru else "The floor has not been confirmed yet.")
    if item["type"] in ("service", "place"):
        if not requested and item["description"]:
            lines.append(item["description"])
        if "hours" in requested:
            lines.append((("Часы работы: " if ru else "Opening hours: ") + item["opening_hours"]) if item["opening_hours"] else
                         ("Часы работы пока не уточнены." if ru else "Opening hours have not been confirmed yet."))
        if "contact" in requested:
            contact = item.get("contact") or "; ".join(f"{c['label']}: {c['value']}" for c in item.get("contacts", []))
            lines.append(("Контакты: " if ru else "Contact: ") + contact if contact else
                         ("Контакты пока не уточнены." if ru else "Contact details have not been confirmed yet."))
    elif requested & {"hours", "contact"}:
        lines.append("Часы работы и контакты для этого места не указаны." if ru else "No opening hours or contact details are listed for this place.")
    if item["provisional"]:
        lines.append("Эти сведения предварительные и требуют проверки." if ru else "This information is provisional and needs verification.")
    if place and place is not item and place["provisional"]:
        lines.append("Расположение помещения требует проверки." if ru else "The room location needs verification.")
    return "\n".join(lines)


def respond(message, context=None, selection=None):
    from .data_chat import respond_to_data
    data_answer = respond_to_data(message, context=context, selection=selection)
    if data_answer is not None:
        return data_answer
    ru = bool(re.search("[а-яё]", message, re.I))
    requested = intents(message)
    if selection:
        selected = resolve_reference(selection)
        found = [selected] if selected else []
    else:
        found = candidates(message)
        # Only a question with no new topic may reuse the previous place. A new,
        # unknown room/service must never silently fall back to the old answer.
        explicit = ROOM_RE.search(message) or BARREL_RE.search(message) or BLOCK_RE.search(message)
        if not found and not explicit and not topic_words(message) and requested:
            previous = resolve_reference(context)
            found = [previous] if previous else []
    if len(found) == 1:
        item = found[0]
        return attach_navigation({"status": "answered", "reply": answer(item, requested, ru),
                "results": found, "context": reference(item)})
    if found:
        return attach_navigation({"status": "clarification", "reply": (
            "Нашлось несколько вариантов. Выберите нужное место или уточните название."
            if ru else "I found several matches. Choose a place or give a more specific name."),
            "results": found[:MAX_RESULTS], "context": None})
    reply = ("Уточните кабинет, блок или службу. Например: «Где E204?» или «Где библиотека?»."
             if ru else "Please name a room, block or service. Try ‘Where is E204?’ or ‘Where is the library?’." )
    if topic_words(message) or selection:
        reply = ("Не нашёл это место или службу в справочнике. Проверьте название или номер кабинета."
                 if ru else "I couldn't find that place or service in the directory. Check the name or room number.")
    return {"status": "not_found", "reply": reply, "results": [], "context": None}
