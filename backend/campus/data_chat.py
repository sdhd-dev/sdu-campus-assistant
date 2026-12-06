"""Answers from the staff directory and Services cards; no generated facts or identity merges."""
from difflib import SequenceMatcher
import re

from django.db.models import Prefetch

from .directory import person_data, visible_people
from .models import OfficeAssignment
from .name_search import latin_search_key, normalize_name
from .navigation import attach_navigation
from .places import place_data, places_queryset

WORDS = re.compile(r"[^\W_]+", re.UNICODE)
NOISE = set("""
a an the i me my you your is are be was does do can could would will please
where what which when how who at in on to from of for with and or it its there
that this them their about find show tell get go need want help looking some not
office room building floor teacher teachers professor prof dr staff member employee
his her he she him s any have has published available recorded personal lunch email phone contact contacts hours opening schedule entrance campus university route directions navigate there
а и или я мне меня мой моя вы ваш где как какой какая какое какие каком когда кто
в во на к ко от до для у по о об это этот эта эту его ее её он она их него нее неё
пожалуйста подскажи скажи покажи найди найти хочу нужно нужен нужна можно ли именно
там тоже также еще ещё который сколько скольки тут сейчас пожалуйста находится найти есть этого этой этом них им ним ней с со построй маршрут туда
с какого какой кабинет кабинета кабинете кабинеты офис офиса офисе аудитория
этаж этаже этажа блок блока блоке преподаватель преподавателя учитель учителя
сотрудник сотрудника профессор профессора тичер тичера преподаватели работают
контакты контакт телефон телефона почта почту почты email время часы часов приём приема
приема приёма расписание режим работы обед перерыв выходные сегодня завтра университета
қазақша қай қандай ол оның ал бұл оны жерде қалай бөлме бөлмесі кабинеті кім
қайда қабат қабатта нешінші оқытушы оқытушының мұғалім мұғалімнің маған беріңіз
сағат уақыты жұмыс байланыс поштасы мекенжайы SDU
""".casefold().split())
NOISE_PREFIXES = ("кабинет", "преподав", "сотрудник", "учител", "профессор", "контакт", "телефон", "почт",
                  "подска", "расска", "скаж", "наход", "располож", "сколь", "работ", "перерыв", "обед",
                  "офис", "бөлме", "қабат", "жұмыс", "байланыс", "сағат", "уақыт", "суббот", "воскрес", "понедель", "вторник", "сред", "четвер", "пятниц", "выходн", "демалыс", "опубликован", "личн", "связ", "lunch")
