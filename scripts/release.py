"""Explicit production release commands; secrets are read from a private env file."""
import argparse
import os
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--env-file', type=Path, required=True)
    parser.add_argument('action', choices=['check', 'migrate', 'import-catalog', 'create-admin', 'retry-revocations'])
    parser.add_argument('--catalog', type=Path)
    options = parser.parse_args()
    from dotenv import dotenv_values
    values = dotenv_values(options.env_file)
    if values.get('DJANGO_SETTINGS_MODULE') != 'config.settings.production' or not values.get('DATABASE_URL'):
        parser.error('Use an explicit production env file with DATABASE_URL.')
    if os.name != 'nt' and options.env_file.stat().st_mode & 0o077:
        parser.error('Make the production env file private: chmod 600 <file>.')
    # Do not mix local development secrets with a production deployment.
    for name in list(os.environ):
        if name.startswith(('POSTGRES_', 'SDU_', 'DJANGO_', 'EMAIL_', 'BREVO_', 'UNIVERSITY_', 'GOOGLE_', 'OPENAI_', 'CAMPUS_')) or name in {'DATABASE_URL', 'PUBLIC_ORIGIN'}:
            del os.environ[name]
    os.environ.update({key:value for key,value in values.items() if value is not None})
    sys.path.insert(0, str(ROOT / 'backend'))
    import django
    django.setup()
    from django.core.management import call_command
    if options.action == 'check':
        call_command('check', deploy=True)
        call_command('migrate', check=True)
        from django.db import connection
        with connection.cursor() as cursor:
            cursor.execute('SELECT 1')
        print('Production database and migrations checked.')
    elif options.action == 'migrate':
        call_command('migrate', interactive=False)
    elif options.action == 'create-admin':
        call_command('createsuperuser')  # Password entered privately by the owner.
    elif options.action == 'retry-revocations':
        call_command('retry_sdu_revocations')
    else:
        if not options.catalog:
            parser.error('import-catalog requires --catalog.')
        import json
        from django.apps import apps
        from campus.management.commands.export_public_catalog import PUBLIC_MODELS
        allowed={label.lower() for label in PUBLIC_MODELS}
        records=json.loads(options.catalog.read_text())
        if not isinstance(records,list) or any(row.get('model') not in allowed for row in records):
            parser.error('Only an export_public_catalog fixture can be imported.')
        if any(apps.get_model(label).objects.exists() for label in PUBLIC_MODELS):
            parser.error('Catalog import requires an empty destination catalog. Existing records were not modified.')
        call_command('loaddata',str(options.catalog.resolve()))


if __name__ == '__main__':
    main()
