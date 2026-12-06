"""Export only the campus directory and public FAQ, never accounts or OAuth data."""
import hashlib
import json
import os
from pathlib import Path
from django.apps import apps
from django.core import serializers
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

PUBLIC_MODELS = ('campus.Entrance', 'campus.Block', 'campus.Room', 'campus.DirectoryFaculty',
                 'campus.Person', 'campus.OfficeAssignment', 'campus.CampusPlace', 'campus.Service',
                 'knowledge.Snapshot', 'knowledge.Entry')


class Command(BaseCommand):
    help = 'Export a deployment fixture containing only public campus and FAQ records.'

    def add_arguments(self, parser):
        parser.add_argument('--output', required=True)

    def handle(self, *args, **options):
        output = Path(options['output']).resolve()
        if output.exists():
            raise CommandError('Output already exists. Choose a new snapshot name.')
        output.parent.mkdir(parents=True, exist_ok=True)
        counts = {}
        with transaction.atomic():
            objects = []
            for label in PUBLIC_MODELS:
                model = apps.get_model(label)
                rows = list(model.objects.order_by('pk'))
                counts[label] = len(rows)
                objects.extend(rows)
            encoded = serializers.serialize('json', objects).encode()
        fd = os.open(output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, 'wb') as stream:
            stream.write(encoded)
        manifest = {'models': counts, 'sha256': hashlib.sha256(encoded).hexdigest(),
                    'excluded': ['accounts', 'sessions', 'sdu_portal', 'photos', 'description suggestions']}
        output.with_suffix('.manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
        self.stdout.write(self.style.SUCCESS('Public catalog exported. No accounts, sessions or SDU tokens included.'))
        self.stdout.write(json.dumps(counts, sort_keys=True))
