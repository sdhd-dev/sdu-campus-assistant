import base64
import hashlib
import hmac
import secrets
from datetime import timedelta
from urllib.parse import urlencode
from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import IntegrityError, transaction
from django.http import HttpResponseRedirect
from django.middleware.csrf import get_token
from django.utils import timezone
from django.utils.crypto import salted_hmac
from django.views.decorators.cache import never_cache
from django.views.decorators.debug import sensitive_variables
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from accounts.views import CSRFAuthentication, UNAUTHENTICATED
from . import provider
from .models import SDUConnection, OAuthAttempt, PendingRevocation

User = get_user_model()
ATTEMPT_KEY = 'sdu_oauth_attempt'
MESSAGES = {
    'reconnect_required': 'Your SDU connection has expired or was revoked. Connect SDU again.',
    'sdu_reconnect_required': 'SDU Platform needs you to sign in or complete verification again.',
    'permission_required': 'This data permission was not granted. Reconnect SDU to review access.',
    'upstream_timeout': 'SDU is taking too long to respond. Please try again.',
    'rate_limited': 'Too many requests. Please wait before trying again.',
    'upstream_unavailable': 'SDU data is temporarily unavailable. Please try again.',
    'connection_unavailable': 'The SDU connection is unavailable. Reconnect or contact the administrator.',
}

def api_error(code, status, retry_after=None):
    data = {'code': code, 'detail': MESSAGES.get(code, 'SDU connection is unavailable.')}
    if retry_after:
        data['retry_after'] = retry_after
    return Response(data, status=status, headers={'Retry-After': str(retry_after)} if retry_after else {})

def finish(code):
    response = HttpResponseRedirect(settings.SDU_FRONTEND_ORIGIN.rstrip('/') + '/#profile?' + urlencode({'section': 'sdu', 'sdu': code}))
    response['Cache-Control'] = 'no-store'
    response['Referrer-Policy'] = 'no-referrer'
    return response

def session_digest(request):
    return salted_hmac('sdu-oauth-session', request.session.session_key or '').hexdigest()

def remove_affiliation(user):
    if user.affiliation_source == 'SDU_PLATFORM':
        user.profile_type = 'VISITOR'
        user.verified_affiliation = user.university_email = user.affiliation_verified_at = user.affiliation_source = None
        user.save(update_fields=['profile_type','verified_affiliation','university_email','affiliation_verified_at','affiliation_source'])

def student_affiliation(user, profile):
    # This provenance is explicitly SDU Platform, not an official OIDC issuer.
    email = profile.get('email') or ''
    try:
        validate_email(email)
    except ValidationError:
        return
    student_domains = settings.SDU_STUDENT_DOMAINS or settings.UNIVERSITY_STUDENT_DOMAINS
    if email.rsplit('@', 1)[-1].lower() not in student_domains or user.verified_affiliation:
        return
    try:
        with transaction.atomic():
            user.verified_affiliation = user.profile_type = 'STUDENT'
            user.university_email = email.lower()
            user.affiliation_verified_at = timezone.now()
            user.affiliation_source = 'SDU_PLATFORM'
            user.save(update_fields=['verified_affiliation','profile_type','university_email','affiliation_verified_at','affiliation_source'])
    except IntegrityError:
        user.refresh_from_db()

def disconnect_record(connection):
    with transaction.atomic():
        user = User.objects.select_for_update().get(pk=connection.user_id)
        current = SDUConnection.objects.select_for_update().filter(pk=connection.pk, encrypted_token=connection.encrypted_token).first()
        if current:
            current.delete()
            remove_affiliation(user)

def revoke_or_queue(encrypted, expiry):
    try:
        provider.revoke(provider.decrypt(encrypted))
        return False
    except provider.ProviderError:
        if expiry > timezone.now():
            PendingRevocation.objects.create(encrypted_token=encrypted, expires_at=expiry)
        return True

@never_cache
@api_view(['GET'])
@authentication_classes([CSRFAuthentication])
@permission_classes([AllowAny])
def status(request):
    if not request.user.is_authenticated:
        return Response(UNAUTHENTICATED, status=401)
    connection = SDUConnection.objects.filter(user=request.user).first()
    if connection and connection.expires_at <= timezone.now():
        disconnect_record(connection)
        connection = None
    return Response({'available': provider.configured(), 'connected': bool(connection),
                     'identity': {'fullname': connection.fullname, 'student_id': connection.student_id} if connection else None,
                     'scopes': connection.scopes if connection else [], 'expires_at': connection.expires_at if connection else None,
                     'csrf_token': get_token(request)})

