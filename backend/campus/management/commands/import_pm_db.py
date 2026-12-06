"""Import the owner-selected PM workbook snapshot, with reviewed legacy identities."""
import json
import re
from collections import Counter
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils.text import slugify

from campus.models import Block, CampusPlace, DirectoryFaculty, OfficeAssignment, Person, Room
from campus.name_search import normalize_name
from campus.numbering import parse_room_code

DATA = Path(__file__).resolve().parents[2] / "data"
PREFIX = "pm-db-v1:"


def room_codes(label, block=None):
    """Separate room ranges from door suffixes; preserve the original label elsewhere."""
    label = label.strip().upper().replace("–", "-")
    if not label:
        return []
    if re.fullmatch(r"0\d{2}", label) and block == "H":
        label = "H" + label
    base = label.split("/")[0]
    match = re.fullmatch(r"([AD-I])(\d{3})-(?:([AD-I]))?(\d{3})", base)
    if match:
        first, last = int(match[2]), int(match[4])
        if (match[3] and match[3] != match[1]) or last < first or last - first > 20:
            raise ValueError(f"Unsupported room range: {label}")
        codes = [f"{match[1]}{n:03d}" for n in range(first, last + 1)]
    else:
        codes = [base]
    for code in codes:
        _, actual_block, _ = parse_room_code(code)
        if block and actual_block != block:
            raise ValueError(f"Block does not match room {label}")
    return codes


def load_dataset():
    from campus.data.build_pm_dataset import extract
    dataset = json.loads((DATA / "pm-db.json").read_text(encoding="utf-8"))
    manifest = json.loads((DATA / "pm-db-reconciliation.json").read_text(encoding="utf-8"))
    if extract(DATA / "sources" / "PM DB.xlsx") != dataset or dataset["sha256"] != manifest["sha256"]:
        raise ValueError("Workbook snapshot or reviewed reconciliation changed; review it before importing.")
    matches = {(m["sheet"], m["row"]): m for m in manifest["legacy_matches"]}
    people, inventory, labs = [], [], []
    if len(dataset["sheets"]) != 9:
        raise ValueError("Expected eight block sheets and one laboratory sheet.")
    for sheet in dataset["sheets"]:
        is_lab = sheet["name"] == "Лаб"
        header = sheet["rows"][0]["values"]
        expected = "Laboratory / facility" if is_lab else "Block" if sheet["name"] == "Блок A" else "Блок"
        if header.get("A") != expected:
            raise ValueError(f"Unexpected header in {sheet['name']}")
        for row in sheet["rows"][1:]:
            values = row["values"]
            key = f"{PREFIX}{sheet['name']}:{row['row']}"
            source = f"PM DB.xlsx; {sheet['name']}!A{row['row']}:{'E' if is_lab else 'F'}{row['row']}"
            if is_lab:
                if not values.get("A"):
                    continue
                codes = room_codes(values.get("D", ""))
                labs.append({"key": key, "values": values, "codes": codes, "source": source})
                continue
            block = "H" if sheet["name"] == "H блок подвал" else values["A"]
            codes = room_codes(values["C"], block)
            expected_floor = 0 if block == "H" and sheet["name"] == "H блок подвал" else int(float(values["B"]))
            if any(parse_room_code(c)[2] != expected_floor for c in codes):
                raise ValueError(f"Floor mismatch at {source}")
            inventory.append({"codes": codes, "label": values["C"], "source": source, "staff": bool(values.get("D"))})
            if not values.get("D"):
                continue
            if len(codes) != 1:
                raise ValueError(f"Ambiguous person room at {source}")
            match = matches.get((sheet["name"], row["row"]))
            if match and (match["name"] != values["D"] or match["room"] != values["C"]):
                raise ValueError(f"Reviewed identity changed at {source}")
            name = values["D"]
            title = "Dr" if name.startswith("Dr ") else ""
            position = values.get("E", "")
            role = "TEACHER" if re.search(r"professor|lecturer|teacher|instructor|teaching", position, re.I) else "STAFF" if position else "UNKNOWN"
            suffix = values["C"].partition("/")[2]
            people.append({"key": match["legacy_key"] if match else key, "name": name,
                           "full_name": name.removeprefix("Dr "), "title": title, "role": role,
                           "code": codes[0], "block": block, "label": values["C"], "position": position,
                           "door": {"1": "RIGHT", "2": "CENTRAL", "3": "LEFT"}.get(suffix, ""),
                           "note": values.get("F", ""), "source": source})
    if len(people) != 411 or len(labs) != 29 or len({p["key"] for p in people}) != len(people):
        raise ValueError("Source record count or identity keys changed; review the source snapshot.")
    if len(matches) != 204 or not set(m["legacy_key"] for m in matches.values()).issubset({p["key"] for p in people}):
        raise ValueError("Incomplete legacy reconciliation.")
    return people, inventory, labs, manifest["absent_legacy_keys"]


