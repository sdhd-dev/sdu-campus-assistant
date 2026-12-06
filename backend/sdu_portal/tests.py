import base64
import hashlib
from datetime import timedelta
from unittest.mock import patch
from urllib.parse import urlsplit, parse_qs
from cryptography.fernet import Fernet
from django.contrib.auth import get_user_model
from django.test import Client, TestCase, SimpleTestCase, override_settings
from django.utils import timezone
from campus.models import Room, Block
from . import provider
from .models import SDUConnection, OAuthAttempt, PendingRevocation

SETTINGS = dict(SDU_ENABLED=True, SDU_CLIENT_ID='fixture-client', SDU_CALLBACK_URL='http://127.0.0.1:5173/api/sdu/callback/',
                SDU_FRONTEND_ORIGIN='http://127.0.0.1:5173', SDU_PROVIDER_ORIGIN='https://api-sdu.javazhan.tech',
                SDU_TOKEN_ENCRYPTION_KEY=Fernet.generate_key().decode(), UNIVERSITY_STUDENT_DOMAINS=frozenset({'sdu.edu.kz'}))
PROFILE = {'source':'live_sdu','fetched_at':'2026-12-06T00:00:00Z','student_id':'student-fixture','fullname':'Student Fixture','email':'fixture@sdu.edu.kz'}

@override_settings(**SETTINGS)
class ProviderTransportTests(SimpleTestCase):
    def test_revocation_accepts_success_without_json_body(self):
        with patch('sdu_portal.provider.requests.request') as call:
            call.return_value.status_code=200
            call.return_value.json.side_effect=ValueError('empty body')
            provider.revoke('fixture-only-token')
            call.return_value.json.assert_not_called()
            self.assertFalse(call.call_args.kwargs['allow_redirects'])
    def test_provider_rate_limit_returns_bounded_wait(self):
        with patch('sdu_portal.provider.requests.request') as call:
            call.return_value.status_code=429;call.return_value.headers={'Retry-After':'120'}
            with self.assertRaises(provider.ProviderError) as error:
                provider.request_json('GET','/api/integrations/v1/schedule',token='fixture',live=True)
            self.assertEqual(error.exception.retry_after,120)

