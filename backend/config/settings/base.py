import os
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parents[2]


def required_env(name):
    value = os.environ.get(name, "").strip()
    if not value or value.startswith("replace-with-"):
        raise ImproperlyConfigured(f"Set a non-placeholder {name} environment variable.")
    return value


SECRET_KEY = required_env("DJANGO_SECRET_KEY")
DEBUG = False
ALLOWED_HOSTS = []

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "accounts",
    "core",
    "campus",
    "knowledge",
    "sdu_portal",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "campus.access.CampusAccessMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]
TEMPLATES = [{"BACKEND": "django.template.backends.django.DjangoTemplates", "APP_DIRS": True, "DIRS": [BASE_DIR / 'templates'],
              "OPTIONS": {"context_processors": ["django.template.context_processors.request", "django.contrib.auth.context_processors.auth", "django.contrib.messages.context_processors.messages"]}}]
ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

if os.environ.get('DATABASE_URL'):
    from config.database import database_from_url
    DATABASES = {'default': database_from_url(os.environ['DATABASE_URL'])}
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": required_env("POSTGRES_DB"),
            "USER": required_env("POSTGRES_USER"),
            "PASSWORD": required_env("POSTGRES_PASSWORD"),
            "HOST": required_env("POSTGRES_HOST"),
            "PORT": required_env("POSTGRES_PORT"),
            "OPTIONS": {"connect_timeout": 5},
        }
    }
AUTH_USER_MODEL = "accounts.User"
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]
REST_FRAMEWORK = {
    "EXCEPTION_HANDLER": "core.exceptions.api_exception_handler",
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework.authentication.SessionAuthentication"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
}
LANGUAGE_CODE = "en-us"
TIME_ZONE = "Asia/Almaty"
USE_I18N = True
USE_TZ = True
STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
STATICFILES_DIRS = [BASE_DIR.parent / 'frontend' / 'dist'] if (BASE_DIR.parent / 'frontend' / 'dist').is_dir() else []
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Server-only RAG settings. Never use a VITE_ prefix for credentials.
OPENAI_API_KEY = os.environ.get("OPENAI_API_KEY", "").strip()
OPENAI_EMBEDDING_MODEL = os.environ.get("OPENAI_EMBEDDING_MODEL", "text-embedding-3-small").strip()
OPENAI_CHAT_MODEL = os.environ.get("OPENAI_CHAT_MODEL", "gpt-6-luna").strip()

# Optional. Without a client ID, "Continue with Google" is hidden and its API refuses requests.
GOOGLE_OAUTH_CLIENT_ID = os.environ.get("GOOGLE_OAUTH_CLIENT_ID", "").strip()


def domain_list(name):
    return frozenset(
        domain.strip().lstrip("@").lower()
        for domain in os.environ.get(name, "").split(",") if domain.strip()
    )


# Optional. Without any domain, university email verification is hidden and its API refuses requests.
# On a shared domain, numeric mailboxes identify students and named mailboxes staff.
UNIVERSITY_STUDENT_DOMAINS = domain_list("UNIVERSITY_STUDENT_DOMAINS")
UNIVERSITY_STAFF_DOMAINS = domain_list("UNIVERSITY_STAFF_DOMAINS")

BREVO_API_KEY = os.environ.get("BREVO_API_KEY", "").strip()
EMAIL_BACKEND = os.environ.get("EMAIL_BACKEND", "").strip() or (
    "accounts.mail_backend.BrevoEmailBackend" if BREVO_API_KEY else "django.core.mail.backends.smtp.EmailBackend"
)
EMAIL_HOST = os.environ.get("EMAIL_HOST", "").strip()
EMAIL_PORT = int(os.environ.get("EMAIL_PORT", "").strip() or 587)
EMAIL_HOST_USER = os.environ.get("EMAIL_HOST_USER", "").strip()
EMAIL_HOST_PASSWORD = os.environ.get("EMAIL_HOST_PASSWORD", "").strip()
EMAIL_USE_SSL = os.environ.get("EMAIL_USE_SSL", "").strip().lower() in {"1", "true", "yes"}
EMAIL_USE_TLS = (os.environ.get("EMAIL_USE_TLS", "").strip().lower()
                 or ("false" if EMAIL_USE_SSL else "true")) in {"1", "true", "yes"}
if EMAIL_USE_SSL and EMAIL_USE_TLS:
    raise ImproperlyConfigured("Choose either EMAIL_USE_SSL or EMAIL_USE_TLS, not both.")
EMAIL_TIMEOUT = 10
DEFAULT_FROM_EMAIL = os.environ.get("DEFAULT_FROM_EMAIL", "").strip() or "webmaster@localhost"

# Security events go to the console. Codes, secrets, and full addresses are never logged.
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {"plain": {"format": "{asctime} {levelname} {name} {message}", "style": "{"}},
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "plain"}},
    "loggers": {"accounts": {"handlers": ["console"], "level": "INFO", "propagate": False}},
}

# Production must serve private storage through an appropriate media server.
MEDIA_URL = "/media/"
MEDIA_ROOT = Path(os.environ.get("CAMPUS_MEDIA_ROOT", str(BASE_DIR / "media")))

# Optional SDU Platform connection. Never place these values in VITE_ variables.
SDU_ENABLED = os.environ.get('SDU_ENABLED','').lower() in {'1','true','yes'}
SDU_PROVIDER_ORIGIN = os.environ.get('SDU_PROVIDER_ORIGIN','https://api-sdu.javazhan.tech').strip()
SDU_CLIENT_ID = os.environ.get('SDU_CLIENT_ID','').strip()
SDU_CALLBACK_URL = os.environ.get('SDU_CALLBACK_URL','').strip()
SDU_FRONTEND_ORIGIN = os.environ.get('SDU_FRONTEND_ORIGIN','http://127.0.0.1:5173').strip()
SDU_TOKEN_ENCRYPTION_KEY = os.environ.get('SDU_TOKEN_ENCRYPTION_KEY','').strip()
SDU_STUDENT_DOMAINS = domain_list('SDU_STUDENT_DOMAINS')

# A serverless deployment may persist private, moderated photos in PostgreSQL.
if os.environ.get('CAMPUS_MEDIA_STORAGE','filesystem') == 'database':
    STORAGES = {
        'default': {'BACKEND':'campus.storage.DatabasePhotoStorage'},
        'staticfiles': {'BACKEND':'django.contrib.staticfiles.storage.StaticFilesStorage'},
    }
