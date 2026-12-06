import re

from django.conf import settings
from django.contrib.postgres.search import SearchQuery, SearchRank
from pgvector.django import CosineDistance

from .models import Snapshot
from .parser import normalize
from .provider import ProviderUnavailable

STOP = set("a an the i is are can do does how what when where to of for my me and in on with "
           "как где когда какой какая что это мне меня мой на в и или для по с у "
           "қалай қайда қашан қандай мен маған және үшін бұл не қай".split())


def lexical_query(query):
    words = list(dict.fromkeys(word for word in re.findall(r"[^\W_]+", normalize(query))
                               if word not in STOP and len(word) >= 2))[:30]
    return SearchQuery(" | ".join(words), search_type="raw", config="simple") if words else None


def retrieve(query, *, provider=None, snapshot=None, lexical_only=False, limit=5):
    snapshot = snapshot or Snapshot.objects.filter(status=Snapshot.Status.ACTIVE).first()
    if snapshot is None:
        raise ProviderUnavailable("No active knowledge base.")
    entries = snapshot.entries.select_related("snapshot").defer("embedding", "search_vector", "search_text")
    lists = []
    if not lexical_only:
        if snapshot.embedding_model != settings.OPENAI_EMBEDDING_MODEL:
            raise ProviderUnavailable("The knowledge base requires reindexing.")
        vector = provider.embed([query])[0]
        lists.append((list(entries.filter(embedding__isnull=False)
                          .order_by(CosineDistance("embedding", vector), "pk")[:30]), 2))
    text_query = lexical_query(query)
    if text_query is not None:
        lists.append((list(entries.filter(search_vector=text_query)
                          .annotate(text_rank=SearchRank("search_vector", text_query))
                          .order_by("-text_rank", "pk")[:30]), 1))
    scores, matches = {}, {}
    # Short OR queries often match incidental words in long FAQ answers.
    # Favor semantic relevance while retaining exact-term lexical evidence.
    for ranked, weight in lists:
        for rank, entry in enumerate(ranked, start=1):
            matches[entry.pk] = entry
            scores[entry.pk] = scores.get(entry.pk, 0) + weight / (20 + rank)
    ids = sorted(matches, key=lambda pk: (-scores[pk], pk))[:limit]
    return [matches[pk] for pk in ids]
