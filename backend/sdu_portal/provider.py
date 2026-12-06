"""Only the documented, consenting student's read endpoints. Never relay arbitrary URLs."""
from urllib.parse import urlsplit
import requests
from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

SCOPES = ('profile:read', 'schedule:read', 'transcript:read')
DATA_SCOPES = {'profile': 'profile:read', 'schedule': 'schedule:read', 'transcript': 'transcript:read'}

class ProviderError(Exception):
    def __init__(self, code='upstream_unavailable', status=502, retry_after=None):
        self.code, self.status = code, status
        self.retry_after = retry_after
        super().__init__(code)

def configured():
    return bool(settings.SDU_ENABLED and settings.SDU_CLIENT_ID and settings.SDU_CALLBACK_URL and settings.SDU_TOKEN_ENCRYPTION_KEY)

def cipher():
    try:
        return Fernet(settings.SDU_TOKEN_ENCRYPTION_KEY.encode())
    except (ValueError, TypeError):
        raise ImproperlyConfigured('Set a valid SDU_TOKEN_ENCRYPTION_KEY.') from None

def encrypt(value):
    return cipher().encrypt(value.encode()).decode()

def decrypt(value):
    try:
        return cipher().decrypt(value.encode()).decode()
    except InvalidToken:
        raise ProviderError('connection_unavailable', 503) from None

def origin():
    value = settings.SDU_PROVIDER_ORIGIN.rstrip('/')
    url = urlsplit(value)
    if url.scheme != 'https' or not url.netloc or url.username or url.password or url.path or url.query or url.fragment:
        raise ImproperlyConfigured('SDU_PROVIDER_ORIGIN must be an HTTPS origin.')
    return value

def request_json(method, path, *, token=None, form=None, body=None, live=False):
    headers = {'Accept': 'application/json'}
    if token:
        headers['Authorization'] = f'Bearer {token}'
    try:
        response = requests.request(method, origin() + path, headers=headers, data=form, json=body,
                                    timeout=(8, 95 if live else 15), allow_redirects=False)
        if response.status_code == 401:
            raise ProviderError('reconnect_required', 401)
        if response.status_code == 403:
            raise ProviderError('permission_required', 403)
        if response.status_code == 429:
            raw = response.headers.get('Retry-After', '')
            wait = min(3600, max(1, int(raw))) if raw.isascii() and raw.isdigit() and len(raw) < 8 else 60
            raise ProviderError('rate_limited', 429, wait)
        if response.status_code == 409:
            raise ProviderError('sdu_reconnect_required', 409)
        if not 200 <= response.status_code < 300:
            raise ProviderError('upstream_timeout' if response.status_code == 504 else 'upstream_unavailable', 504 if response.status_code == 504 else 502)
        if path == '/oauth/revoke':
            return {}  # Successful revocation may have an empty body.
        data = response.json()
        if not isinstance(data, dict):
            raise ProviderError()
        return data
    except requests.Timeout:
        raise ProviderError('upstream_timeout', 504) from None
    except (requests.RequestException, ValueError):
        raise ProviderError() from None

def discovery():
    data = request_json('GET', '/.well-known/oauth-authorization-server')
    expected = {'authorization_endpoint': '/oauth/authorize', 'token_endpoint': '/oauth/token',
                'revocation_endpoint': '/oauth/revoke', 'registration_endpoint': '/oauth/clients'}
    if data.get('issuer') != origin() or any(data.get(key) != origin() + path for key, path in expected.items()):
        raise ProviderError('provider_configuration', 503)
    return data

def revoke(token):
    request_json('POST', '/oauth/revoke', form={'token': token})
