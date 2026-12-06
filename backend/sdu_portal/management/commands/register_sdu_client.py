import json
from pathlib import Path
from urllib.parse import urlsplit
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone
from sdu_portal import provider

class Command(BaseCommand):
    help = 'Register one SDU Platform client per environment; an existing output is reused.'
    def add_arguments(self, parser):
        parser.add_argument('--callback',required=True)
        parser.add_argument('--output',required=True)
    def handle(self, *args, **options):
        callback, output = options['callback'], Path(options['output'])
        parts = urlsplit(callback)
        if parts.fragment or parts.username or parts.password or not parts.hostname or not (parts.scheme=='https' or parts.scheme=='http' and parts.hostname in {'localhost','127.0.0.1','::1'}):
            raise CommandError('Use an exact HTTPS callback, or loopback HTTP for development.')
        if output.exists():
            data=json.loads(output.read_text())
            if data.get('redirect_uris') != [callback] or data.get('scope') != ' '.join(provider.SCOPES):
                raise CommandError('Existing registration differs. Choose a distinct environment output; do not overwrite it.')
            self.stdout.write('Existing client_id: '+data['client_id']);return
        try:
            provider.discovery()
            data=provider.request_json('POST','/oauth/clients',body={'client_name':'SDU Campus Assistant','redirect_uris':[callback], 'scope':' '.join(provider.SCOPES),'token_endpoint_auth_method':'none'})
        except provider.ProviderError as error:
            raise CommandError('Registration failed: '+error.code) from None
        if not isinstance(data.get('client_id'),str) or not data['client_id']:
            raise CommandError('Provider returned no client_id.')
        output.parent.mkdir(parents=True,exist_ok=True)
        output.write_text(json.dumps({'client_id':data['client_id'],'redirect_uris':[callback],'scope':' '.join(provider.SCOPES),'registered_at':timezone.now().isoformat()},indent=2)+'\n')
        self.stdout.write('Registered client_id: '+data['client_id'])