STAFF_CUE = re.compile(r"преподав|учител|сотрудник|профессор|тичер|teacher|professor|\bstaff\b|\bprof\b|оқытушы|мұғалім|кабинет|офис|\boffice\b", re.I)
PERSON_REQUEST = re.compile(r"преподав|учител|профессор|тичер|teacher|professor|оқытушы|мұғалім|(?:кабинет|офис).*?\bу\b|\b(?:office|room)\s+(?:of|for)\b", re.I)
FAQ_TOPIC = re.compile(r"справк|заявлен|стипенд|шәкір|анықтама|өтініш|certificate|transcript|application|scholarship|\b(?:gpa|fx|aw|ects)\b", re.I)
SERVICE_ALIASES = {
    "student-service-center": ("цоо", "бқко", "ссц", "ssc", "центр обслуживания студентов", "студенттерге қызмет көрсету орталығы"),
    "international-relations": ("международный отдел", "отдел международных отношений", "международных отношений", "international office", "iro", "халықаралық қатынастар"),
    "medical-center": ("медцентр", "медицинского центра", "медпункта", "медпункт", "medical office", "медициналық орталық"),
    "advising-desk": ("эдвайзинг", "эдвайзинг деск", "эдвайзера", "advising desk", "advisor desk"),
}
TEXT = {
    "ru": dict(records="По загруженному справочнику", office="Кабинет", block="блок", floor="этаж", basement="подвал",
        no_office="Кабинет в данных не указан.", contacts="Опубликованные контакты", missing_contacts="Личные контакты в данных не указаны.",
        no_hours="Часы приёма сотрудника в данных не указаны.", services="По карточке Services", hours="Часы работы", days="Дни работы",
        lunch="Обеденный перерыв", collection="Выдача документов", note="Примечание источника", weekly="Расписание по дням",
        closed="закрыто", missing="в данных не указано", people="Сотрудники службы", location="Расположение",
        provisional="Сведения карточки требуют подтверждения; актуальность расписания не проверена.",
        choose="Нашёл несколько сотрудников. Выберите нужного; одинаковые имена могут относиться к разным записям.",
        suggest="Точного совпадения имени нет. Возможно, вы имели в виду одного из этих сотрудников — выберите для уточнения.",
        not_found="Не нашёл такого сотрудника в загруженном справочнике. Уточните имя или фамилию; кабинет по похожему имени назначать не буду."),
    "en": dict(records="According to the uploaded directory", office="Office", block="block", floor="floor", basement="basement",
        no_office="No office is recorded.", contacts="Published contacts", missing_contacts="Personal contacts are not recorded.",
        no_hours="The person's office hours are not recorded.", services="According to the Services card", hours="Opening hours", days="Working days",
        lunch="Lunch break", collection="Document collection", note="Source note", weekly="Weekly hours",
        closed="closed", missing="not recorded", people="Service staff", location="Location",
        provisional="The card's information needs confirmation; the schedule has not been verified as current.",
        choose="I found several staff entries. Choose one; matching names can refer to different records.",
        suggest="There is no exact name match. Did you mean one of these staff members? Select one to confirm.",
        not_found="I could not find that person in the uploaded directory. Please clarify the name or surname."),
    "kk": dict(records="Жүктелген анықтамалық бойынша", office="Кабинет", block="блок", floor="қабат", basement="жертөле",
        no_office="Кабинет дереккөзде көрсетілмеген.", contacts="Жарияланған байланыс деректері", missing_contacts="Жеке байланыс деректері көрсетілмеген.",
        no_hours="Қызметкердің қабылдау уақыты көрсетілмеген.", services="Services карточкасы бойынша", hours="Жұмыс уақыты", days="Жұмыс күндері",
        lunch="Түскі үзіліс", collection="Құжаттарды алу", note="Дереккөз ескертпесі", weekly="Апталық кесте",
        closed="жабық", missing="дереккөзде көрсетілмеген", people="Қызметкерлер", location="Орналасуы",
        provisional="Карточка мәліметтері растауды қажет етеді; кестенің өзектілігі тексерілмеген.",
        choose="Бірнеше қызметкер табылды. Қажетті жазбаны таңдаңыз.",
        suggest="Аты дәл сәйкес келмеді. Осы қызметкерлердің бірін меңзедіңіз бе? Нақтылау үшін таңдаңыз.",
        not_found="Қызметкер жүктелген анықтамалықтан табылмады. Атын немесе тегін нақтылаңыз."),
}
DAYS = {"ru": ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"],
        "en": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
        "kk": ["Дс", "Сс", "Ср", "Бс", "Жм", "Сб", "Жс"]}


def language(message):
    if re.search(r"[әғқңөұүһі]|қайда|қабат|бөлме", message, re.I):
        return "kk"
    return "ru" if re.search(r"[а-яё]", message, re.I) else "en"


def subjects(message):
    return [w for w in WORDS.findall(normalize_name(message)) if w not in NOISE and not w.startswith(NOISE_PREFIXES)]


def alias_matches(alias, query):
    alias = " ".join(WORDS.findall(normalize_name(alias)))
    if re.search(r"(?<!\w)" + re.escape(alias) + r"(?!\w)", query):
        return True
    def root(word):
        if re.search(r"[а-я]", word):
            for ending in ("иями", "ого", "ему", "ому", "ыми", "ими", "ия", "ию", "ий", "ый", "ой", "ая", "яя", "ое", "ее", "ые", "ие", "ых", "их", "ам", "ям", "ом", "ем", "ов", "ев", "ей", "а", "я", "ы", "и", "у", "ю", "е", "о"):
                if word.endswith(ending) and len(word) - len(ending) >= 4:
                    return word[:-len(ending)]
        return word
    ignored = {"по", "в", "of", "the"}
    pattern = [root(w) for w in alias.split() if w not in ignored]
    words = [root(w) for w in query.split() if w not in ignored]
    return bool(pattern) and any(words[i:i + len(pattern)] == pattern for i in range(len(words) - len(pattern) + 1))


def name_variants(word):
    """Case endings retrieve candidates; they never establish that two records are one person."""
    key = latin_search_key(word)
    values = {key}
    if len(key) >= 5 and key.endswith(("a", "i", "u", "e")):
        values.add(key[:-1])
    if re.search(r"[а-яәғқңөұүһі]", word, re.I):
        for ending in ("ның", "нің", "дың", "дің", "тың", "тің", "ға", "ге", "қа", "ке", "ой", "ей", "ом", "ем", "а", "я", "у", "ю", "ы", "и", "е"):
            if word.endswith(ending) and len(word) - len(ending) >= 3:
                values.add(latin_search_key(word[:-len(ending)]))
    return values - {""}


