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

    def test_detail_approval_publishes_description_and_cannot_be_replayed(self):
        suggestion=RoomDescriptionSuggestion.objects.create(room=self.room,submitted_by=self.owner,description='Reviewed fixture room description.')
        url=f'/admin/campus/roomdescriptionsuggestion/{suggestion.pk}/change/'
        form=self.moderator.get(url)
        self.assertContains(form,'Approve and publish description')
        self.assertContains(form,'Original room description.')
        self.assertNotContains(form,'type="checkbox" name="approved"')
        self.assertEqual(self.moderator.get(url+'?_approve=1').status_code,200)
        self.room.refresh_from_db();self.assertEqual(self.room.description,'Original room description.')
        self.assertEqual(self.moderator.post(url,{'_approve':'1'},HTTP_X_CSRFTOKEN=self.admin_csrf).status_code,302)
        self.room.refresh_from_db();self.assertEqual(self.room.description,suggestion.description)
        suggestion.refresh_from_db();self.assertTrue(suggestion.reviewed);self.assertTrue(suggestion.approved)
        self.room.description='Later approved content.';self.room.save(update_fields=['description'])
        self.moderator.post(url,{'_approve':'1'},HTTP_X_CSRFTOKEN=self.admin_csrf)
        self.room.refresh_from_db();self.assertEqual(self.room.description,'Later approved content.')

    def test_detail_rejection_and_forged_checkbox_do_not_publish(self):
        suggestion=RoomDescriptionSuggestion.objects.create(room=self.room,submitted_by=self.owner,description='Unapproved fixture room description.')
        url=f'/admin/campus/roomdescriptionsuggestion/{suggestion.pk}/change/'
        self.moderator.post(url,{'approved':'on','reviewed':'on','_save':'Save'},HTTP_X_CSRFTOKEN=self.admin_csrf)
        suggestion.refresh_from_db();self.assertFalse(suggestion.approved);self.assertFalse(suggestion.reviewed)
        self.assertEqual(self.moderator.post(url,{'_reject':'1'},HTTP_X_CSRFTOKEN=self.admin_csrf).status_code,302)
        suggestion.refresh_from_db();self.assertTrue(suggestion.reviewed);self.assertFalse(suggestion.approved)
        self.room.refresh_from_db();self.assertEqual(self.room.description,'Original room description.')

    def test_photo_detail_approval_and_unpublish_preserve_file(self):
        buffer=BytesIO();Image.new('RGB',(128,96),'#347e91').save(buffer,'PNG')
        upload=self.uploader.post('/api/campus/photos/',{'type':'room','id':self.room.pk,'image':SimpleUploadedFile('fixture.png',buffer.getvalue(),content_type='image/png')},HTTP_X_CSRFTOKEN=self.csrf)
        self.assertEqual(upload.status_code,201)
        photo=CampusPhoto.objects.get();url=f'/admin/campus/campusphoto/{photo.pk}/change/'
        self.assertContains(self.moderator.get(url),'Approve and publish photo')
        self.assertEqual(self.moderator.post(url,{'_approve':'1'},HTTP_X_CSRFTOKEN=self.admin_csrf).status_code,302)
        photo.refresh_from_db();self.assertTrue(photo.approved)
        self.assertEqual(self.viewer.get(f'/api/campus/photos/{photo.pk}/image/').status_code,200)
        self.assertEqual(self.moderator.post(url,{'_unpublish':'1'},HTTP_X_CSRFTOKEN=self.admin_csrf).status_code,302)
        photo.refresh_from_db();self.assertFalse(photo.approved)
        self.assertTrue(StoredPhotoFile.objects.filter(name=photo.image.name).exists())
        self.assertEqual(self.viewer.get(f'/api/campus/photos/{photo.pk}/image/').status_code,404)

    def test_pending_photo_can_be_seen_from_queue_and_before_approval_buttons(self):
        buffer = BytesIO()
        Image.new('RGB', (128, 96), '#347e91').save(buffer, 'PNG')
        upload = self.uploader.post('/api/campus/photos/', {
            'type': 'room', 'id': self.room.pk,
            'image': SimpleUploadedFile('fixture.png', buffer.getvalue(), content_type='image/png'),
        }, HTTP_X_CSRFTOKEN=self.csrf)
        self.assertEqual(upload.status_code, 201)
        photo = CampusPhoto.objects.get()
        image_url = f'/api/campus/photos/{photo.pk}/image/'
        detail_url = f'/admin/campus/campusphoto/{photo.pk}/change/'
        queue = self.moderator.get('/admin/campus/campusphoto/?approved__exact=0')
        self.assertContains(queue, f'src="{image_url}"')
        self.assertContains(queue, 'alt="Review submitted campus photo"')
        self.assertContains(queue, f'href="{detail_url}?')
        detail = self.moderator.get(detail_url)
        self.assertContains(detail, 'Open photo at full size')
        self.assertContains(detail, f'src="{image_url}"')
        self.assertLess(detail.content.index(b'data-photo-review'), detail.content.index(b'name="_approve"'))
        image = self.moderator.get(image_url)
        self.assertEqual(image.status_code, 200)
        decoded = Image.open(BytesIO(b''.join(image.streaming_content)))
        self.assertEqual(decoded.format, 'WEBP')
        self.assertEqual(self.viewer.get(image_url).status_code, 404)
        self.assertEqual(Client().get(image_url).status_code, 401)
        photo.refresh_from_db()
        self.assertFalse(photo.approved)

    def test_moderation_requires_change_permission_and_csrf(self):
        from django.contrib.auth.models import Permission
        view_admin=get_user_model().objects.create_user(email='view-admin@example.invalid',password='Fixture-7291!',is_staff=True)
        view_admin.user_permissions.add(Permission.objects.get(codename='view_roomdescriptionsuggestion'))
        viewer=Client();viewer.force_login(view_admin)
        suggestion=RoomDescriptionSuggestion.objects.create(room=self.room,submitted_by=self.owner,description='Permission fixture room description.')
        url=f'/admin/campus/roomdescriptionsuggestion/{suggestion.pk}/change/'
        self.assertNotContains(viewer.get(url),'name="_approve"')
        self.assertEqual(viewer.post(url,{'_approve':'1'}).status_code,403)
        self.assertEqual(self.moderator.post(url,{'_approve':'1'}).status_code,403)
        suggestion.refresh_from_db();self.assertFalse(suggestion.reviewed)

    def test_session_moderation_links_follow_actual_admin_permissions(self):
        from django.contrib.auth.models import Permission
        self.assertFalse(self.viewer.get('/api/auth/me/').json().get('can_moderate_photos',False))
        self.assertTrue(self.moderator.get('/api/auth/me/').json()['can_moderate_photos'])
        self.assertTrue(self.moderator.get('/api/auth/me/').json()['can_moderate_descriptions'])
        moderator=get_user_model().objects.create_user(email='photo-moderator@example.invalid',password='Fixture-7291!',is_staff=True)
        moderator.user_permissions.add(Permission.objects.get(codename='change_campusphoto'))
        client=Client();client.force_login(moderator)
        state=client.get('/api/auth/me/').json()
        self.assertTrue(state['can_moderate_photos']);self.assertFalse(state.get('can_moderate_descriptions',False))
