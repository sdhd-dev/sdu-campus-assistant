"""Opt-in synchronization of provisional room identifiers from our 3D atlas."""
import json
from pathlib import Path
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from campus.models import Room, Block
from campus.numbering import parse_room_code

PLACEHOLDER = 'Предварительная запись по нумерации; проверить при сборе данных кампуса.'

class Command(BaseCommand):
    help = 'Create rooms listed in provisional 3D geometry; preserve all manually verified descriptions.'

    @transaction.atomic
    def handle(self,*args,**options):
        path=Path(__file__).resolve().parents[2] / 'data' / '3d_room_atlas.json'
        items=json.loads(path.read_text(encoding='utf-8'))
        blocks={b.code:b for b in Block.objects.all()}
        if not all(c in blocks for c in 'DEFGHI'):
            raise CommandError('Run python backend/manage.py seed_campus first.')
        created=0; updated=0
        for entry in items:
            code,letter,floor=parse_room_code(entry['id'])
            legacy_note=f'Кабинет {code}, блок {letter}, этаж {floor}. Размечен по предварительной 3D-модели SDU; назначение и точное расположение требуют проверки.'
            note=f'Room {code}, Block {letter}, floor {floor}. Listed in the provisional SDU 3D reconstruction; use and exact location require verification.'
            room,new=Room.objects.get_or_create(code=code,defaults={
                'block':blocks[letter],'floor':floor,'kind':Room.Kind.UNKNOWN,
                'name':f'Room {code}','description':note,
                'source':'3D atlas: provisional geometry; not a surveyed inventory',
            })
            created+=int(new)
            if not new and (not room.description or room.description in (PLACEHOLDER, legacy_note)):
                room.description=note
                room.save(update_fields=['description'])
                updated+=1
        self.stdout.write(self.style.SUCCESS(f'3D atlas: created {created}, updated {updated} placeholders; no confirmed records overwritten.'))