def people_query(ids):
    return visible_people().filter(pk__in=ids).prefetch_related(Prefetch("offices",
        queryset=OfficeAssignment.objects.select_related("faculty", "room__block").order_by("source_room", "pk")))


def match_people(message):
    words = subjects(message)
    if not words:
        return [], False
    variants = [name_variants(w) for w in words]
    query_keys = [latin_search_key(w) for w in words]
    cue = bool(STAFF_CUE.search(message))
    bare = len(WORDS.findall(normalize_name(message))) == len(words)
    matches, suggestions = [], []
    for person in visible_people().only("id", "full_name", "source_name"):
        names = [w for w in WORDS.findall(normalize_name(person.full_name)) if w != "dr"]
        tokens = [name_variants(w) for w in names]
        # Require distinct name tokens; one query word cannot cover two parts of a name.
        remaining = set(range(len(tokens)))
        hits = 0
        for query in variants:
            found = next((i for i in sorted(remaining) if query & tokens[i]), None)
            if found is not None:
                hits += 1
                remaining.remove(found)
        full_name = hits >= 2 and hits == len(tokens)
        partial_name = (cue or bare) and hits == len(variants) and hits > 0 and all(len(k) >= 3 for k in query_keys)
        if full_name or partial_name:
            matches.append((person.pk, hits, person.full_name))
        elif cue or bare:
            scores = [max((SequenceMatcher(None, q, latin_search_key(n)).ratio() for n in names), default=0) for q in query_keys]
            if scores and min(scores) >= .72 and sum(scores) / len(scores) >= .86 and any(len(k) >= 5 for k in query_keys):
                suggestions.append((person.pk, sum(scores) / len(scores), person.full_name))
    chosen = sorted(matches, key=lambda r: (-r[1], r[2], r[0])) or sorted(suggestions, key=lambda r: (-r[1], r[2], r[0]))
    ids = [r[0] for r in chosen[:6]]
    loaded = {p.pk: p for p in people_query(ids)}
    return [loaded[i] for i in ids], bool(not matches and suggestions)


def source_rows(items, domain):
    rows, seen = [], set()
    for item in items:
        label = ("Staff Directory" if domain == "directory" else "Services") + ": " + item["name"]
        sources = [item.get("source", "")]
        if domain == "directory":
            sources += [c["source"] for c in item.get("contacts", [])]
        for detail in sources:
            if detail and (label, detail) not in seen:
                rows.append({"label": label, "detail": detail})
                seen.add((label, detail))
    return rows


def person_reply(item, requested, lang):
    t = TEXT[lang]
    lines = [f"{t['records']}: {item['name']}."]
    if not item["offices"]:
        lines.append(t["no_office"])
    for office in item["offices"]:
        text = f"{t['office']}: {office['source_room']}"
        if office["room"]:
            room = office["room"]
            floor = f"{t['floor']} {room['floor']}" if room["floor"] else t["basement"]
            text += f" — {t['block']} {room['block']}, {floor}"
        lines.append(text + ".")
        if office.get("position"):
            lines.append(office["position"])
    if "contact" in requested:
        lines.append(t["contacts"] + ": " + "; ".join(f"{c['label']}: {c['value']}" for c in item["contacts"]) if item["contacts"] else t["missing_contacts"])
    if "hours" in requested:
        lines.append(t["no_hours"])
    return "\n".join(lines)


