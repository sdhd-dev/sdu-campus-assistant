from io import BytesIO
from PIL import Image
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, TestCase, override_settings
from .models import Block, Room, CampusPhoto, RoomDescriptionSuggestion, StoredPhotoFile

@override_settings(STORAGES={'default':{'BACKEND':'campus.storage.DatabasePhotoStorage'},'staticfiles':{'BACKEND':'django.contrib.staticfiles.storage.StaticFilesStorage'}})
class PersistentModerationTests(TestCase):
    def setUp(self):
        self.block=Block.objects.create(code='F',name='Fixture F',horizontal_order=1)
        self.room=Room.objects.create(code='F107',block=self.block,floor=1,description='Original room description.')
        users=get_user_model();self.owner=users.objects.create_user(email='uploader@example.invalid',password='Fixture-7291!')
        self.reader=users.objects.create_user(email='reader@example.invalid',password='Fixture-7291!')
        self.admin=users.objects.create_superuser(email='admin@example.invalid',password='Fixture-7291!')
        self.uploader=Client(enforce_csrf_checks=True);self.uploader.force_login(self.owner);self.csrf=self.uploader.get('/api/auth/me/').json()['csrf_token']
        self.viewer=Client();self.viewer.force_login(self.reader)
        self.moderator=Client(enforce_csrf_checks=True);self.moderator.force_login(self.admin);self.admin_csrf=self.moderator.get('/api/auth/me/').json()['csrf_token']
    def test_private_photo_survives_as_database_bytes_and_publishes_only_after_admin_approval(self):
        buffer=BytesIO();Image.new('RGB',(128,96),'#347e91').save(buffer,'PNG')
        response=self.uploader.post('/api/campus/photos/',{'type':'room','id':self.room.pk,'caption':'Fixture photograph','approved':'true','image':SimpleUploadedFile('fixture.png',buffer.getvalue(),content_type='image/png')},HTTP_X_CSRFTOKEN=self.csrf)
        self.assertEqual(response.status_code,201)
        photo=CampusPhoto.objects.get();self.assertFalse(photo.approved)
        self.assertTrue(StoredPhotoFile.objects.filter(name=photo.image.name).exists())
        self.assertEqual(self.viewer.get(f'/api/campus/photos/?type=room&id={self.room.pk}').json()['photos'],[])
        url=f'/api/campus/photos/{photo.pk}/image/'
        self.assertEqual(self.viewer.get(url).status_code,404)
        self.assertEqual(self.uploader.get(url).status_code,200)
        self.assertEqual(self.moderator.get(url).status_code,200)
        approved=self.moderator.post('/admin/campus/campusphoto/',{'action':'approve_photos','_selected_action':[photo.pk],'index':'0'},HTTP_X_CSRFTOKEN=self.admin_csrf)
        self.assertEqual(approved.status_code,302)
        self.assertTrue(self.viewer.get(f'/api/campus/photos/?type=room&id={self.room.pk}').json()['photos'][0]['approved'])
        image=self.viewer.get(url);self.assertEqual(image.status_code,200)
        decoded=Image.open(BytesIO(b''.join(image.streaming_content)));self.assertEqual(decoded.format,'WEBP')
        with self.assertRaises(NotImplementedError): photo.image.path
    def test_description_remains_trusted_until_admin_action_then_location_api_changes(self):
        text='Fixture office used for lectures and consultation hours.'
        response=self.uploader.post('/api/campus/room-descriptions/',{'room':str(self.room.pk),'description':text},HTTP_X_CSRFTOKEN=self.csrf,content_type='application/json')
        self.assertEqual(response.status_code,201)
        suggestion=RoomDescriptionSuggestion.objects.get();self.room.refresh_from_db();self.assertEqual(self.room.description,'Original room description.')
        published=self.moderator.post('/admin/campus/roomdescriptionsuggestion/',{'action':'approve_selected','_selected_action':[suggestion.pk],'index':'0'},HTTP_X_CSRFTOKEN=self.admin_csrf)
        self.assertEqual(published.status_code,302)
        self.room.refresh_from_db();self.assertEqual(self.room.description,text)
        result=self.viewer.get(f'/api/campus/location/?type=room&id={self.room.pk}')
        self.assertEqual(result.status_code,200);self.assertEqual(result.json()['description'],text)
    def test_non_admin_cannot_open_the_moderation_interface(self):
        response=self.viewer.get('/admin/campus/campusphoto/')
        self.assertEqual(response.status_code,302);self.assertIn('/admin/login/',response.url)
