from io import BytesIO
from unittest.mock import MagicMock
from zipfile import ZipFile

import pytest
from fastapi.testclient import TestClient
from pypdf import PdfWriter

import api
import connectors
import embedding
import processing
import search


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setattr(api, "path", tmp_path / "store.json")
    monkeypatch.setattr(api, "root", None)
    monkeypatch.setattr(api, "source", "sample")
    monkeypatch.setattr(embedding, "embed", lambda texts: [[1.0, 0.0] for t in texts])
    return TestClient(api.app)


def test_nimbus(client):
    assert client.post("/ask", json={"query": "intern"}).status_code == 409
    result = client.post("/sync-drive").json()
    assert {"empty", "locked", "unreadable", "unsupported"} <= {
        r["status"] for r in result["files"]
    }
    assert not any(
        r["file"].startswith(("Restricted/", "Archive/")) for r in result["files"]
    )
    content = api.path.read_text()
    assert "365 days" not in content and "14 days of delivery" in content
    assert "45 days from invoice" in content
    assert client.post("/sync-drive").json()["embedded"] == 0
    update = client.post("/sync-drive?changed=true").json()
    assert update["deleted"] == ["HR/Leave_Policy.docx"]
    assert update["embedded"] == 1
    assert any(f["action"] == "renamed" for f in update["files"])
    content = api.path.read_text()
    assert "10 days of delivery" in content and "14 days of delivery" not in content
    assert "Leave_Policy" not in content and "SOP-SEC-014.txt" in content


def test_drive(client, monkeypatch):
    session = MagicMock()
    monkeypatch.setattr(api, "root", "root")
    monkeypatch.setattr(api, "source", "gdrive")
    monkeypatch.setenv("GOOGLE_APPLICATION_CREDENTIALS", "mock")
    monkeypatch.setattr(connectors, "Credentials", MagicMock())
    monkeypatch.setattr(connectors, "AuthorizedSession", lambda creds: session)
    get = session.__enter__.return_value.get

    def page(*files, **extra):
        response = MagicMock()
        response.json.return_value = dict(files=files, **extra)
        return response

    get.side_effect = [
        page(mimeType=connectors.FOLDER),
        page(
            dict(name="HR", mimeType=connectors.FOLDER, id="folder"),
            nextPageToken="next",
        ),
        page(),
        page(dict(name="Guide", mimeType=connectors.DOC, id="doc", version="1")),
        MagicMock(content=fixture_bytes("Leave_Policy.docx")),
    ]
    assert client.post("/sync-drive").json()["embedded"] == 1
    assert get.call_args.args[0].endswith("/doc/export")
    assert get.call_args.kwargs["params"] == {"mimeType": connectors.DOCX}
    assert "Intern | 6" in api.path.read_text()
    monkeypatch.setattr(search, "query_vector", lambda q: [1.0, 0.0])
    monkeypatch.setattr(
        search,
        "call",
        lambda *args, **kw: {"message": {"content": '{"answer":"6 days","ids":[1]}'}},
    )
    assert client.post("/ask", json={"query": "intern"}).json() == dict(
        answer="6 days", sources=["Guide"]
    )
    assert (
        client.post("/ask", json={"query": "intern", "file_name": "missing"}).json()
        == search.UNKNOWN
    )
    assert client.post("/ask", json={"query": " "}).status_code == 422
    get.side_effect = [page(mimeType=connectors.FOLDER, trashed=True)]
    assert client.post("/sync-drive").status_code == 502
    assert "doc" in api.load()
    get.side_effect = RuntimeError("offline")
    assert client.post("/sync-drive").status_code == 502
    assert "doc" in api.load()


def test_table_context():
    assert "Earned: 6" in search.focus("Type | Earned\nIntern | 6", "intern")
    text = "Hotel (INR) Meals (INR) Local travel (INR)\nG7, Tier 1 6650 1500 1060\nG7, Tier 2 6400 1450 1020"
    context = search.focus(text, "G7 tier 2")
    assert "Hotel INR 6400" in context and "6650" not in context


def fixture_bytes(name):
    with ZipFile("nimbus_sample_data.zip") as z:
        return z.read(next(n for n in z.namelist() if n.endswith("/" + name)))


def test_mixed_pdf(monkeypatch):
    writer = PdfWriter()
    for name in ["Refund_Policy.pdf", "Vendor_Agreement_Scanned.pdf"]:
        writer.append(BytesIO(fixture_bytes(name)))
    data = BytesIO()
    writer.write(data)
    chunks, status = processing.extract("pdf", data.getvalue())
    assert status == "indexed"
    assert [c["page"] for c in chunks] == [1, 2]
    assert "Kaveri" in chunks[1]["chunk_text"]
    monkeypatch.setattr(processing, "scan", MagicMock(side_effect=ImportError()))
    partial, status = processing.extract("pdf", data.getvalue())
    assert status == "needs OCR"
    assert partial == chunks[:1]


def test_cached_evidence_and_deletion(client, monkeypatch):
    files = [
        ("one", "HR/Guide.txt", "txt", "v1", lambda: b"Leave allowance is six days.")
    ]
    monkeypatch.setattr(connectors, "sample", lambda _: files)
    monkeypatch.setattr(search, "query_vector", lambda q: [1.0, 0.0])
    monkeypatch.setattr(
        search,
        "call",
        lambda *a, **kw: {
            "message": {"content": '{"answer":"Six days","ids":[1,1,999]}'}
        },
    )
    assert client.post("/sync-drive").is_success
    body = {"query": "leave", "include_evidence": True}
    first = client.post("/ask", json=body).json()
    assert first["evidence"] == [
        dict(file="Guide.txt", page=1, id=1, text="Leave allowance is six days.")
    ]
    hits = api.snapshot.cache_info().hits
    assert client.post("/ask", json=body).json() == first
    assert api.snapshot.cache_info().hits == hits + 1
    files.clear()
    assert client.post("/sync-drive").json()["deleted"] == ["HR/Guide.txt"]
    assert client.post("/ask", json=body).json() == search.UNKNOWN


@pytest.mark.parametrize("bad", [[0.0, 0.0], [float("nan"), 1.0], []])
def test_invalid_vectors_do_not_replace_index(client, monkeypatch, bad):
    monkeypatch.setattr(
        connectors,
        "sample",
        lambda changed: [("one", "Guide.txt", "txt", str(changed), lambda: b"one")],
    )
    assert client.post("/sync-drive").is_success
    saved = api.path.read_bytes()
    monkeypatch.setattr(embedding, "embed", lambda texts: [bad])
    assert client.post("/sync-drive?changed=true").status_code == 502
    assert api.path.read_bytes() == saved


def test_library(client, monkeypatch):
    assert "Ripple" in client.get("/").text
    assert not client.get("/library").json()["ready"]
    monkeypatch.setattr(
        connectors,
        "sample",
        lambda _: [("a", "Guide.txt", "txt", "1", lambda: b"private text")],
    )
    assert client.post("/sync-drive").is_success
    assert client.get("/library").json() == {
        "ready": True,
        "source": "sample",
        "files": [
            {"name": "Guide.txt", "path": "Guide.txt", "status": "indexed", "chunks": 1}
        ],
    }
