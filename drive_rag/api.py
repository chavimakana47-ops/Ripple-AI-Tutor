import json
import logging
import os
import threading
from hashlib import sha256
from pathlib import Path

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

import connectors
import embedding
import processing
import search

app = FastAPI(title="Ripple Drive Q&A")
lock = threading.Lock()
root = os.getenv("DRIVE_FOLDER_ID")
source = "gdrive" if root else "sample"
path = Path("data") / (
    source + "-" + sha256((root or "").encode()).hexdigest()[:16] + ".json"
)


def load():
    return json.loads(path.read_text()) if path.exists() else {}


def build(files, old):
    docs = {}
    fresh = []
    report = []
    for key, name, kind, version, read in files:
        prior = old.get(key, {})
        if prior.get("version") == version and prior.get("status") != "needs OCR":
            doc = dict(prior, file_name=Path(name).name, path=name)
            action = "unchanged" if name == prior["path"] else "renamed"
        else:
            chunks = []
            if kind not in connectors.TYPES.values():
                status = "unsupported"
            else:
                raw = read()
                if raw is None or len(raw) > connectors.LIMIT:
                    status = "oversized"
                else:
                    try:
                        chunks, status = processing.extract(kind, raw)
                    except Exception:
                        logging.warning("Extraction failed for %s", key)
                        status = "unreadable"
            fresh.extend(chunks)
            doc = dict(
                doc_id=key,
                file_name=Path(name).name,
                path=name,
                source=source,
                version=version,
                status=status,
                chunks=chunks,
            )
            action = "updated" if prior else "added"
        docs[key] = doc
        report.append(
            dict(
                file=name,
                action=action,
                status=doc["status"],
                chunks=len(doc["chunks"]),
            )
        )
    for chunk, vector in zip(
        fresh, embedding.embed([c["chunk_text"] for c in fresh]), strict=True
    ):
        chunk["embedding"] = vector
    return docs, dict(
        source=source,
        files=report,
        deleted=[old[k]["path"] for k in old.keys() - docs.keys()],
        embedded=len(fresh),
    )


@app.post("/sync-drive")
def sync(changed: bool = False):
    if root and changed:
        raise HTTPException(400, "changed is for sample data only")
    with lock:
        try:
            docs, report = build(
                connectors.drive(root) if root else connectors.sample(changed), load()
            )
            path.parent.mkdir(parents=True, exist_ok=True)
            tmp = path.with_suffix(".tmp")
            tmp.write_text(json.dumps(docs))
            tmp.replace(path)
            return report
        except Exception as exc:
            logging.exception("Sync failed")
            raise HTTPException(
                502, "Sync failed. Check Drive and Ollama. Previous index retained."
            ) from exc


class Question(BaseModel):
    query: str = Field(min_length=1, max_length=1500, pattern=r"\S")
    file_name: str | None = None


@app.post("/ask")
def ask(body: Question):
    if not path.exists():
        raise HTTPException(409, "Run /sync-drive first")
    try:
        return search.ask(body.query, load(), body.file_name)
    except Exception as exc:
        logging.exception("Query failed")
        raise HTTPException(502, "Check Ollama and the local index.") from exc
