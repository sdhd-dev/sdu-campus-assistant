"""Review cached lookup evidence and append only unique observed staff emails."""
import json
from datetime import datetime, timezone
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from campus.contact_mapping import make_plan, write_reports
from campus.directory import visible_people
from campus.models import Person


class Command(BaseCommand):
    help = "Review cached Google Contacts evidence with strict or owner-approved rules; --apply appends the selected contacts."

    def add_arguments(self, parser):
        parser.add_argument("--directory", required=True, type=Path)
        parser.add_argument("--checked-date", required=True)
        parser.add_argument("--apply", action="store_true")
        parser.add_argument("--owner-policy", type=Path)

    def handle(self, *args, **options):
        directory = options["directory"]
        try:
            snapshot = json.loads((directory / "teachers-before.json").read_text())
            searches = [row for path in sorted(directory.glob("search-*.json")) for row in json.loads(path.read_text())]
            plan = make_plan(snapshot, searches, options["checked_date"])
            if options["owner_policy"]:
                from campus.contact_review import make_reviewed_plan
                policy = json.loads(options["owner_policy"].read_text())
                plan = make_reviewed_plan(snapshot, searches, options["checked_date"], policy)
            write_reports(plan, directory)
        except (ValueError, KeyError, TypeError, OSError) as error:
            raise CommandError(f"Invalid cached evidence: {error}") from error
        imported, unchanged, added_contacts = [], [], []
        if options["apply"]:
            with transaction.atomic():
                people = {p.pk: p for p in visible_people().select_for_update().filter(pk__in=[p["id"] for p in snapshot])}
                # Prevent a stale snapshot from overwriting edits made while Google was queried.
                for original in snapshot:
                    person = people.get(original["id"])
                    if not person or (person.full_name, person.source_name, person.source_key) != (
                        original["full_name"], original["source_name"], original["source_key"]):
                        raise CommandError(f"Directory identity changed for ID {original['id']}; no contacts imported.")
                for row in plan["rows"]:
                    if row["status"] != "matched":
                        continue
                    person = people[row["person_id"]]
                    contacts = row.get("contacts") or [row["contact"]]
                    current_values = {c["value"].casefold() for c in person.contacts}
                    missing = [c for c in contacts if c["value"].casefold() not in current_values]
                    if not missing:
                        unchanged.append(person.pk)
                        continue
                    original = next(p for p in snapshot if p["id"] == person.pk)
                    if person.contacts != original["contacts"]:
                        raise CommandError(f"Contacts changed for ID {person.pk}; no contacts imported.")
                    if any(any(c["value"].casefold() in {new['value'].casefold() for new in missing} for c in other.contacts)
                           for other in Person.objects.exclude(pk=person.pk).exclude(contacts=[])):
                        raise CommandError(f"Email collision for ID {person.pk}; no contacts imported.")
                    person.contacts = [*person.contacts, *missing]
                    person.full_clean()
                    person.save(update_fields=["contacts"])
                    imported.append(person.pk)
                    added_contacts.extend({"person_id": person.pk, **contact} for contact in missing)
            result = {"imported": imported, "unchanged": unchanged, "summary": plan["summary"],
                      "added_contacts": added_contacts,
                      "total_matched_emails": sum(len(row.get('contacts') or [row['contact']]) for row in plan['rows'] if row['status'] == 'matched'),
                      "applied_at": datetime.now(timezone.utc).isoformat()}
            (directory / "import-result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2))
            with (directory / "import-history.jsonl").open("a", encoding="utf-8") as history:
                history.write(json.dumps(result, ensure_ascii=False) + "\n")
            plan["import_result"] = result
            write_reports(plan, directory)
        self.stdout.write(json.dumps({"summary": plan["summary"], "imported": len(imported),
            "added_emails": len(added_contacts), "already_present": len(unchanged), "applied": options["apply"], "report": str(directory / "review.html")}))
