from collections import Counter

from django.conf import settings
from django.contrib.postgres.search import SearchVector
from django.db import transaction
from django.utils import timezone

from .models import Entry, Snapshot
from .parser import SOURCES, ImportFailure, digest, parse_page
from .provider import Provider


def import_pages(pages, *, parse_only=False, provider=None):
    if set(pages) != set(SOURCES):
        raise ImportFailure("All three source pages are required.")
    records = []
    metadata = {}
    fetched_at = timezone.now().isoformat()
    for language, html in pages.items():
        parsed = parse_page(html, language)
        records.extend(parsed)
        metadata[language] = {"url": SOURCES[language], "fetched_at": fetched_at,
                              "hash": digest(html), "counts": dict(Counter(r.kind for r in parsed))}
    active = Snapshot.objects.filter(status=Snapshot.Status.ACTIVE).first()
    model = settings.OPENAI_EMBEDDING_MODEL
    # Idempotent repeat: no API calls, no new snapshot, but record the last fetch.
    if not parse_only and active and active.embedding_model == model and all(
        active.sources.get(lang, {}).get("hash") == data["hash"] for lang, data in metadata.items()
    ):
        Snapshot.objects.filter(pk=active.pk).update(sources=metadata)
        return active, {"reused": len(records), "embedded": 0}
    vectors = {}
    reused = 0
    if not parse_only:
        owned_provider = provider is None
        provider = provider or Provider()
        if active and active.embedding_model == model:
            vectors = {entry.content_hash: entry.embedding for entry in active.entries.all()
                       if entry.embedding is not None}
        missing = {}
        for entry in records:
            if entry.content_hash in vectors:
                reused += 1
            else:
                missing[entry.content_hash] = f"{entry.category}\n{entry.title}\n{entry.body}"
        hashes = list(missing)
        try:
            for start in range(0, len(hashes), 16):
                batch = hashes[start:start + 16]
                embedded = provider.embed([missing[key] for key in batch])
                for key, vector in zip(batch, embedded, strict=True):
                    vectors[key] = vector
        finally:
            if owned_provider:
                provider.close()
    # No partial source or embedding batch can replace the active knowledge base.
    # The unique partial constraint serializes competing first activations too.
    with transaction.atomic():
        snapshot = Snapshot.objects.create(sources=metadata, embedding_model="" if parse_only else model)
        Entry.objects.bulk_create([Entry(snapshot=snapshot, **entry.values(),
            embedding=None if parse_only else vectors[entry.content_hash]) for entry in records], batch_size=50)
        snapshot.entries.update(search_vector=SearchVector("search_text", config="simple"))
        if not parse_only:
            Snapshot.objects.select_for_update().filter(status=Snapshot.Status.ACTIVE).exists()
            Snapshot.objects.filter(status=Snapshot.Status.ACTIVE).update(status=Snapshot.Status.RETIRED)
            snapshot.status = Snapshot.Status.ACTIVE
            snapshot.activated_at = timezone.now()
            snapshot.save(update_fields=["status", "activated_at"])
    return snapshot, {"reused": reused, "embedded": 0 if parse_only else len(missing)}
