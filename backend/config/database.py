"""Parse a managed PostgreSQL URL without allowing arbitrary libpq parameters."""
from urllib.parse import parse_qs, unquote, urlsplit

from django.core.exceptions import ImproperlyConfigured


def database_from_url(value):
    try:
        url = urlsplit(value)
        if url.scheme not in {'postgres', 'postgresql'} or not url.hostname or not url.path.strip('/') or url.fragment:
            raise ValueError()
        query = parse_qs(url.query, strict_parsing=True)
        if set(query) - {'sslmode', 'channel_binding'} or any(len(values) != 1 for values in query.values()):
            raise ValueError()
        options = {'connect_timeout': 10}
        for name, values in query.items():
            options[name] = values[0]
        if options.get('sslmode', 'verify-full') not in {'require', 'verify-ca', 'verify-full'}:
            raise ValueError()
        if options.get('channel_binding', 'prefer') not in {'prefer', 'require'}:
            raise ValueError()
        return {'ENGINE': 'django.db.backends.postgresql', 'NAME': unquote(url.path[1:]),
                'USER': unquote(url.username or ''), 'PASSWORD': unquote(url.password or ''),
                'HOST': url.hostname, 'PORT': str(url.port or 5432), 'OPTIONS': options,
                'CONN_MAX_AGE': 0, 'DISABLE_SERVER_SIDE_CURSORS': True}
    except (ValueError, TypeError):
        raise ImproperlyConfigured('DATABASE_URL must be a PostgreSQL URL with TLS enabled.') from None