@never_cache
@api_view(['POST'])
@authentication_classes([CSRFAuthentication])
@permission_classes([AllowAny])
@sensitive_variables()
def connect(request):
    if not request.user.is_authenticated:
        return Response(UNAUTHENTICATED, status=401)
    if not provider.configured():
        return api_error('connection_unavailable', 503)
    try:
        metadata = provider.discovery()
        state, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(48)
        digest = hashlib.sha256(state.encode()).hexdigest()
        challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b'=').decode()
        if not request.session.session_key:
            request.session.save()
        OAuthAttempt.objects.filter(user=request.user).update(cancelled_at=timezone.now())
        OAuthAttempt.objects.create(state_hash=digest, user=request.user, session_hash=session_digest(request), encrypted_verifier=provider.encrypt(verifier), expires_at=timezone.now()+timedelta(minutes=10))
        request.session[ATTEMPT_KEY] = digest
        params = {'response_type':'code', 'client_id':settings.SDU_CLIENT_ID, 'redirect_uri':settings.SDU_CALLBACK_URL,
                  'scope':' '.join(provider.SCOPES), 'state':state, 'code_challenge':challenge, 'code_challenge_method':'S256'}
        return Response({'authorization_url':metadata['authorization_endpoint']+'?'+urlencode(params)})
    except provider.ProviderError as error:
        return api_error(error.code, error.status, error.retry_after)

@never_cache
@api_view(['GET'])
@authentication_classes([CSRFAuthentication])
@permission_classes([AllowAny])
@sensitive_variables()
def callback(request):
    state = request.query_params.get('state', '')
    expected = request.session.get(ATTEMPT_KEY, '')
    digest = hashlib.sha256(state.encode()).hexdigest()
    if not request.user.is_authenticated or not state or not expected or not hmac.compare_digest(expected, digest):
        return finish('invalid_state')
    with transaction.atomic():
        attempt = OAuthAttempt.objects.select_for_update().filter(state_hash=digest, user=request.user).first()
        if not attempt or attempt.consumed_at or attempt.cancelled_at or not hmac.compare_digest(attempt.session_hash, session_digest(request)):
            return finish('invalid_state')
        attempt.consumed_at = timezone.now()
        attempt.save(update_fields=['consumed_at'])
    request.session.pop(ATTEMPT_KEY, None)
    if attempt.expires_at <= timezone.now():
        return finish('expired_attempt')
    if request.query_params.get('error'):
        return finish('denied')
    code = request.query_params.get('code', '')
    if not code or len(code) > 4096 or not provider.configured():
        return finish('connection_failed')
    encrypted = None
    expiry = timezone.now()
    try:
        result = provider.request_json('POST', '/oauth/token', form={'grant_type':'authorization_code','code':code,'client_id':settings.SDU_CLIENT_ID,
                                       'redirect_uri':settings.SDU_CALLBACK_URL,'code_verifier':provider.decrypt(attempt.encrypted_verifier)})
        token, seconds, scope = result.get('access_token'), result.get('expires_in'), result.get('scope')
        if not isinstance(token, str) or not token or not isinstance(result.get('token_type'),str) or result['token_type'].lower() != 'bearer' or type(seconds) is not int or not 0 < seconds <= 366*86400 or not isinstance(scope, str):
            raise provider.ProviderError()
        encrypted, expiry = provider.encrypt(token), timezone.now()+timedelta(seconds=seconds)
        scopes = sorted(set(scope.split()) & set(provider.SCOPES))
        if 'profile:read' not in scopes:
            raise provider.ProviderError('permission_required',403)
        profile = provider.request_json('GET','/api/integrations/v1/profile',token=token,live=True)
        student_id = profile.get('student_id')
        if not isinstance(student_id,(str,int)) or isinstance(student_id,bool) or not str(student_id).strip() or len(str(student_id)) > 80 or profile.get('source') != 'live_sdu' or not profile.get('fetched_at'):
            raise provider.ProviderError()
        if any(profile.get(key) is not None and not isinstance(profile.get(key),str) for key in ('fullname','email')):
            raise provider.ProviderError()
        with transaction.atomic():
            user = User.objects.select_for_update().get(pk=request.user.pk)
            if OAuthAttempt.objects.select_for_update().get(pk=digest).cancelled_at:
                raise provider.ProviderError('reconnect_required',409)
            old = SDUConnection.objects.filter(user=user).first()
            SDUConnection.objects.update_or_create(user=user, defaults={'encrypted_token':encrypted,'expires_at':expiry,'scopes':scopes,'student_id':str(student_id),
                'fullname':str(profile.get('fullname') or '')[:255], 'email':str(profile.get('email') or '')[:254]})
            student_affiliation(user, profile)
        if old:
            revoke_or_queue(old.encrypted_token,old.expires_at)
        return finish('connected')
    except provider.ProviderError as error:
        if encrypted:
            revoke_or_queue(encrypted, expiry)
        return finish(error.code if error.code in MESSAGES else 'connection_failed')