class Command(BaseCommand):
    help = "Update staff, offices and laboratories from the reviewed PM DB.xlsx snapshot."

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true")
        parser.add_argument("--report", type=Path)

    @transaction.atomic
    def handle(self, *args, **options):
        try:
            people, inventory, labs, absent = load_dataset()
        except (ValueError, KeyError) as error:
            raise CommandError(str(error)) from error
        counts = Counter()
        changes = []

        def upsert(model, lookup, defaults):
            obj, created = model.objects.get_or_create(**lookup, defaults=defaults)
            kind = model._meta.model_name
            if created:
                counts[kind + "_created"] += 1
                changes.append({"model": kind, "id": obj.pk, "action": "created", "key": str(lookup)})
            else:
                diff = {k: {"before": getattr(obj, k).pk if hasattr(getattr(obj, k), "pk") else getattr(obj, k),
                            "after": v.pk if hasattr(v, "pk") else v}
                        for k, v in defaults.items() if getattr(obj, k) != v}
                if diff:
                    for k, v in defaults.items():
                        setattr(obj, k, v)
                    obj.save()
                    counts[kind + "_updated"] += 1
                    changes.append({"model": kind, "id": obj.pk, "action": "updated", "fields": diff})
            return obj

        missing = set("DEFGHI") - set(Block.objects.values_list("code", flat=True))
        if missing:
            raise CommandError("Run seed_campus before importing; missing blocks: " + ", ".join(sorted(missing)))
        # A is source-listed inventory; retain existing block ordering and entrances.
        if not Block.objects.filter(code="A").exists():
            order = max(Block.objects.values_list("horizontal_order", flat=True)) + 1
            upsert(Block, {"code": "A"}, {"name": "Block A", "horizontal_order": order})
        blocks = {b.code: b for b in Block.objects.all()}
        groups = {code: upsert(DirectoryFaculty, {"code": f"BLOCK_{code}"}, {"name": f"Block {code}"})
                  for code in "ADEFGHI"}
        rooms = {}
        for entry in inventory:
            for code in entry["codes"]:
                _, block, floor = parse_room_code(code)
                room = rooms.get(code) or Room.objects.filter(code=code).first()
                defaults = {"block": blocks[block], "floor": floor, "source": "PM DB.xlsx; room inventory"}
                if entry["staff"] and (room is None or room.kind != Room.Kind.BARREL):
                    defaults["kind"] = Room.Kind.STAFF_OFFICE
                if room is None:
                    defaults["name"] = f"Room {code}"
                rooms[code] = upsert(Room, {"code": code}, defaults)
        for row in people:
            person = upsert(Person, {"source_key": row["key"]}, {
                "full_name": row["full_name"], "source_name": row["name"], "title": row["title"],
                "role": row["role"], "verification_status": Person.Verification.LISTED,
                "source": row["source"], "source_image": "", "note": row["note"],
            })
            upsert(OfficeAssignment, {"source_key": row["key"] + ":office"}, {
                "person": person, "faculty": groups[row["block"]], "room": rooms[row["code"]],
                "source_room": row["label"], "door": row["door"], "alternative_label": "",
                "position": row["position"], "note": row["source"] + ("; " + row["note"] if row["note"] else ""),
            })
        # A missing source entry is retained for recovery but excluded from published search.
        for person in Person.objects.filter(source_key__in=absent):
            if person.verification_status != Person.Verification.REVIEW:
                person.verification_status = Person.Verification.REVIEW
                person.note = "Not listed in the owner-selected PM DB.xlsx snapshot; retained for historical recovery."
                person.save()
                counts["legacy_archived"] += 1
                changes.append({"model": "person", "id": person.pk, "action": "archived", "name": person.full_name})
        for lab in labs:
            values, codes = lab["values"], lab["codes"]
            room = None
            for code in codes:
                _, block, floor = parse_room_code(code)
                existing = Room.objects.filter(code=code).first()
                defaults = {"block": blocks[block], "floor": floor, "source": "PM DB.xlsx; room inventory"}
                if existing is None or existing.kind not in {Room.Kind.BARREL, Room.Kind.STAFF_OFFICE}:
                    defaults["kind"] = Room.Kind.LABORATORY
                if existing is None:
                    defaults["name"] = f"Room {code}"
                linked = upsert(Room, {"code": code}, defaults)
                if len(codes) == 1:
                    room = linked
            block = blocks[parse_room_code(codes[0])[1]] if codes else None
            lab_type = values.get("B", "")
            responsible = values.get("E", "")
            staff = []
            if responsible:
                founder = responsible.endswith(" (founder)")
                name = responsible.removesuffix(" (founder)")
                staff = [{"name": name, "role": "Founder" if founder else "Responsible person"}]
                # Exact source names can link a responsibility, never infer an office from a lab.
                candidates = list(Person.objects.exclude(verification_status="REVIEW").filter(search_original=normalize_name(name)))
                if not candidates:
                    upsert(Person, {"source_key": PREFIX + "responsible:" + slugify(name)}, {
                        "full_name": name, "source_name": name, "title": "", "role": "STAFF",
                        "verification_status": Person.Verification.LISTED, "source_image": "", "source": lab["source"],
                        "note": "Laboratory responsibility listed in source; personal office not specified.",
                    })
            slug = slugify(values["A"].replace("/", " "))
            upsert(CampusPlace, {"slug": slug}, {
                "name": values["A"], "category": "LABORATORY" if "lab" in lab_type.lower() else "OTHER",
                "description": ". ".join(v for v in [lab_type, values.get("C", "")] if v),
                "location": values.get("D", ""), "room": room, "block": block,
                "floor": parse_room_code(codes[0])[2] if codes else None,
                "aliases": list(dict.fromkeys([*codes, *([values["D"]] if values.get("D") else [])])),
                "details": [], "service_staff": staff, "source": lab["source"],
                "map_element": f"block:{block.code}" if block else "",
                "verification_status": "UNVERIFIED", "verified_at": None,
            })
        if options["dry_run"]:
            transaction.set_rollback(True)
        report = {"dry_run": options["dry_run"], "source": "PM DB.xlsx", "effective_date": None,
                  "source_staff_rows": len(people), "source_laboratories": len(labs),
                  "counts": dict(counts), "changes": changes}
        if options["report"]:
            options["report"].parent.mkdir(parents=True, exist_ok=True)
            options["report"].write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        self.stdout.write(("DRY RUN (rolled back): " if options["dry_run"] else "Imported: ") + json.dumps(dict(counts)))
