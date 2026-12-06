from datetime import timedelta
from django.core.management.base import BaseCommand
from django.utils import timezone
from sdu_portal import provider
from sdu_portal.models import PendingRevocation, OAuthAttempt

class Command(BaseCommand):
    help='Retry disconnected tokens only for revocation; remove expired OAuth attempts.'
    def handle(self,*args,**options):
        completed=0
        for item in PendingRevocation.objects.order_by('created_at')[:100]:
            if item.expires_at>timezone.now():
                try: provider.revoke(provider.decrypt(item.encrypted_token))
                except provider.ProviderError: continue
            item.delete();completed+=1
        OAuthAttempt.objects.filter(expires_at__lt=timezone.now()-timedelta(days=1)).delete()
        self.stdout.write(f'Revocations completed: {completed}')
