from io import StringIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.core.management import call_command, CommandError
from django.test import SimpleTestCase, TestCase

from campus.contact_mapping import make_plan
from campus.models import Person


def person(pk=1, name="Ali Baigelenov", **changes):
    return {"id": pk, "full_name": name, "source_name": name, "source_key": f"fixture-{pk}",
            "contacts": [], "role": "TEACHER", **changes}


def lookup(query="Ali Baigelenov", name="Ali Baigelenov", email="ali.baigelenov@sdu.edu.kz", **changes):
    return {"query": query, "contacts": [{"id": "people/123", "name": name, "email": email}], **changes}


class ContactMappingTests(SimpleTestCase):
    def plan(self, people=None, searches=None):
        return make_plan(people or [person()], searches or [lookup()], "2026-12-05")

    def test_full_name_order_case_titles_and_apostrophes(self):
        result = self.plan([person(name="Dr Ali Baigelenov")], [lookup(name="BAIGELENOV Ali")])
        self.assertEqual(result["rows"][0]["status"], "matched")
        self.assertIn("people/123", result["rows"][0]["contact"]["source"])
        result = self.plan([person(name="Lulu Silas Olan’g")], [lookup(query="Lulu Silas Olan’g", name="Lulu Silas Olan'g")])
        self.assertEqual(result["rows"][0]["status"], "matched")

    def test_transliteration_and_partial_names_require_review(self):
        for name in ["Али Байгеленов", "Ali Baigelinov", "Ali B.", "Ali Baigelenov Other"]:
            with self.subTest(name=name):
                self.assertEqual(self.plan(searches=[lookup(name=name)])["rows"][0]["status"], "review")

    def test_duplicate_database_identities_are_not_merged(self):
        plan = self.plan([person(), person(2, "Baigelenov Ali")])
        self.assertTrue(all(r["status"] == "review" for r in plan["rows"] if r["queries"]))

    def test_two_observed_addresses_are_ambiguous(self):
        row = lookup()
        row["contacts"].append({"id": "people/456", "name": "Ali Baigelenov", "email": "other@sdu.edu.kz"})
        self.assertEqual(self.plan(searches=[row])["rows"][0]["status"], "review")

    def test_invalid_external_and_incomplete_records_are_not_imported(self):
        for email in [None, "", "ali@example.invalid", "not an email@sdu.edu.kz", "240000001@sdu.edu.kz"]:
            self.assertEqual(self.plan(searches=[lookup(email=email)])["rows"][0]["status"], "review")
        self.assertEqual(self.plan([person(name="Ali")], [lookup(query="Ali", name="Ali")])["rows"][0]["status"], "review")

    def test_limit_and_errors_are_not_not_found(self):
        for search, status in [(lookup(saturated=True), "review"), (lookup(error="429"), "lookup_error"),
                               (lookup(contacts=[]), "not_found")]:
            self.assertEqual(self.plan(searches=[search])["rows"][0]["status"], status)

    def test_successful_retry_is_used_and_sources_are_observed(self):
        row = self.plan(searches=[lookup(error="429"), lookup()])["rows"][0]
        self.assertEqual(row["status"], "matched")
        self.assertIn("2026-12-05", row["contact"]["source"])
        self.assertEqual(row["contact"]["value"], "ali.baigelenov@sdu.edu.kz")

    def test_existing_email_owned_by_another_person_is_not_reassigned(self):
        other = person(2, "Other Person", contacts=[{"label": "Email", "value": "ali.baigelenov@sdu.edu.kz", "source": "Fixture"}])
        self.assertEqual(self.plan([person(), other])["rows"][0]["status"], "review")

    def test_fallback_is_linked_to_the_requested_person(self):
        searches = [lookup(contacts=[]), lookup(query="Baigelenov", person_ids=[1])]
        self.assertEqual(self.plan(searches=searches)["rows"][0]["status"], "matched")
        searches[-1]["person_ids"] = [2]
        self.assertEqual(self.plan(searches=searches)["rows"][0]["status"], "not_found")

    def test_same_email_for_different_names_requires_review(self):
        searches = [lookup(), lookup(query="Other Person", name="Other Person")]
        plan = self.plan([person(), person(2, "Other Person")], searches)
        self.assertTrue(all(r["status"] == "review" for r in plan["rows"]))

    def test_homonym_observed_in_another_query_still_requires_review(self):
        searches = [lookup(), lookup(query="Some other search", email="240000001@sdu.edu.kz")]
        row = self.plan(searches=searches)["rows"][0]
        self.assertEqual(row["status"], "review")
        self.assertEqual(len(row["candidates"]), 2)


class ContactImportTests(TestCase):
    def setUp(self):
        self.person = Person.objects.create(source_key="fixture-1", full_name="Ali Baigelenov", source_name="Ali Baigelenov", source="Synthetic fixture")
        self.temp = TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.directory = Path(self.temp.name)
        self.snapshot = [person(self.person.pk, source_key=self.person.source_key)]
        self.write_evidence()

    def write_evidence(self):
        (self.directory / "teachers-before.json").write_text(json.dumps(self.snapshot))
        (self.directory / "search-primary-000.json").write_text(json.dumps([lookup()]))

    def run_command(self, apply=False):
        call_command("map_teacher_emails", directory=self.directory, checked_date="2026-12-05", apply=apply, stdout=StringIO())

    def test_dry_run_then_idempotent_apply_preserves_existing_contacts(self):
        self.person.contacts = [{"label": "Other", "value": "Provided contact", "source": "Original fixture"}]
        self.person.save()
        self.snapshot[0]["contacts"] = self.person.contacts
        self.write_evidence()
        self.run_command()
        self.person.refresh_from_db()
        self.assertEqual(len(self.person.contacts), 1)
        self.run_command(True)
        self.run_command(True)
        self.person.refresh_from_db()
        self.assertEqual(len(self.person.contacts), 2)
        self.assertEqual(self.person.contacts[0]["source"], "Original fixture")
        self.assertTrue((self.directory / "review.html").exists())
        history = [json.loads(line) for line in (self.directory / "import-history.jsonl").read_text().splitlines()]
        self.assertEqual(history[0]["imported"], [self.person.pk])
        self.assertEqual(history[1]["unchanged"], [self.person.pk])
        from campus.data_chat import respond_to_data
        with patch("campus.access.directory_allowed", return_value=True):
            reply = respond_to_data("What is Ali Baigelenov's email?")
        self.assertIn("ali.baigelenov@sdu.edu.kz", reply["reply"])
        self.assertTrue(any("Google Contacts" in source["detail"] for source in reply["data_sources"]))

    def test_stale_contacts_abort_without_overwriting(self):
        self.person.contacts = [{"label": "Other", "value": "Manual edit", "source": "Fixture"}]
        self.person.save()
        with self.assertRaises(CommandError):
            self.run_command(True)
        self.person.refresh_from_db()
        self.assertEqual(len(self.person.contacts), 1)

    def test_archived_person_is_not_changed(self):
        self.person.verification_status = "REVIEW"
        self.person.save()
        with self.assertRaises(CommandError):
            self.run_command(True)
        self.person.refresh_from_db()
        self.assertEqual(self.person.contacts, [])
