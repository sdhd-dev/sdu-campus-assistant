from io import BytesIO, StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
import json

from PIL import Image, PngImagePlugin
from django.contrib import admin
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import TestCase, override_settings, RequestFactory
from rest_framework.test import APIClient
from .models import Room, CampusPhoto, RoomDescriptionSuggestion, CampusPlace


class V46IntegrationTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        call_command('seed_campus', stdout=StringIO(), stderr=StringIO())
        call_command('seed_campus_places', stdout=StringIO(), stderr=StringIO())
        cls.owner = get_user_model().objects.create_user(email='v46-owner@example.com', password='Synthetic-Test-927!')
        cls.other = get_user_model().objects.create_user(email='v46-other@example.com', password='Synthetic-Test-927!')
        cls.moderator = get_user_model().objects.create_superuser(email='v46-admin@example.com', password='Synthetic-Test-927!')

    def setUp(self):
        media = self.enterContext(TemporaryDirectory(prefix='sdu-integration-media-'))
        self.enterContext(override_settings(MEDIA_ROOT=media))
        self.client = APIClient(enforce_csrf_checks=True)
        self.sign_in(self.owner)
        self.room = Room.objects.get(code='D201')

    def sign_in(self, user):
        self.client.force_login(user)
        self.token = self.client.get('/api/auth/me/').json()['csrf_token']

    def image(self, format='PNG'):
        data = BytesIO()
        info = PngImagePlugin.PngInfo(); info.add_text('private-note', 'must be stripped')
        Image.new('RGB', (80, 80), '#208070').save(data, format=format, pnginfo=info)
        return SimpleUploadedFile('source.png', data.getvalue(), content_type='image/png')

    def upload(self, **values):
        payload = dict(type='room', id=str(self.room.pk), image=self.image(), caption='Test campus photo')
        payload.update(values)
        return self.client.post('/api/campus/photos/', payload, format='multipart', HTTP_X_CSRFTOKEN=self.token)

    def test_photo_roundtrip_owner_visibility_and_admin_approval(self):
        result = self.upload(); self.assertEqual(result.status_code, 201)
        photo = CampusPhoto.objects.get(pk=result.data['id'])
        self.assertFalse(photo.approved)
        with Image.open(photo.image.path) as image:
            self.assertEqual(image.format, 'WEBP'); self.assertNotIn('private-note', image.info)
        listed = self.client.get('/api/campus/photos/', {'type': 'room', 'id': self.room.pk}).json()['photos']
        image_url = f'/api/campus/photos/{photo.pk}/image/'
        self.assertTrue(listed[0]['url'].endswith(image_url))
        own = self.client.get(image_url); self.assertEqual(own.status_code, 200)
        self.assertIn('no-store', own['Cache-Control']); b''.join(own.streaming_content)
        self.assertEqual(self.client.get(photo.image.url).status_code, 404)
        self.sign_in(self.other)
        self.assertEqual(self.client.get('/api/campus/photos/', {'type': 'room', 'id': self.room.pk}).json()['photos'], [])
        self.assertEqual(self.client.get(image_url).status_code, 404)
        self.sign_in(self.moderator)
        preview = self.client.get(image_url); self.assertEqual(preview.status_code, 200); b''.join(preview.streaming_content)
        request = RequestFactory().get('/admin/'); request.user = self.moderator
        admin.site._registry[CampusPhoto].approve_photos(request, CampusPhoto.objects.filter(pk=photo.pk))
        self.sign_in(self.other)
        public = self.client.get(image_url); self.assertEqual(public.status_code, 200); b''.join(public.streaming_content)
        self.assertEqual(len(self.client.get('/api/campus/photos/', {'type': 'room', 'id': self.room.pk}).json()['photos']), 1)

    def test_photo_auth_csrf_targets_and_input_validation(self):
        self.assertEqual(self.client.post('/api/campus/photos/', {}, format='multipart').status_code, 403)
        for data in [dict(type='unknown'), dict(id='9999999999'), dict(type='block', id='Z')]:
            self.assertIn(self.upload(**data).status_code, [400, 404])
        bad = SimpleUploadedFile('fake.jpg', b'not an image', content_type='image/jpeg')
        self.assertEqual(self.upload(image=bad).status_code, 400)
        self.assertEqual(self.upload(image=self.image('GIF')).status_code, 400)
        self.assertEqual(self.upload(caption='x' * 161).status_code, 400)
        self.assertEqual(self.client.post('/api/campus/photos/', {'type': ['room']}, format='json', HTTP_X_CSRFTOKEN=self.token).status_code, 400)
        self.client.logout()
        self.assertEqual(self.client.get('/api/campus/photos/', {'type': 'room', 'id': self.room.pk}).status_code, 401)

    def test_place_and_block_uploads_and_pending_limit(self):
        place = CampusPlace.objects.get(slug='library')
        self.assertEqual(self.upload(type='place', id=str(place.pk)).status_code, 201)
        self.assertEqual(self.upload(type='block', id='H').status_code, 201)
        image_name = CampusPhoto.objects.first().image.name
        CampusPhoto.objects.bulk_create([CampusPhoto(room=self.room, submitted_by=self.owner, image=image_name) for _ in range(13)])
        self.assertEqual(self.upload().status_code, 429)

    def test_description_moderation_preserves_room_until_approved(self):
        original = self.room.description
        url = '/api/campus/room-descriptions/'
        result = self.client.post(url, {'room': str(self.room.pk), 'description': 'A classroom for lectures and group activities.'}, format='json', HTTP_X_CSRFTOKEN=self.token)
        self.assertEqual(result.status_code, 201)
        self.room.refresh_from_db(); self.assertEqual(self.room.description, original)
        self.assertTrue(self.client.get(url, {'room': self.room.pk}).data['pending'])
        self.assertEqual(self.client.post(url, {'room': str(self.room.pk), 'description': 'Another classroom description for review.'}, format='json', HTTP_X_CSRFTOKEN=self.token).status_code, 409)
        request = RequestFactory().get('/admin/'); request.user = self.owner
        for model, action in [(CampusPhoto, 'approve_photos'), (RoomDescriptionSuggestion, 'approve_selected')]:
            self.assertNotIn(action, admin.site._registry[model].get_actions(request))
        suggestion = RoomDescriptionSuggestion.objects.get(pk=result.data['id'])
        request.user = self.moderator
        admin.site._registry[RoomDescriptionSuggestion].approve_selected(request, RoomDescriptionSuggestion.objects.filter(pk=suggestion.pk))
        self.room.refresh_from_db(); self.assertEqual(self.room.description, suggestion.description)
        selected = self.client.get('/api/campus/location/', {'type': 'room', 'code': self.room.code}).data
        self.assertEqual(selected['description'], suggestion.description)

    def test_description_rejection_auth_and_validation(self):
        url = '/api/campus/room-descriptions/'
        for value in ['short', 'x' * 1201, ['not text']]:
            self.assertEqual(self.client.post(url, {'room': str(self.room.pk), 'description': value}, format='json', HTTP_X_CSRFTOKEN=self.token).status_code, 400)
        self.assertEqual(self.client.post(url, {}, format='json').status_code, 403)
        suggestion = RoomDescriptionSuggestion.objects.create(room=self.room, submitted_by=self.owner, description='Unapproved description to reject.')
        request = RequestFactory().get('/admin/'); request.user = self.moderator
        admin.site._registry[RoomDescriptionSuggestion].reject_selected(request, RoomDescriptionSuggestion.objects.filter(pk=suggestion.pk))
        suggestion.refresh_from_db(); self.assertTrue(suggestion.reviewed); self.assertFalse(suggestion.approved)
        self.assertNotEqual(Room.objects.get(pk=self.room.pk).description, suggestion.description)
        self.client.logout(); self.assertEqual(self.client.get(url, {'room': self.room.pk}).status_code, 401)

    def test_atlas_seed_preserves_ids_descriptions_and_all_supported_codes(self):
        before = dict(Room.objects.values_list('code', 'pk'))
        self.room.description = 'A manually confirmed classroom description.'; self.room.save()
        call_command('seed_3d_rooms', stdout=StringIO())
        entries = json.loads((Path(__file__).parent / 'data' / '3d_room_atlas.json').read_text(encoding='utf-8'))
        for entry in entries:
            room = Room.objects.get(code=entry['id'])
            self.assertEqual(self.client.get('/api/campus/location/', {'type': 'room', 'code': room.code}).data['id'], room.pk)
        for code, pk in before.items(): self.assertEqual(Room.objects.get(code=code).pk, pk)
        self.room.refresh_from_db(); self.assertEqual(self.room.description, 'A manually confirmed classroom description.')
        snapshot = list(Room.objects.values_list('code', 'pk', 'description'))
        call_command('seed_3d_rooms', stdout=StringIO())
        self.assertEqual(list(Room.objects.values_list('code', 'pk', 'description')), snapshot)
        for code in ['D011', 'F001']:
            room = Room.objects.get(code=code); self.assertEqual(room.floor, 0)
            self.assertTrue(self.client.get('/api/campus/location/', {'type': 'room', 'code': code}).data['provisional'])