def service_reply(item, requested, lang):
    t = TEXT[lang]
    full = not requested or requested == {"location"}
    lines = [f"{t['services']}: {item['name']}.", f"{t['location']}: {item.get('location') or item.get('room_code') or t['missing']}."]
    if full and item.get("description"):
        lines.append(item["description"])
    if full or "hours" in requested:
        for field, label in [("opening_hours", "hours"), ("working_days", "days"), ("lunch_break", "lunch"), ("document_collection_hours", "collection")]:
            lines.append(f"{t[label]}: {item.get(field) or t['missing']}.")
        weekly = item.get("weekly_hours", {})
        if weekly:
            entries = []
            for day, label in zip(["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"], DAYS[lang]):
                if day in weekly:
                    hours = weekly[day]
                    entries.append(f"{label}: " + (t["closed"] if hours.get("closed") else f"{hours['opens']}–{hours['closes']}"))
            lines.append(t["weekly"] + ": " + "; ".join(entries) + ".")
        if item.get("schedule_note"):
            lines.append(f"{t['note']}: {item['schedule_note']}")
    if full or "contact" in requested:
        contact = "; ".join(f"{c['label']}: {c['value']}" for c in item.get("contacts", []))
        lines.append(f"{t['contacts']}: {contact or t['missing']}.")
    if "staff" in requested:
        staff = "; ".join(f"{p['name']} — {p['role']}" for p in item.get("service_staff", []))
        lines.append(f"{t['people']}: {staff or t['missing']}.")
    if item.get("provisional"):
        lines.append(t["provisional"])
    return "\n".join(lines)


def result(items, domain, message, requested, *, suggest=False):
    lang, t = language(message), TEXT[language(message)]
    ambiguous = domain == "directory" and (len(items) != 1 or suggest)
    status = "clarification" if ambiguous else "answered"
    items = items[:5]
    if ambiguous:
        reply = t["suggest"] if suggest else t["choose"]
    else:
        formatter = person_reply if domain == "directory" else service_reply
        reply = "\n\n".join(formatter(item, requested, lang) for item in items)
    response = {"status": status, "reply": reply, "results": items,
        "context": {"type": items[0]["type"], "id": items[0]["id"]} if len(items) == 1 and not ambiguous else None,
        "data_domain": domain, "data_sources": source_rows(items, domain), "language": lang, "sources": []}
    if ambiguous:
        response["navigation_targets"] = []
        return response
    return attach_navigation(response)


def respond_to_data(message, context=None, selection=None):
    from .conversation import intents, ROOM_RE
    from .access import directory_allowed
    def restricted():
        return {"status": "not_found", "reply": "Confirm your SDU email to view teacher details and offices. / Подтвердите почту SDU, чтобы видеть информацию о преподавателях и их кабинетах.",
                "results": [], "context": None, "data_domain": "directory", "sources": [],
                "data_sources": [], "navigation_targets": [], "language": language(message)}
    requested = intents(message)
    if re.search(r"кто|сотрудник|\bwho\b|\bstaff\b|кім", message, re.I):
        requested.add("staff")
    if re.search(r"lunch|обед|перерыв|түскі|document collection|выдач.*документ", message, re.I):
        requested.add("hours")
    # Naming a service in an academic/procedural question is not a request
    # for its card. Preserve the official FAQ route for those topics.
    if FAQ_TOPIC.search(message) and not requested & {"hours", "contact", "floor", "entrance"}:
        return None
    reference = selection or (context if not subjects(message) else None)
    if reference and reference["type"] == "person":
        if not directory_allowed():
            return restricted()
        person = people_query([reference["id"]]).first()
        if person:
            return result([person_data(person)], "directory", message, requested)
        return {"status": "not_found", "reply": TEXT[language(message)]["not_found"], "results": [], "context": None,
                "data_domain": "directory", "language": language(message), "sources": [], "data_sources": [], "navigation_targets": []}
    people, suggest = match_people(message)
    if people:
        if not directory_allowed():
            return restricted()
        return result([person_data(p) for p in people], "directory", message, requested, suggest=suggest)

    cards = places_queryset().filter(is_service=True).order_by("name")
    if reference and reference["type"] == "place":
        card = cards.filter(pk=reference["id"]).first()
        if card:
            return result([place_data(card)], "services", message, requested)
    query = " ".join(WORDS.findall(normalize_name(message)))
    found = []
    for card in cards:
        aliases = [card.name, *card.aliases, *SERVICE_ALIASES.get(card.slug, ())]
        if any(alias_matches(alias, query) for alias in aliases if alias.strip()):
            found.append(card)
    if not found and re.search(r"(?:все|какие|четыре|all|which|төрт|барлық).*?(?:сервис|служб|service|қызмет)|(?:сервис|служб|service).*?(?:все|all)", query):
        found = list(cards)
    if found:
        return result([place_data(c) for c in found], "services", message, requested)
    if PERSON_REQUEST.search(message) and subjects(message) and not ROOM_RE.search(message):
        if not directory_allowed():
            return restricted()
        return {"status": "not_found", "reply": TEXT[language(message)]["not_found"], "results": [], "context": None,
                "data_domain": "directory", "language": language(message), "sources": [], "data_sources": [], "navigation_targets": []}
    return None