@never_cache
@api_view(['POST'])
@authentication_classes([CSRFAuthentication])
@permission_classes([AllowAny])
def disconnect(request):
    if not request.user.is_authenticated:
        return Response(UNAUTHENTICATED, status=401)
    pending = False
    with transaction.atomic():
        user = User.objects.select_for_update().get(pk=request.user.pk)
        connection = SDUConnection.objects.select_for_update().filter(user=user).first()
        if connection:
            connection.delete()
            remove_affiliation(user)
        OAuthAttempt.objects.filter(user=user).update(cancelled_at=timezone.now())
    if connection:
        pending = revoke_or_queue(connection.encrypted_token, connection.expires_at)
    request.session.pop(ATTEMPT_KEY, None)
    return Response({'connected':False,'revocation_pending':pending})

PROFILE_FIELDS = {'source','fetched_at','student_id','fullname','email'}
SCHEDULE_FIELDS = {'course_code','course_name','section','lesson_type','day_of_week','start_time','end_time','room','building','teacher','is_online','year','term'}
TRANSCRIPT_FIELDS = {'semester','course_code','course_name','credits','ects','passed','course_type','elective_group','theory_hours','practice_hours','requisites','status','updated_at','grade','grade_percent','letter_grade','grade_point','traditional_grade'}

def room_targets(items):
    from campus.models import Room
    from campus.numbering import normalize_room_code
    def key(value):
        return normalize_room_code(value.replace('-','').replace(' ','')) if isinstance(value,str) else ''
    index = {}
    for room in Room.objects.all().only('id','code','aliases'):
        for alias in [room.code, *room.aliases]:
            if key(alias): index.setdefault(key(alias), set()).add(room.pk)
    for item in items:
        matches = index.get(key(item.get('room')),set()) if item.get('is_online') is not True else set()
        item['navigation_target'] = {'type':'room','id':next(iter(matches))} if len(matches)==1 else None

@never_cache
@api_view(['GET'])
@authentication_classes([CSRFAuthentication])
@permission_classes([AllowAny])
@sensitive_variables()
def data(request, kind):
    if not request.user.is_authenticated:
        return Response(UNAUTHENTICATED,status=401)
    if kind not in provider.DATA_SCOPES:
        return api_error('not_found',404)
    if not provider.configured():
        return api_error('connection_unavailable',503)
    connection = SDUConnection.objects.filter(user=request.user).first()
    if not connection or connection.expires_at <= timezone.now():
        if connection: disconnect_record(connection)
        return api_error('reconnect_required',401)
    if provider.DATA_SCOPES[kind] not in connection.scopes:
        return api_error('permission_required',403)
    if request.query_params:
        return api_error('invalid_parameters',400)
    try:
        result = provider.request_json('GET', '/api/integrations/v1/'+kind, token=provider.decrypt(connection.encrypted_token),live=True)
        if not result.get('fetched_at') or result.get('source') != 'live_sdu':
            raise provider.ProviderError()
        if kind == 'profile':
            result = {key:value for key,value in result.items() if key in PROFILE_FIELDS}
        else:
            field = 'schedule' if kind == 'schedule' else 'courses'
            if not isinstance(result.get(field),list) or len(result[field]) > 5000 or not all(isinstance(item,dict) for item in result[field]):
                raise provider.ProviderError()
            allowed = SCHEDULE_FIELDS if kind == 'schedule' else TRANSCRIPT_FIELDS
            items = [{key:value for key,value in item.items() if key in allowed} for item in result[field]]
            if kind == 'schedule': room_targets(items)
            result = {'source':result['source'],'fetched_at':result['fetched_at'],field:items}
        return Response(result, headers={'Cache-Control':'private, no-store'})
    except provider.ProviderError as error:
        if error.status == 401:
            disconnect_record(connection)
        return api_error(error.code,error.status,error.retry_after)
