"""Opt-in, project-owned Windows startup. Never reset/delete databases or print secrets."""
import argparse
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import tempfile
from urllib.error import HTTPError, URLError
from urllib.request import urlopen

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
LOCAL = ROOT / '.local'
CLUSTER = LOCAL / 'windows-postgres'
MARKER = LOCAL / 'windows-postgres-owner.json'
ENV = ROOT / '.env'


def run(args, **kwargs):
    subprocess.run([str(a) for a in args], cwd=ROOT, check=True, **kwargs)


def port_open(port):
    try:
        with socket.create_connection(('127.0.0.1', int(port)), timeout=1): return True
    except OSError: return False


def private_env():
    if ENV.exists():
        raise RuntimeError('An .env file already exists. It was not changed. Use its existing database or review configuration manually.')
    if CLUSTER.exists() or MARKER.exists() or port_open(55432):
        raise RuntimeError('The local cluster path or port 55432 is already in use. Nothing was overwritten or reset.')
    values = {'DJANGO_SECRET_KEY': secrets.token_urlsafe(64),
              'DJANGO_ALLOWED_HOSTS': 'localhost,127.0.0.1',
              'POSTGRES_DB': 'sdu_campus_assistant', 'POSTGRES_USER': 'sdu_campus_app',
              'POSTGRES_PASSWORD': secrets.token_urlsafe(40), 'POSTGRES_HOST': '127.0.0.1',
              'POSTGRES_PORT': '55432', 'POSTGRES_SSLMODE': 'disable',
              'LOCAL_POSTGRES_ADMIN_PASSWORD': secrets.token_urlsafe(40),
              'SDU_DEV_API_TARGET': 'http://127.0.0.1:8000'}
    with ENV.open('x', encoding='utf-8') as stream:
        stream.write('# Private development configuration. Never commit this file.\n')
        stream.writelines(f'{key}={value}\n' for key, value in values.items())
    if os.name == 'nt':
        # Restrict only the file DACL; do not request audit/SACL privileges.
        import csv
        identity = subprocess.check_output(['whoami.exe', '/user', '/fo', 'csv', '/nh'], text=True)
        sid = next(csv.reader(identity.strip().splitlines()))[1]
        run(['icacls.exe', ENV, '/grant:r', f'*{sid}:(F)', '*S-1-5-18:(F)', '/inheritance:r'], stdout=subprocess.DEVNULL)
    os.environ.update(values)


def pg_tools(directory):
    pg = Path(directory)
    for name in ('initdb.exe', 'pg_ctl.exe'):
        if not (pg / name).is_file(): raise RuntimeError(f'PostgreSQL tools not found: {pg}. Supply -PostgresBin with your actual installation.')
    return pg


def start_owned_cluster(pg):
    if not MARKER.is_file(): return
    marker = json.loads(MARKER.read_text(encoding='utf-8'))
    if marker.get('root') != str(ROOT) or marker.get('cluster') != str(CLUSTER):
        raise RuntimeError('Cluster ownership metadata does not match this checkout. No database was changed.')
    check = subprocess.run([str(pg / 'pg_ctl.exe'), '-D', str(CLUSTER), 'status'], capture_output=True)
    if check.returncode == 0: return
    if port_open(55432): raise RuntimeError('Port 55432 is occupied by another process. No cluster was changed.')
    run([pg / 'pg_ctl.exe', '-D', CLUSTER, '-l', LOCAL / 'windows-postgres.log', '-o', '-h 127.0.0.1 -p 55432', '-w', 'start'])


def initialize(pg):
    LOCAL.mkdir(exist_ok=True)
    private_env()
    # Only a freshly generated file inside our ignored directory is removed.
    with tempfile.NamedTemporaryFile('w', encoding='utf-8', dir=LOCAL, prefix='initdb-', delete=False) as password_file:
        password_file.write(os.environ['LOCAL_POSTGRES_ADMIN_PASSWORD'])
        password_path = Path(password_file.name)
    try:
        run([pg / 'initdb.exe', '-D', CLUSTER, '-U', 'campus_local_admin', '--auth=scram-sha-256', '--encoding=UTF8', '--no-locale', '--pwfile', password_path])
    finally:
        if password_path.parent.resolve() == LOCAL.resolve(): password_path.unlink(missing_ok=True)
    MARKER.write_text(json.dumps({'root': str(ROOT), 'cluster': str(CLUSTER)}), encoding='utf-8')
    start_owned_cluster(pg)
    import psycopg
    from psycopg import sql
    with psycopg.connect(host='127.0.0.1', port=55432, dbname='postgres', user='campus_local_admin', password=os.environ['LOCAL_POSTGRES_ADMIN_PASSWORD'], autocommit=True) as conn:
        conn.execute(sql.SQL('CREATE ROLE {} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD {}').format(sql.Identifier(os.environ['POSTGRES_USER']), sql.Literal(os.environ['POSTGRES_PASSWORD'])))
        for name in (os.environ['POSTGRES_DB'], 'test_' + os.environ['POSTGRES_DB']):
            conn.execute(sql.SQL('CREATE DATABASE {} OWNER {}').format(sql.Identifier(name), sql.Identifier(os.environ['POSTGRES_USER'])))
    print('Created a new isolated loopback cluster and private .env. Existing databases were not accessed.')


