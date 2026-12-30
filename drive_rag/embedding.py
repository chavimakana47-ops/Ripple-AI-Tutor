import os
from functools import lru_cache

import requests


def call(route, **body):
    response = requests.post(
        os.getenv("OLLAMA_HOST_URL", "http://localhost:11434") + "/api/" + route,
        json=body,
        timeout=180,
    )
    response.raise_for_status()
    return response.json()


def embed(texts, prefix="search_document: "):
    result = []
    for i in range(0, len(texts), 16):
        batch = texts[i : i + 16]
        vectors = call(
            "embed", model="nomic-embed-text", input=[prefix + t for t in batch]
        )["embeddings"]
        if len(vectors) != len(batch):
            raise ValueError("Incomplete batch")
        result.extend(vectors)
    return result


@lru_cache(maxsize=128)
def query_vector(query):
    return embed([query], "search_query: ")[0]
