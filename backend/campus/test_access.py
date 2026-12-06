import re
from io import StringIO
from pathlib import Path
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core import mail
from django.core.management import call_command
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from .access import directory_allowed
from .models import Person, Room


@override_settings(
    UNIVERSITY_STUDENT_DOMAINS=frozenset({"sdu.edu.kz"}),
    UNIVERSITY_STAFF_DOMAINS=frozenset({"sdu.edu.kz"}),
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    OPENAI_API_KEY="",
)
class DirectoryAccessTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        for command in ("seed_campus", "import_teachers", "seed_campus_places", "seed_campus_services"):
            call_command(command, stdout=StringIO())
        cls.user = get_user_model().objects.create_user("240000001@sdu.edu.kz", "Campus-access-934!")
        cls.visitor = get_user_model().objects.create_user("visitor@example.invalid", "Campus-access-934!")

    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.client.force_login(self.user)
        self.token = self.client.get("/api/auth/me/").data["csrf_token"]
        self.client.credentials(HTTP_X_CSRFTOKEN=self.token)

    def verify(self, email="240000001@sdu.edu.kz"):
        started = self.client.post("/api/profile/verification/start/", {"email": email}, format="json")
        self.assertEqual(started.status_code, 200, started.data)
        code = re.search(r"\b(\d{6})\b", mail.outbox[-1].body)[1]
        return self.client.post("/api/profile/verification/confirm/", {"code": code}, format="json")

    def directory(self):
        return self.client.get("/api/campus/search/", {"q": "Aleksei", "type": "person"})

    def test_numeric_email_suggests_student_but_needs_ownership_proof(self):
        state = self.client.get("/api/auth/me/").data
        self.assertEqual(state["suggested_role"], "STUDENT")
        self.assertEqual(state["profile_type"], "VISITOR")
        self.assertFalse(state["can_view_directory"])
        self.assertEqual(self.directory().status_code, 403)
        self.assertEqual(self.verify().data["profile_type"], "STUDENT")
        self.assertEqual(self.directory().status_code, 200)
        self.assertTrue(self.directory().data["results"])
        self.assertTrue(self.client.get("/api/auth/me/").data["can_view_directory"])
        self.user.refresh_from_db()
        self.assertFalse(self.user.is_staff)

    def test_named_email_automatically_verifies_as_staff(self):
        self.assertEqual(self.verify("aliya.surname@sdu.edu.kz").data["profile_type"], "STAFF")
        self.assertEqual(self.directory().status_code, 200)

    def test_student_cannot_request_staff_and_other_edu_domains_are_visitors(self):
        for payload in ({"email": self.user.email, "role": "STAFF"},
                        {"email": "240000001@another.edu.kz"},
                        {"email": "240000001@sdu.edu.kz.evil.invalid"},
                        {"email": "240000001@evil.sdu.edu.kz"},
                        {"email": "service123@sdu.edu.kz"}):
            with self.subTest(payload=payload):
                self.assertEqual(self.client.post("/api/profile/verification/start/", payload, format="json").status_code, 400)
        self.assertEqual(len(mail.outbox), 0)
        self.assertEqual(self.directory().status_code, 403)

    def test_visitor_search_and_room_cards_do_not_contain_people(self):
        found = self.client.get("/api/campus/search/", {"q": "Aleksei"}).data
        self.assertEqual(found["results"], [])
        self.assertEqual(found["faculties"], [])
        room = Room.objects.get(code="F307")
        location = self.client.get("/api/campus/location/", {"type": "room", "id": room.pk})
        self.assertEqual(location.status_code, 200)
        self.assertEqual(location.data["people"], [])
        self.assertNotIn("Aleksei", str(location.data))
        services = self.client.get("/api/campus/services/").data["services"]
        self.assertTrue(all(not item["service_staff"] for item in services))
        self.assertTrue(any(item["contacts"] for item in services))

    def test_visitor_cannot_replay_person_chat_references(self):
        person = Person.objects.get(full_name="Aleksei Kavokin")
        for payload in ({"message": "Where is Aleksei Kavokin?"},
                        {"message": "Where is the office?", "selection": {"type": "person", "id": person.pk}},
                        {"message": "What is his email?", "context": {"type": "person", "id": person.pk}}):
            with self.subTest(payload=payload), patch("knowledge.chat.Provider") as provider:
                response = self.client.post("/api/campus/chat/", payload, format="json")
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.data["results"], [])
                self.assertEqual(response.data["navigation_targets"], [])
                self.assertNotIn("F307", response.data["reply"])
                self.assertNotIn("Aleksei", str(response.data))
                provider.assert_not_called()

    def test_visitor_choice_and_removal_revoke_access_immediately(self):
        self.assertEqual(self.verify().status_code, 200)
        changed = self.client.patch("/api/profile/", {"profile_type": "VISITOR"}, format="json")
        self.assertFalse(changed.data["can_view_directory"])
        self.assertIsNone(changed.data["suggested_role"])
        self.assertEqual(self.directory().status_code, 403)
        self.client.patch("/api/profile/", {"profile_type": "STUDENT"}, format="json")
        self.assertEqual(self.directory().status_code, 200)
        self.client.delete("/api/profile/verification/")
        self.assertEqual(self.directory().status_code, 403)

    def test_member_request_does_not_leak_permission_to_next_visitor(self):
        self.verify()
        room = Room.objects.get(code="F307")
        params = {"type": "room", "id": room.pk}
        self.assertTrue(self.client.get("/api/campus/location/", params).data["people"])
        visitor = APIClient()
        visitor.force_login(self.visitor)
        self.assertEqual(visitor.get("/api/campus/location/", params).data["people"], [])
        self.assertFalse(directory_allowed())

    def test_public_3d_asset_contains_no_embedded_directory(self):
        viewer = (Path(__file__).resolve().parents[2] / "frontend/public/campus/3d/index.html").read_text()
        self.assertNotIn('"people":', viewer)
        self.assertNotIn("Zhienbaev Sultan", viewer)
        self.assertNotIn("Aleksei Kavokin", viewer)