def database_probe():
    for key in ('DJANGO_SECRET_KEY', 'POSTGRES_DB', 'POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_HOST', 'POSTGRES_PORT'):
        if not os.environ.get(key) or os.environ[key].startswith('replace-with-'):
            raise RuntimeError(f'Set a non-placeholder {key} in your private .env or environment. No secret value was printed.')
    import psycopg
    try:
        with psycopg.connect(host=os.environ['POSTGRES_HOST'], port=os.environ['POSTGRES_PORT'], dbname=os.environ['POSTGRES_DB'], user=os.environ['POSTGRES_USER'], password=os.environ['POSTGRES_PASSWORD'], sslmode=os.environ.get('POSTGRES_SSLMODE', 'disable'), connect_timeout=4) as conn:
            conn.execute('SELECT 1')
    except psycopg.Error:
        raise RuntimeError('Database connection failed. Check PostgreSQL is running and that POSTGRES_HOST/PORT/DB/USER/PASSWORD match. No database was reset.') from None


def http_probe(url):
    try:
        try: response = urlopen(url, timeout=5)
        except HTTPError as error: response = error
        with response:
            code = response.status
            try: data = json.loads(response.read())
            except (ValueError, UnicodeError): data = None
    except (URLError, TimeoutError):
        print(f'{url}: unavailable (no HTTP response)'); return
    if not isinstance(data, dict): meaning = 'unexpected non-JSON API response'
    elif code == 401: meaning = 'unauthenticated; normal signed-out response'
    elif code == 200: meaning = 'available'
    else: meaning = 'service error'
    print(f'{url}: HTTP {code} ({meaning})')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=['setup', 'backend', 'status', 'stopdatabase'])
    parser.add_argument('--postgres-bin', required=True)
    parser.add_argument('--initialize-database', action='store_true')
    parser.add_argument('--seed-campus', action='store_true')
    args = parser.parse_args()
    load_dotenv(ENV, override=False)
    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings.development')
    if os.environ['DJANGO_SETTINGS_MODULE'] != 'config.settings.development':
        raise RuntimeError('Local startup requires development settings. Remove the production settings override in this terminal first.')
    if args.action == 'status':
        for url in ('http://127.0.0.1:8000/api/health/', 'http://127.0.0.1:8000/api/auth/me/', 'http://127.0.0.1:5173/api/auth/me/'): http_probe(url)
        return
    pg = pg_tools(args.postgres_bin)
    if args.action == 'stopdatabase':
        if not MARKER.is_file() or json.loads(MARKER.read_text(encoding='utf-8')).get('root') != str(ROOT):
            raise RuntimeError('No cluster owned by this checkout was found. Nothing was stopped.')
        run([pg / 'pg_ctl.exe', '-D', CLUSTER, '-m', 'fast', '-w', 'stop']); return
    if args.initialize_database:
        if args.action != 'setup': raise RuntimeError('Database initialization is available only through Setup.')
        initialize(pg)
    else:
        start_owned_cluster(pg)
    database_probe()
    run([sys.executable, 'backend/manage.py', 'check'])
    if args.action == 'setup':
        run([sys.executable, 'backend/manage.py', 'migrate', '--noinput'])
        if args.seed_campus:
            for name in ('seed_campus', 'seed_campus_places', 'seed_campus_services', 'seed_3d_rooms', 'import_teachers'):
                run([sys.executable, 'backend/manage.py', name])
        print('Setup complete. Start Backend and Frontend in separate PowerShell terminals.')
    else:
        run([sys.executable, 'backend/manage.py', 'migrate', '--check'])
        if port_open(8000): raise RuntimeError('Port 8000 is already occupied. Use Status to check the existing server.')
        run([sys.executable, 'backend/manage.py', 'runserver', '127.0.0.1:8000', '--noreload'])


if __name__ == '__main__':
    try: main()
    except (RuntimeError, subprocess.CalledProcessError) as error:
        print(str(error), file=sys.stderr); raise SystemExit(1)
