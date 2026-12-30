import json
import logging
import os
import threading
from functools import lru_cache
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


@lru_cache(maxsize=4)
def snapshot(filename, inode, modified, file_name):
    # Atomic replacement changes the file identity, invalidating all filters.
    return search.prepare(json.loads(filename.read_text()), file_name)


def build(files, old):
    docs = {}
    fresh = []
    report = []
    for key, name, kind, version, read in files:
        prior = old.get(key, {})
        if (
            prior.get("version") == version
            and prior.get("parser") == 2
            and prior.get("status") not in ("needs OCR", "unreadable")
        ):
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
                parser=2,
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
            old = load()
            docs, report = build(
                connectors.drive(root) if root else connectors.sample(changed), old
            )
            if path.exists() and docs == old:
                return report
            path.parent.mkdir(parents=True, exist_ok=True)
            tmp = path.with_suffix(".tmp")
            search.prepare(docs)  # Validate vectors before publishing the snapshot.
            tmp.write_text(json.dumps(docs, allow_nan=False))
            tmp.replace(path)
            snapshot.cache_clear()
            return report
        except Exception as exc:
            logging.exception("Sync failed")
            raise HTTPException(
                502, "Sync failed. Check Drive and Ollama. Previous index retained."
            ) from exc


class Question(BaseModel):
    query: str = Field(min_length=1, max_length=1500, pattern=r"\S")
    file_name: str | None = None
    include_evidence: bool = False


@app.post("/ask")
def ask(body: Question):
    if not path.exists():
        raise HTTPException(409, "Run /sync-drive first")
    try:
        stat = path.stat()
        prepared = snapshot(path, stat.st_ino, stat.st_mtime_ns, body.file_name)
        return search.ask(body.query, prepared, body.include_evidence)
    except Exception as exc:
        logging.exception("Query failed")
        raise HTTPException(502, "Check Ollama and the local index.") from exc


@app.get("/", include_in_schema=False)
def home():
    from fastapi.responses import FileResponse

    return FileResponse(Path(__file__).with_name("index.html"))


@app.get("/library")
def library():
    docs = load()
    return {
        "source": source,
        "ready": path.exists(),
        "files": [
            {
                "name": d["file_name"],
                "path": d["path"],
                "status": d["status"],
                "chunks": len(d["chunks"]),
            }
            for d in docs.values()
        ],
    }
