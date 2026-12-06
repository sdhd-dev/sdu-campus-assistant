import os
from urllib.parse import urlsplit
import certifi

from django.core.exceptions import ImproperlyConfigured

from .base import *  # noqa: F403

# Production never reads .env or imports development settings.
DEBUG = False
WSGI_APPLICATION = 'backend.config.wsgi.application'
ASGI_APPLICATION = None
ALLOWED_HOSTS = [host.strip() for host in required_env("DJANGO_ALLOWED_HOSTS").split(",") if host.strip()]
if not ALLOWED_HOSTS or "*" in ALLOWED_HOSTS:
    raise ImproperlyConfigured("Production requires explicit DJANGO_ALLOWED_HOSTS.")
if len(SECRET_KEY) < 50 or len(set(SECRET_KEY)) < 5 or SECRET_KEY.startswith("django-insecure-"):
    raise ImproperlyConfigured("Production requires a strong DJANGO_SECRET_KEY.")

DATABASES["default"]["OPTIONS"]["sslmode"] = "verify-full"
if os.environ.get("POSTGRES_SSLROOTCERT"):
    DATABASES["default"]["OPTIONS"]["sslrootcert"] = os.environ["POSTGRES_SSLROOTCERT"]
else:
    DATABASES['default']['OPTIONS']['sslrootcert'] = certifi.where()
public_origin = os.environ.get('PUBLIC_ORIGIN', '').rstrip('/')
parsed_origin = urlsplit(public_origin)
if parsed_origin.scheme != 'https' or not parsed_origin.hostname or parsed_origin.path or parsed_origin.query or parsed_origin.fragment or parsed_origin.username:
    raise ImproperlyConfigured('Set PUBLIC_ORIGIN to the exact HTTPS site origin.')
if parsed_origin.netloc not in ALLOWED_HOSTS:
    raise ImproperlyConfigured('PUBLIC_ORIGIN must be listed in DJANGO_ALLOWED_HOSTS.')
CSRF_TRUSTED_ORIGINS = [public_origin]
if SDU_ENABLED:
    from cryptography.fernet import Fernet
    if not SDU_CLIENT_ID or SDU_CALLBACK_URL != public_origin + '/api/sdu/callback/' or SDU_FRONTEND_ORIGIN != public_origin:
        raise ImproperlyConfigured('SDU requires a production client and callback on PUBLIC_ORIGIN.')
    try:
        Fernet(SDU_TOKEN_ENCRYPTION_KEY.encode())
    except (ValueError, TypeError):
        raise ImproperlyConfigured('Set a valid, persistent SDU_TOKEN_ENCRYPTION_KEY.') from None
# Only enable behind a proxy that replaces this header (Vercel does).
if os.environ.get('VERCEL') == '1':
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
    # Vercel's own deployment health checks use its generated hostname.
    deployment_host = os.environ.get('VERCEL_URL', '')
    if deployment_host and '/' not in deployment_host and deployment_host.endswith('.vercel.app'):
        ALLOWED_HOSTS.append(deployment_host)
if UNIVERSITY_STUDENT_DOMAINS or UNIVERSITY_STAFF_DOMAINS:
    if EMAIL_BACKEND == "accounts.mail_backend.BrevoEmailBackend":
        required_env("BREVO_API_KEY")
        sender = required_env("DEFAULT_FROM_EMAIL")
        if "@localhost" in sender.lower():
            raise ImproperlyConfigured("Brevo production delivery requires a verified sender address.")
    elif EMAIL_BACKEND == "django.core.mail.backends.smtp.EmailBackend":
        for name in ("EMAIL_HOST", "EMAIL_HOST_USER", "EMAIL_HOST_PASSWORD", "DEFAULT_FROM_EMAIL"):
            required_env(name)
    else:
        raise ImproperlyConfigured("University verification requires a configured Brevo or SMTP email backend.")
SECURE_SSL_REDIRECT = True
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SECURE_HSTS_SECONDS = 31536000
SECURE_HSTS_INCLUDE_SUBDOMAINS = False
SECURE_HSTS_PRELOAD = False
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = "DENY"
SECURE_REFERRER_POLICY = 'same-origin'
