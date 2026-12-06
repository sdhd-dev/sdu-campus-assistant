from io import BytesIO, StringIO
from tempfile import TemporaryDirectory
from types import SimpleNamespace

from PIL import Image
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.db import IntegrityError, transaction
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from campus.directory import person_data
from campus.models import CampusPhoto, CampusPlace, Entrance, Person, Room
from campus.navigation import faq_navigation_targets


class StoryAcceptanceTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('seed_campus', stdout=StringIO())
        call_command('import_teachers', stdout=StringIO())
        call_command('import_pm_db', stdout=StringIO())
        cls.user = get_user_model().objects.create_user('stories@example.invalid', 'Story-acceptance-782!')
        cls.other = get_user_model().objects.create_user('other-stories@example.invalid', 'Story-acceptance-782!')

    def setUp(self):
        self.client = APIClient(enforce_csrf_checks=True)
        self.client.force_login(self.user)
        self.token = self.client.get('/api/auth/me/').data['csrf_token']
        self.client.credentials(HTTP_X_CSRFTOKEN=self.token)

    def test_navigation_preference_persists_across_a_new_session(self):
        response = self.client.patch('/api/profile/', {'directions_preference': 'DETAILED'}, format='json')
        self.assertEqual(response.status_code, 200)
        self.user.refresh_from_db()
        self.assertEqual(self.user.directions_preference, 'DETAILED')
        self.assertEqual(self.user.profile_type, 'VISITOR')
        self.assertFalse(self.user.is_staff)
        other_client = APIClient()
        other_client.force_login(self.user)
        self.assertEqual(other_client.get('/api/profile/').data['directions_preference'], 'DETAILED')
        self.assertEqual(other_client.get('/api/auth/me/').data['directions_preference'], 'DETAILED')
        for bad in ['ADMIN', '', True, None, []]:
            response = self.client.patch('/api/profile/', {'directions_preference': bad}, format='json')
            self.assertEqual(response.status_code, 400)
        self.other.refresh_from_db()
        self.assertEqual(self.other.directions_preference, 'BRIEF')
        with self.assertRaises(IntegrityError), transaction.atomic():
            get_user_model().objects.filter(pk=self.user.pk).update(directions_preference='INVALID')

    def test_navigation_inventory_contains_source_rooms_without_fabricated_geometry(self):
        response = self.client.get('/api/campus/navigation/')
        self.assertEqual(response.status_code, 200)
        rows = {r['code']: r for r in response.data['rooms']}
        self.assertEqual(rows['A210']['block'], 'A')
        self.assertEqual(rows['H001']['floor'], 0)
        self.assertIn('I104', rows)
        self.assertNotIn('A999', rows)
        self.assertFalse(any('svg' in r or 'world' in r for r in rows.values()))
        self.assertEqual(APIClient().get('/api/campus/navigation/').status_code, 401)

    @override_settings(OPENAI_API_KEY='')
    def test_laboratory_chat_context_and_route_targets_work_without_provider(self):
        result = self.client.post('/api/campus/chat/', {'message': 'Where is Artificial Intelligence Lab?'}, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.data['results'][0]['room_code'], 'I104')
        self.assertEqual(result.data['context']['type'], 'place')
        self.assertEqual(result.data['navigation_targets'][0]['type'], 'place')
        followup = self.client.post('/api/campus/chat/', {'message': 'Построй маршрут туда', 'context': result.data['context']}, format='json')
        self.assertEqual(followup.status_code, 200, followup.data)
        self.assertEqual(followup.data['navigation_targets'][0]['id'], result.data['results'][0]['id'])
        unknown = self.client.post('/api/campus/chat/', {'message': 'Where is Computer Vision Laboratory?'}, format='json')
        self.assertEqual(unknown.status_code, 200, unknown.data)
        self.assertEqual(unknown.data['navigation_targets'], [])
        self.assertIn('not recorded in the current source', unknown.data['reply'])
        kazakh = self.client.post('/api/campus/chat/', {'message': 'Қай қабатта?', 'context': unknown.data['context']}, format='json')
        self.assertEqual(kazakh.status_code, 200, kazakh.data)
        self.assertNotIn('None', kazakh.data['reply'])
        hours = self.client.post('/api/campus/chat/', {'message': 'Computer Vision Laboratory жұмыс уақыты?'}, format='json')
        self.assertEqual(hours.status_code, 200, hours.data)
        self.assertIn('Жұмыс уақыты дереккөзде көрсетілмеген', hours.data['reply'])
        a = self.client.post('/api/campus/chat/', {'message': 'Where is A-210?'}, format='json')
        self.assertEqual(a.data['results'][0]['code'], 'A210')

    def test_published_contacts_need_a_source_and_survive_source_refresh(self):
        person = Person.objects.get(full_name='Aleksei Kavokin')
        self.assertEqual(person_data(person)['contacts'], [])
        person.contacts = [{'label': 'Email', 'value': 'office@example.invalid'}]
        with self.assertRaises(ValidationError):
            person.save()
        person.contacts = [{'label': 'Email', 'value': 'office@example.invalid', 'source': 'Synthetic acceptance fixture'}]
        person.save()
        call_command('import_pm_db', stdout=StringIO())
        person.refresh_from_db()
        self.assertEqual(person_data(person)['contacts'], person.contacts)

    def test_faq_route_target_requires_the_existing_place_in_answer_and_evidence(self):
        entry = SimpleNamespace(title='Synthetic fixture', body='The Artificial Intelligence Lab is listed here.')
        self.assertEqual(faq_navigation_targets('Ask the Artificial Intelligence Lab.', [entry])[0]['type'], 'place')
        self.assertEqual(faq_navigation_targets('Ask an invented office.', [entry]), [])
        self.assertEqual(faq_navigation_targets('Artificial Intelligence Lab.', [SimpleNamespace(title='Other', body='No location here')]), [])

    def test_entrance_photos_use_moderation_and_private_image_authorization(self):
        entrance = Entrance.objects.get(code='MAIN')
        self.assertEqual(self.client.get('/api/campus/photos/', {'type': 'entrance', 'id': entrance.pk}).data, {'photos': []})
        image = BytesIO()
        Image.new('RGB', (96, 96), 'blue').save(image, format='PNG')
        with TemporaryDirectory() as media, override_settings(MEDIA_ROOT=media):
            response = self.client.post('/api/campus/photos/', {
                'type': 'entrance', 'id': entrance.pk, 'caption': 'Synthetic entrance test',
                'image': SimpleUploadedFile('fixture.png', image.getvalue(), content_type='image/png')}, format='multipart')
            self.assertEqual(response.status_code, 201, response.data)
            photo = CampusPhoto.objects.get(pk=response.data['id'])
            self.assertEqual(photo.entrance_id, entrance.pk)
            self.assertFalse(photo.approved)
            other_client = APIClient()
            other_client.force_login(self.other)
            self.assertEqual(other_client.get('/api/campus/photos/', {'type': 'entrance', 'id': entrance.pk}).data['photos'], [])
            self.assertEqual(other_client.get(f'/api/campus/photos/{photo.pk}/image/').status_code, 404)
            photo.approved = True
            photo.save()
            self.assertEqual(len(other_client.get('/api/campus/photos/', {'type': 'entrance', 'id': entrance.pk}).data['photos']), 1)
            self.assertEqual(APIClient().get(f'/api/campus/photos/{photo.pk}/image/').status_code, 401)
            with self.assertRaises(IntegrityError), transaction.atomic():
                CampusPhoto.objects.create(entrance=entrance, room=Room.objects.first(), submitted_by=self.user, image='invalid.webp')
