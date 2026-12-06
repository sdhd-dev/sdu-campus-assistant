from io import StringIO

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from .directory import matching_people, person_data
from .management.commands.import_pm_db import load_dataset, room_codes
from .models import Block, CampusPlace, OfficeAssignment, Person, Room


class PMImportTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command("seed_campus", stdout=StringIO())
        call_command("import_teachers", stdout=StringIO())

    def run_import(self, **kwargs):
        call_command("import_pm_db", stdout=StringIO(), **kwargs)

    def test_snapshot_and_room_ranges(self):
        people, inventory, labs, absent = load_dataset()
        self.assertEqual((len(people), len(labs), len(absent)), (411, 29, 1))
        self.assertEqual(room_codes("F107-108"), ["F107", "F108"])
        self.assertEqual(room_codes("I206–I207"), ["I206", "I207"])
        self.assertEqual(room_codes("G107/1-2"), ["G107"])
        self.assertEqual(room_codes("001", "H"), ["H001"])
        self.assertEqual(room_codes(""), [])
        with self.assertRaises(ValueError):
            room_codes("G107-I108")
        corrected = next(p for p in people if p["name"] == "Darkhan Orynbassarov")
        self.assertEqual(corrected["code"], "G407")

    def test_reconciles_names_positions_and_keeps_existing_ids(self):
        key = "photo-list-v1:G-306:3"
        person = Person.objects.get(source_key=key)
        person_id = person.pk
        office_id = person.offices.get().pk
        self.run_import()
        person.refresh_from_db()
        self.assertEqual((person.pk, person.offices.get().pk), (person_id, office_id))
        self.assertEqual(person.full_name, "Qaswa binte firdous WANI")
        self.assertEqual(person.offices.get().position, "Senior lecturer")
        self.assertEqual(person.offices.get().source_room, "G306")
        self.assertTrue(person.source.startswith("PM DB.xlsx; Блок G!"))
        self.assertEqual(person.note, "")
        self.assertEqual(Person.objects.filter(source__startswith="PM DB.xlsx;").count(), 414)
        self.assertEqual(OfficeAssignment.objects.filter(person__verification_status="LISTED").count(), 411)
        self.assertEqual(Person.objects.get(source_key="photo-list-v1:D-311:2").full_name, "Ashipina Aliya")
        archived = Person.objects.get(source_key="photo-list-v1:I-308:3")
        self.assertEqual(archived.verification_status, "REVIEW")
        self.assertFalse(matching_people("Nurbol Moldabay").exists())

    def test_new_blocks_basements_and_source_only_groups(self):
        self.run_import()
        self.assertEqual(Room.objects.get(code="A210").block.code, "A")
        self.assertEqual(Room.objects.get(code="H001").floor, 0)
        self.assertEqual(Room.objects.get(code="H003").floor, 0)
        rector = person_data(matching_people("Arman Zhumazhanov").get())
        self.assertEqual(rector["offices"][0]["position"], "Rector")
        self.assertEqual(rector["offices"][0]["faculty"]["name"], "Block A")
        self.assertEqual(rector["role"], "STAFF")

    def test_labs_include_unknown_locations_and_responsible_people(self):
        self.run_import()
        self.assertEqual(CampusPlace.objects.filter(source__startswith="PM DB.xlsx;").count(), 29)
        ai = CampusPlace.objects.get(name="Artificial Intelligence Lab")
        self.assertEqual((ai.room.code, ai.block.code, ai.floor), ("I104", "I", 1))
        self.assertIsNone(ai.verified_at)
        self.assertEqual(ai.service_staff, [{"name": "Aigerim Bogyrbayeva", "role": "Founder"}])
        unknown = CampusPlace.objects.get(name="Computer Vision Laboratory")
        self.assertEqual((unknown.room, unknown.block, unknown.floor, unknown.map_element), (None, None, None, ""))
        cisco = CampusPlace.objects.get(name="Cisco Netacad Laboratory")
        self.assertIsNone(cisco.room)
        self.assertEqual(cisco.location, "F107-108")
        self.assertIn("F108", cisco.aliases)
        self.assertEqual(Person.objects.filter(full_name="Cemil Turan").count(), 1)
        self.assertEqual(Person.objects.filter(full_name="Shakhnazar Sultan Manbay").count(), 1)
        self.assertFalse(Person.objects.get(full_name="Aigerim Bogyrbayeva").offices.exists())

    def test_dry_run_rolls_back_and_repeat_changes_nothing(self):
        before = (Person.objects.count(), Room.objects.count(), OfficeAssignment.objects.count(), CampusPlace.objects.count())
        self.run_import(dry_run=True)
        self.assertEqual(before, (Person.objects.count(), Room.objects.count(), OfficeAssignment.objects.count(), CampusPlace.objects.count()))
        self.assertFalse(Block.objects.filter(code="A").exists())
        room = Room.objects.get(code="F307")
        room.description = "Reviewed room description"
        room.save()
        self.run_import()
        snapshot = list(Person.objects.values()), list(OfficeAssignment.objects.values()), list(Room.objects.values()), list(CampusPlace.objects.values())
        output = StringIO()
        call_command("import_pm_db", stdout=output)
        self.assertEqual(output.getvalue().strip(), "Imported: {}")
        self.assertEqual(snapshot, (list(Person.objects.values()), list(OfficeAssignment.objects.values()), list(Room.objects.values()), list(CampusPlace.objects.values())))
        room.refresh_from_db()
        self.assertEqual(room.description, "Reviewed room description")
        with self.assertRaises(CommandError):
            call_command("import_teachers", stdout=StringIO())

    @override_settings(UNIVERSITY_STUDENT_DOMAINS=frozenset({"sdu.edu.kz"}), UNIVERSITY_STAFF_DOMAINS=frozenset({"sdu.edu.kz"}))
    def test_api_exposes_new_groups_offices_and_laboratories(self):
        self.run_import()
        user = get_user_model().objects.create_user(email="pm-import@example.com", password="PM-import-test-987!")
        user.profile_type = user.verified_affiliation = "STUDENT"
        user.university_email = "240000001@sdu.edu.kz"
        user.affiliation_verified_at = timezone.now()
        user.affiliation_source = "EMAIL"
        user.save()
        client = APIClient()
        client.force_login(user)
        response = client.get("/api/campus/search/", {"q": "Kymbat", "faculty": "BLOCK_E", "type": "person"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["results"][0]["offices"][0]["room"]["code"], "E206")
        metadata = client.get("/api/campus/search/", {"q": ""}).data
        self.assertIn("BLOCK_H", {g["code"] for g in metadata["faculties"]})
        self.assertEqual(len(metadata["faculties"]), 7)
        lab = client.get("/api/campus/search/", {"q": "Artificial Intelligence Lab"}).data["results"][0]
        self.assertEqual(lab["service_staff"][0]["name"], "Aigerim Bogyrbayeva")
        location = client.get("/api/campus/location/", {"type": "room", "code": "A210"})
        self.assertEqual(location.status_code, 200)
        self.assertEqual(len(location.data["people"]), 7)
