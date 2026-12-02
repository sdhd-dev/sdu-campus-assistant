from django.contrib.postgres.indexes import GinIndex
from django.contrib.postgres.search import SearchVectorField
from django.db import models
from pgvector.django import VectorField


class Snapshot(models.Model):
    class Status(models.TextChoices):
        DRAFT = "draft", "Draft (not searchable)"
        ACTIVE = "active", "Active"
        RETIRED = "retired", "Retired"

    status = models.CharField(max_length=8, choices=Status.choices, default=Status.DRAFT)
    created_at = models.DateTimeField(auto_now_add=True)
    activated_at = models.DateTimeField(null=True, blank=True)
    embedding_model = models.CharField(max_length=120, blank=True)
    sources = models.JSONField(default=dict)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["status"], condition=models.Q(status="active"),
                                                name="knowledge_one_active_snapshot")]


class Entry(models.Model):
    snapshot = models.ForeignKey(Snapshot, on_delete=models.CASCADE, related_name="entries")
    key = models.CharField(max_length=64)
    kind = models.CharField(max_length=12, choices=[("faq", "FAQ"), ("contact", "Contact"), ("hours", "Hours")])
    language = models.CharField(max_length=2, choices=[("kk", "KZ"), ("ru", "RU"), ("en", "EN")])
    category = models.CharField(max_length=250)
    title = models.TextField()
    body = models.TextField()
    source_url = models.URLField(max_length=600)
    source_id = models.CharField(max_length=160, blank=True)
    links = models.JSONField(default=list)
    content_hash = models.CharField(max_length=64, db_index=True)
    embedding = VectorField(dimensions=1536, null=True, blank=True)
    search_text = models.TextField()
    search_vector = SearchVectorField(null=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["snapshot", "key"], name="knowledge_unique_entry")]
        indexes = [GinIndex(fields=["search_vector"], name="knowledge_text_search")]

    def document(self):
        return f"{self.category}\n{self.title}\n{self.body}"

    def citation(self):
        return {"id": self.pk, "title": self.title, "category": self.category,
                "language": self.language, "url": self.source_url,
                "source_id": self.source_id,
                "fetched_at": self.snapshot.sources.get(self.language, {}).get("fetched_at")}
