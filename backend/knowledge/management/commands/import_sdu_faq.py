from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from django.db import DatabaseError

from knowledge.importer import import_pages
from knowledge.parser import ImportFailure, download_pages
from knowledge.provider import ProviderUnavailable


class Command(BaseCommand):
    help = "Import official KZ/RU/EN FAQ and contacts; atomically activate after embedding."

    def add_arguments(self, parser):
        parser.add_argument("--parse-only", action="store_true", help="Save an inactive draft without OpenAI calls.")
        parser.add_argument("--html-dir", type=Path, help="Read kk.html, ru.html, en.html from a local verified snapshot.")

    def handle(self, *args, **options):
        try:
            directory = options["html_dir"]
            pages = ({lang: (directory / f"{lang}.html").read_text(encoding="utf-8") for lang in ("kk", "ru", "en")}
                     if directory else download_pages())
            snapshot, stats = import_pages(pages, parse_only=options["parse_only"])
        except (ImportFailure, ProviderUnavailable, OSError, DatabaseError) as error:
            # Do not print SDK diagnostics, credentials, database DSNs or response bodies.
            detail = str(error) if isinstance(error, ImportFailure) else type(error).__name__
            raise CommandError(f"Import stopped; active knowledge retained. {detail}") from None
        self.stdout.write(self.style.SUCCESS(f"Snapshot {snapshot.pk}: {snapshot.status}; {snapshot.entries.count()} entries; {stats}"))
        for language, source in snapshot.sources.items():
            self.stdout.write(f"{language}: {source['counts']}")
        if options["parse_only"]:
            self.stdout.write("Draft only. Add OPENAI_API_KEY and run the normal import to enable semantic chat.")