@override_settings(**SETTINGS)
class SDUTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user(email='local@example.invalid',password='A-strong-test-pass-763!')
        self.client = Client(enforce_csrf_checks=True); self.client.force_login(self.user)
        self.csrf = self.client.get('/api/auth/me/').json()['csrf_token']
        self.calls=[]
        self.mock=patch('sdu_portal.provider.request_json',side_effect=self.upstream).start();self.addCleanup(patch.stopall)
    def upstream(self, method, path, **kwargs):
        self.calls.append((method,path,kwargs))
        if path.endswith('oauth-authorization-server'):
            return {'issuer':provider.origin(), **{key:provider.origin()+value for key,value in {'authorization_endpoint':'/oauth/authorize','token_endpoint':'/oauth/token','revocation_endpoint':'/oauth/revoke','registration_endpoint':'/oauth/clients'}.items()}}
        if path=='/oauth/token':
            return {'access_token':'fixture-secret-access','token_type':'Bearer','expires_in':3600,'scope':' '.join(provider.SCOPES)}
        if path.endswith('/profile'): return dict(PROFILE, secret='must-not-be-forwarded')
        if path.endswith('/schedule'): return {'source':'live_sdu','fetched_at':PROFILE['fetched_at'],'schedule':[{'course_name':'Fixture Course','room':'F-107','day_of_week':'Monday','start_time':'12:00','is_online':False,'token':'must-not-be-forwarded'}]}
        if path.endswith('/transcript'): return {'source':'live_sdu','fetched_at':PROFILE['fetched_at'],'courses':[{'course_name':'Fixture Course','grade':None,'credits':None,'secret':'must-not-be-forwarded'}]}
        return {}
    def start(self):
        response=self.client.post('/api/sdu/connect/',{},HTTP_X_CSRFTOKEN=self.csrf)
        self.assertEqual(response.status_code,200)
        return parse_qs(urlsplit(response.json()['authorization_url']).query)
    def complete(self):
        params=self.start();return self.client.get('/api/sdu/callback/',{'state':params['state'][0],'code':'fixture-code'})
    def test_success_pkce_encrypted_server_token_and_student_role(self):
        params=self.start();attempt=OAuthAttempt.objects.get()
        verifier=provider.decrypt(attempt.encrypted_verifier)
        challenge=base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode()
        self.assertEqual(params['code_challenge'],[challenge]);self.assertGreaterEqual(len(verifier),43)
        self.assertEqual(set(params['scope'][0].split()),set(provider.SCOPES))
        response=self.client.get('/api/sdu/callback/',{'state':params['state'][0],'code':'fixture-code'})
        self.assertIn('sdu=connected',response.url)
        connection=SDUConnection.objects.get(user=self.user)
        self.assertNotIn('fixture-secret-access',connection.encrypted_token)
        self.assertEqual(provider.decrypt(connection.encrypted_token),'fixture-secret-access')
        self.user.refresh_from_db();self.assertEqual(self.user.profile_type,'STUDENT');self.assertEqual(self.user.affiliation_source,'SDU_PLATFORM')
        self.assertFalse(self.user.is_staff);self.assertFalse(self.user.is_superuser)
        status=self.client.get('/api/sdu/status/');self.assertTrue(status.json()['connected']);self.assertNotIn('fixture-secret-access',str(status.content))
        code_request=next(call for call in self.calls if call[1]=='/oauth/token')
        self.assertEqual(code_request[2]['form']['code_verifier'],verifier)
    def test_denial_consumes_state_without_token_exchange(self):
        params=self.start();response=self.client.get('/api/sdu/callback/',{'state':params['state'][0],'error':'access_denied'})
        self.assertIn('sdu=denied',response.url);self.assertFalse(SDUConnection.objects.exists())
        self.assertFalse(any(call[1]=='/oauth/token' for call in self.calls));self.assertIsNotNone(OAuthAttempt.objects.get().consumed_at)
    def test_missing_or_wrong_state_does_not_process_errors_or_codes(self):
        self.start()
        for state in ['', 'wrong-state']:
            response=self.client.get('/api/sdu/callback/',{'state':state,'code':'fixture-code','error':'access_denied'})
            self.assertIn('sdu=invalid_state',response.url)
        self.assertFalse(any(call[1]=='/oauth/token' for call in self.calls))
    def test_expired_attempt_and_replay_fail_closed(self):
        params=self.start();OAuthAttempt.objects.update(expires_at=timezone.now()-timedelta(seconds=1))
        self.assertIn('sdu=expired_attempt',self.client.get('/api/sdu/callback/',{'state':params['state'][0],'code':'a'}).url)
        self.assertIn('sdu=invalid_state',self.client.get('/api/sdu/callback/',{'state':params['state'][0],'code':'a'}).url)
        self.assertFalse(any(call[1]=='/oauth/token' for call in self.calls))
        response=self.complete();self.assertIn('sdu=connected',response.url)
        self.assertEqual(sum(call[1]=='/oauth/token' for call in self.calls),1)
    def test_wrong_pkce_rejected_by_provider_without_saving_connection(self):
        params=self.start();OAuthAttempt.objects.update(encrypted_verifier=provider.encrypt('wrong-verifier'))
        real=self.upstream
        def reject(method,path,**kwargs):
            if path=='/oauth/token': raise provider.ProviderError()
            return real(method,path,**kwargs)
        self.mock.side_effect=reject
        self.assertIn('sdu=upstream_unavailable',self.client.get('/api/sdu/callback/',{'state':params['state'][0],'code':'a'}).url)
        self.assertFalse(SDUConnection.objects.exists())
    def test_attempt_bound_to_local_user_and_session(self):
        params=self.start();other=get_user_model().objects.create_user(email='other@example.invalid',password='fixture')
        self.client.force_login(other)
        self.assertIn('sdu=invalid_state',self.client.get('/api/sdu/callback/',{'state':params['state'][0],'code':'a'}).url)
        self.assertFalse(SDUConnection.objects.exists())
    def test_duplicate_callback_is_consumed_only_once(self):
        params=self.start();query={'state':params['state'][0],'code':'fixture-code'}
        self.assertIn('sdu=connected',self.client.get('/api/sdu/callback/',query).url)
        self.assertIn('sdu=invalid_state',self.client.get('/api/sdu/callback/',query).url)
        self.assertEqual(sum(call[1]=='/oauth/token' for call in self.calls),1)
    def test_live_reads_filter_fields_and_never_infer_missing_grades(self):
        self.complete()
        for path in ['profile','transcript']:
            response=self.client.get('/api/sdu/'+path+'/');self.assertEqual(response.status_code,200)
            self.assertNotIn('must-not-be-forwarded',str(response.content));self.assertIn('no-store',response['Cache-Control'])
        row=self.client.get('/api/sdu/transcript/').json()['courses'][0]
        self.assertIsNone(row['grade']);self.assertIsNone(row['credits'])
        self.assertEqual(self.client.get('/api/sdu/schedule/?student_id=someone').status_code,400)
    def test_schedule_links_only_existing_unambiguous_inventory_rooms(self):
        block,_=Block.objects.get_or_create(code='F',defaults={'name':'F','horizontal_order':1})
        room=Room.objects.create(code='F107',block=block,floor=1)
        self.complete();response=self.client.get('/api/sdu/schedule/')
        self.assertEqual(response.json()['schedule'][0]['navigation_target'],{'type':'room','id':room.pk})
        room.delete();self.assertIsNone(self.client.get('/api/sdu/schedule/').json()['schedule'][0]['navigation_target'])
    def test_missing_scope_is_not_expanded(self):
        self.complete();SDUConnection.objects.update(scopes=['profile:read'])
        before=len(self.calls);response=self.client.get('/api/sdu/transcript/')
        self.assertEqual(response.status_code,403);self.assertEqual(len(self.calls),before)
    def test_expiry_disconnects_without_logging_out_local_account(self):
        self.complete();SDUConnection.objects.update(expires_at=timezone.now()-timedelta(seconds=1))
        self.assertEqual(self.client.get('/api/sdu/schedule/').status_code,401)
        self.assertEqual(self.client.get('/api/auth/me/').status_code,200)
        self.user.refresh_from_db();self.assertEqual(self.user.profile_type,'VISITOR')
    def test_upstream_failures_do_not_pretend_to_be_expiry(self):
        self.complete()
        for code,status in [('upstream_unavailable',502),('upstream_timeout',504),('sdu_reconnect_required',409),('permission_required',403)]:
            self.mock.side_effect=provider.ProviderError(code,status)
            response=self.client.get('/api/sdu/schedule/');self.assertEqual(response.status_code,status);self.assertTrue(SDUConnection.objects.exists())
        self.mock.side_effect=provider.ProviderError('reconnect_required',401)
        self.assertEqual(self.client.get('/api/sdu/schedule/').status_code,401);self.assertFalse(SDUConnection.objects.exists())
    def test_disconnect_revokes_actual_token_and_clears_affiliation(self):
        self.complete();response=self.client.post('/api/sdu/disconnect/',{},HTTP_X_CSRFTOKEN=self.csrf)
        self.assertEqual(response.status_code,200);self.assertFalse(SDUConnection.objects.exists())
        self.assertEqual(self.calls[-1][2]['form'],{'token':'fixture-secret-access'})
        self.user.refresh_from_db();self.assertEqual(self.user.profile_type,'VISITOR')
    def test_disconnect_removes_access_even_when_remote_revocation_is_unavailable(self):
        self.complete();self.mock.side_effect=provider.ProviderError()
        response=self.client.post('/api/sdu/disconnect/',{},HTTP_X_CSRFTOKEN=self.csrf)
        self.assertTrue(response.json()['revocation_pending']);self.assertFalse(SDUConnection.objects.exists())
        self.assertEqual(PendingRevocation.objects.count(),1)
    def test_existing_email_affiliation_survives_sdu_disconnect(self):
        self.user.verified_affiliation=self.user.profile_type='STUDENT';self.user.university_email='proven@sdu.edu.kz';self.user.affiliation_source='EMAIL';self.user.affiliation_verified_at=timezone.now();self.user.save()
        self.complete();self.client.post('/api/sdu/disconnect/',{},HTTP_X_CSRFTOKEN=self.csrf)
        self.user.refresh_from_db();self.assertEqual(self.user.affiliation_source,'EMAIL');self.assertEqual(self.user.profile_type,'STUDENT')
    def test_two_users_have_isolated_tokens(self):
        self.complete();other=get_user_model().objects.create_user(email='other@example.invalid',password='fixture')
        SDUConnection.objects.create(user=other,encrypted_token=provider.encrypt('other-secret'),scopes=list(provider.SCOPES),expires_at=timezone.now()+timedelta(hours=1),student_id='other')
        self.client.get('/api/sdu/profile/');self.assertEqual(self.calls[-1][2]['token'],'fixture-secret-access')
        self.client.force_login(other);self.client.get('/api/sdu/profile/');self.assertEqual(self.calls[-1][2]['token'],'other-secret')
    @override_settings(SDU_ENABLED=False)
    def test_disabled_integration_does_not_break_local_sign_in(self):
        self.assertFalse(self.client.get('/api/sdu/status/').json()['available']);self.assertEqual(self.client.post('/api/sdu/connect/',{},HTTP_X_CSRFTOKEN=self.csrf).status_code,503)
        self.assertEqual(self.client.get('/api/auth/me/').status_code,200)
    def test_connect_disconnect_require_csrf_and_authentication(self):
        self.assertEqual(self.client.post('/api/sdu/connect/').status_code,403)
        self.assertEqual(self.client.post('/api/sdu/disconnect/').status_code,403)
        self.client.logout();self.assertEqual(self.client.get('/api/sdu/status/').status_code,401)
