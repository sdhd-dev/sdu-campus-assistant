import json
from django.test import SimpleTestCase, TestCase

from campus.contact_review import make_reviewed_plan, name_based_email
from campus.test_contact_mapping import person, lookup, ContactImportTests

POLICY = {"description": "Owner-approved rules", "confirmed_candidates": {}}


class OwnerPolicyTests(SimpleTestCase):
    def plan(self, people=None, searches=None, policy=None):
        return make_reviewed_plan(people or [person()], searches or [lookup()], "2026-12-05", policy or POLICY)

    def test_extra_names_and_word_order_are_accepted(self):
        row = self.plan([person(name="Raj Kumar")], [lookup(query="Raj Kumar", name="Raj Kumar Sharma", email="rajkumar.sharma@sdu.edu.kz")])["rows"][0]
        self.assertEqual(row["status"], "matched")
        self.assertEqual(row["contacts"][0]["value"], "rajkumar.sharma@sdu.edu.kz")
        self.assertEqual(self.plan(searches=[lookup(name="Baigelenov Ali")])["rows"][0]["status"], "matched")
        row = self.plan([person(name="Bolat L. Tatibekov")], [lookup(query="Bolat L. Tatibekov", name="Bolat Tatibekov", email="bolat.tatibekov@sdu.edu.kz")])["rows"][0]
        self.assertEqual(row["status"], "matched")

    def test_numeric_accounts_are_removed_before_collecting_all_named_addresses(self):
        query = lookup()
        query["contacts"] += [{"id": "people/456", "name": "Ali Baigelenov", "email": "a.baigelenov@sdu.edu.kz"},
                              {"id": "people/789", "name": "Ali Baigelenov", "email": "240103134@sdu.edu.kz"}]
        row = self.plan(searches=[query])["rows"][0]
        self.assertEqual(row["status"], "matched")
        self.assertEqual({c["value"] for c in row["contacts"]}, {"ali.baigelenov@sdu.edu.kz", "a.baigelenov@sdu.edu.kz"})
        self.assertEqual(len(row["excluded_candidates"]), 1)

    def test_other_names_from_surname_search_are_never_assigned(self):
        query = lookup(name="Ainash Baigelenova", email="ainash.baigelenova@sdu.edu.kz")
        row = self.plan(searches=[query])["rows"][0]
        self.assertEqual(row["status"], "review")
        self.assertEqual(row["contacts"], [])

    def test_first_name_only_stays_unresolved(self):
        row = self.plan([person(name="Ali")], [lookup(query="Ali")])["rows"][0]
        self.assertEqual(row["status"], "review")

    def test_explicit_confirmation_is_still_required_for_changed_surname(self):
        people = [person(name="Madina Kenzhegaranova")]
        searches = [lookup(query="Madina Kenzhegaranova", name="Madina Kenzhegara", email="madina.kenzhegara@sdu.edu.kz")]
        self.assertEqual(self.plan(people, searches)["rows"][0]["status"], "review")
        approved = {**POLICY, "confirmed_candidates": {"1": ["people/123"]}}
        self.assertEqual(self.plan(people, searches, approved)["rows"][0]["status"], "matched")

    def test_numeric_only_results_are_excluded(self):
        row = self.plan(searches=[lookup(email="240103134@sdu.edu.kz")])["rows"][0]
        self.assertEqual(row["status"], "excluded")
        self.assertIsNone(row["contact"])

    def test_duplicate_local_records_and_email_collisions_stay_unresolved(self):
        rows = self.plan([person(), person(2)])["rows"]
        self.assertTrue(all(row["status"] == "review" for row in rows))

    def test_standard_transliteration_does_not_require_arbitrary_fuzzy_matching(self):
        row = self.plan([person(name="Nurlybekova Gaukhar")], [lookup(query="Nurlybekova Gaukhar", name="Gauhar Nurlybekova", email="gauhar.nurlybekova@sdu.edu.kz")])["rows"][0]
        self.assertEqual(row["status"], "matched")
        row = self.plan(searches=[lookup(name="Ali Baigelinov", email="ali.baigelinov@sdu.edu.kz")])["rows"][0]
        self.assertEqual(row["status"], "review")

    def test_shared_mailboxes_and_mixed_numeric_addresses_are_not_personal_name_addresses(self):
        for email in ["help@sdu.edu.kz", "office.admin@sdu.edu.kz", "ali.baigelenov12@sdu.edu.kz"]:
            self.assertFalse(name_based_email({"name": "Ali Baigelenov", "email": email}))


class MultiEmailImportTests(TestCase):
    setUp = ContactImportTests.setUp
    write_evidence = ContactImportTests.write_evidence
    def test_multiple_emails_are_appended_once_with_preserved_sources(self):
        from django.core.management import call_command
        from io import StringIO
        evidence = lookup()
        evidence["contacts"].append({"id": "people/456", "name": "Ali Baigelenov", "email": "a.baigelenov@sdu.edu.kz"})
        (self.directory / "search-primary-000.json").write_text(json.dumps([evidence]))
        policy = self.directory / "owner-policy.json"
        policy.write_text(json.dumps(POLICY))
        for _ in range(2):
            call_command("map_teacher_emails", directory=self.directory, checked_date="2026-12-05", owner_policy=policy, apply=True, stdout=StringIO())
        self.person.refresh_from_db()
        self.assertEqual(len(self.person.contacts), 2)
        self.assertTrue(all("Google Contacts" in c["source"] for c in self.person.contacts))
