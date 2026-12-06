"""One server-side OpenAI boundary; never expose credentials or provider errors."""
import json
import math
from time import monotonic

from django.conf import settings
from openai import OpenAI, OpenAIError


class ProviderUnavailable(Exception):
    pass


class Provider:
    def __init__(self, deadline=None):
        if not settings.OPENAI_API_KEY:
            raise ProviderUnavailable("OpenAI is not configured.")
        self.client = OpenAI(api_key=settings.OPENAI_API_KEY, timeout=18, max_retries=0)
        self.deadline = deadline

    def timeout(self):
        remaining = 18 if self.deadline is None else min(18, self.deadline - monotonic())
        if remaining <= 0:
            raise ProviderUnavailable("Request deadline exceeded.")
        return remaining

    def close(self):
        self.client.close()

    def embed(self, texts):
        try:
            response = self.client.embeddings.create(model=settings.OPENAI_EMBEDDING_MODEL,
                input=texts, dimensions=1536, encoding_format="float", timeout=self.timeout())
            vectors = [row.embedding for row in sorted(response.data, key=lambda row: row.index)]
            if sorted(row.index for row in response.data) != list(range(len(texts))) or any(len(v) != 1536 or not all(math.isfinite(n) for n in v)
                    or not any(n != 0 for n in v) for v in vectors):
                raise ValueError("Invalid embeddings")
            return vectors
        except (OpenAIError, ValueError, TypeError) as error:
            raise ProviderUnavailable("Embeddings are unavailable.") from error

    def structured(self, instructions, payload, schema, name):
        try:
            response = self.client.responses.create(
                model=settings.OPENAI_CHAT_MODEL, store=False,
                reasoning={"effort": "low"}, max_output_tokens=2200,
                instructions=instructions,
                timeout=self.timeout(),
                input=json.dumps(payload, ensure_ascii=False),
                text={"format": {"type": "json_schema", "name": name,
                                  "strict": True, "schema": schema}},
            )
            if response.status != "completed" or not response.output_text:
                raise ValueError("Incomplete response")
            return json.loads(response.output_text)
        except (OpenAIError, ValueError, TypeError) as error:
            raise ProviderUnavailable("Answer generation is unavailable.") from error
